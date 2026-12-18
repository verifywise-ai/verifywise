/**
 * Evidence files of a vendor assessment: upload, download and delete by the vendor contact,
 * and download by staff.
 *
 * These files come from people outside the organization, so:
 * - the type is decided from the file's own bytes and must agree with its extension; what
 *   the browser claims is ignored. SVG, HTML and anything else that is not on the list is
 *   refused;
 * - sizes are capped per file and per assessment;
 * - a download is always an attachment with `nosniff`, never shown in the page;
 * - nothing scans them for malware. The guide says so.
 *
 * A file is reached only through its evidence link (vendor_assessment_files) inside the
 * caller's assessment: the portal session's, or for staff the one in the path within their
 * organization. The id in a path is the link's id, never the files row's.
 */
import path from "node:path";
import { Response } from "express";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import { IVendorQuestionnaireSchema } from "../../domain.layer/interfaces/i.vendorAssessment";
import { inOrganizationScope } from "../../utils/rlsScope.utils";
import {
  deleteEvidenceFileRowQuery,
  EvidenceContent,
  insertEvidenceFileRowQuery,
  readEvidenceFileQuery,
} from "../../utils/vendorAssessments/evidence.utils";
import {
  addEvidenceFileQuery,
  EvidenceRefusal,
  getEvidenceFileIdQuery,
  removeEvidenceFileQuery,
} from "../../utils/vendorAssessments/portal.utils";
import { PortalSession } from "./portalAccess.service";
import { recordEvidenceRead, recordVendorEvent } from "./portalAudit.service";
import { toVendorFile } from "./response.service";

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_EVIDENCE_ASSESSMENT_BYTES = 100 * 1024 * 1024;
export const MAX_EVIDENCE_FILES_PER_QUESTION = 10;
const MAX_FILENAME_LENGTH = 120;

type EvidenceKind = "pdf" | "docx" | "xlsx" | "png" | "jpg" | "txt" | "csv";

const KINDS: Record<EvidenceKind, { extensions: string[]; type: string }> = {
  pdf: { extensions: [".pdf"], type: "application/pdf" },
  docx: {
    extensions: [".docx"],
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  xlsx: {
    extensions: [".xlsx"],
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  png: { extensions: [".png"], type: "image/png" },
  jpg: { extensions: [".jpg", ".jpeg"], type: "image/jpeg" },
  txt: { extensions: [".txt"], type: "text/plain" },
  csv: { extensions: [".csv"], type: "text/csv" },
};

export const EVIDENCE_EXTENSIONS = Object.values(KINDS).flatMap((kind) => kind.extensions);

const startsWith = (buffer: Buffer, bytes: number[]): boolean =>
  buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);

/** Entry names are stored as plain text in a ZIP, so the Office parts can be looked for. */
const zipHasEntry = (buffer: Buffer, name: string): boolean => buffer.includes(Buffer.from(name));

/** Text a person can read: valid UTF-8 with no control characters but tab and line ends. */
function isPlainText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return false;
  }
  return !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text);
}

/** What the bytes are, among the kinds that share this extension; null when they disagree. */
function kindOf(buffer: Buffer, extension: string): EvidenceKind | null {
  const isZip = startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);
  switch (extension) {
    case ".pdf":
      return startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]) ? "pdf" : null;
    case ".png":
      return startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? "png" : null;
    case ".jpg":
    case ".jpeg":
      return startsWith(buffer, [0xff, 0xd8, 0xff]) ? "jpg" : null;
    case ".docx":
      return isZip &&
        zipHasEntry(buffer, "[Content_Types].xml") &&
        zipHasEntry(buffer, "word/document.xml")
        ? "docx"
        : null;
    case ".xlsx":
      return isZip &&
        zipHasEntry(buffer, "[Content_Types].xml") &&
        zipHasEntry(buffer, "xl/workbook.xml")
        ? "xlsx"
        : null;
    case ".txt":
      return isPlainText(buffer) ? "txt" : null;
    case ".csv":
      return isPlainText(buffer) ? "csv" : null;
    default:
      return null;
  }
}

/** The file is not one of the allowed types, or its content is not what its name says. */
export class EvidenceTypeError extends ValidationException {
  constructor() {
    super(
      "This file type is not accepted. Upload a PDF, DOCX, XLSX, PNG, JPG, TXT or CSV file.",
      "file",
      undefined,
      {
        i18nKey:
          "This file type is not accepted. Upload a PDF, DOCX, XLSX, PNG, JPG, TXT or CSV file.",
      },
    );
    Object.setPrototypeOf(this, EvidenceTypeError.prototype);
  }
}

/** The file is over the size limit of one file, or the assessment's files are together. */
export class EvidenceTooLargeError extends ValidationException {
  constructor(public readonly scope: "file" | "assessment") {
    const message =
      scope === "file"
        ? "The file is larger than 10 MB"
        : "The files of this questionnaire would be larger than 100 MB together";
    super(message, "file", undefined, { i18nKey: message });
    Object.setPrototypeOf(this, EvidenceTooLargeError.prototype);
  }
}

/** A name safe to store, show and put in a header: letters, digits, dot, dash, underscore. */
function safeFilename(original: string, extension: string): string {
  const stem = path
    .basename(original, path.extname(original))
    .replace(/[^a-zA-Z0-9-_]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, MAX_FILENAME_LENGTH);
  return `${stem || "file"}${extension}`;
}

/**
 * Checks an upload and answers its stored name and type. Throws EvidenceTypeError or
 * EvidenceTooLargeError.
 */
export function inspectEvidence(file: { originalname: string; buffer: Buffer }): {
  filename: string;
  type: string;
} {
  if (file.buffer.length > MAX_EVIDENCE_FILE_BYTES) throw new EvidenceTooLargeError("file");
  const extension = path.extname(file.originalname).toLowerCase();
  const kind = kindOf(file.buffer, extension);
  if (!kind) throw new EvidenceTypeError();
  return { filename: safeFilename(file.originalname, extension), type: KINDS[kind].type };
}

const acceptsEvidence = (questions: IVendorQuestionnaireSchema, questionId: string): boolean =>
  questions.fields.some((question) => question.id === questionId && question.evidence !== "none");

const refusal = (reason: EvidenceRefusal): Error => {
  switch (reason) {
    case "not_open":
      return new ConflictException(
        "This questionnaire can no longer be changed",
        "vendor_assessment",
        "status",
        { i18nKey: "This questionnaire can no longer be changed" },
      );
    case "unknown_question":
      return new ValidationException("This question takes no files", "question_id", undefined, {
        i18nKey: "This question takes no files",
      });
    case "question_full":
      return new ValidationException(
        "This question already has the most files it can take",
        "file",
        undefined,
        { i18nKey: "This question already has the most files it can take" },
      );
    case "assessment_full":
      return new EvidenceTooLargeError("assessment");
  }
};

/** Adds an evidence file to a question of the round being drafted. */
export async function uploadEvidence(
  session: PortalSession,
  questionId: unknown,
  file: { originalname: string; buffer: Buffer } | undefined,
) {
  if (!file?.buffer) {
    throw new ValidationException("A file is required", "file", undefined, {
      i18nKey: "A file is required",
    });
  }
  if (typeof questionId !== "string" || !questionId) throw refusal("unknown_question");
  const { filename, type } = inspectEvidence(file);
  const { organizationId, assessmentId, contactRef } = session;

  const result = await inOrganizationScope(organizationId, () =>
    addEvidenceFileQuery(
      organizationId,
      assessmentId,
      { questionId, size: file.buffer.length, contactRef },
      {
        maxBytesPerAssessment: MAX_EVIDENCE_ASSESSMENT_BYTES,
        maxFilesPerQuestion: MAX_EVIDENCE_FILES_PER_QUESTION,
      },
      acceptsEvidence,
      (transaction) =>
        insertEvidenceFileRowQuery(
          organizationId,
          { filename, type, buffer: file.buffer },
          transaction,
        ),
    ),
  );
  if ("refused" in result) throw refusal(result.refused);
  await recordVendorEvent(
    organizationId,
    assessmentId,
    `evidence file ${result.file.id} was uploaded for question ${questionId} (round ${result.file.round})`,
    "Create",
  );
  return toVendorFile(result.file);
}

const notFound = () =>
  new NotFoundException("File not found", "vendor_assessment_file", undefined, {
    i18nKey: "File not found",
  });

/** Removes an evidence file of the round being drafted. */
export async function deleteEvidence(session: PortalSession, evidenceId: number): Promise<void> {
  const { organizationId, assessmentId } = session;
  const removed = await inOrganizationScope(organizationId, () =>
    removeEvidenceFileQuery(organizationId, assessmentId, evidenceId, (fileId, transaction) =>
      deleteEvidenceFileRowQuery(organizationId, fileId, transaction),
    ),
  );
  if (removed === "not_found") throw notFound();
  if (removed === "not_open") throw refusal("not_open");
  await recordVendorEvent(
    organizationId,
    assessmentId,
    `evidence file ${evidenceId} was deleted from question ${removed.question_id} (round ${removed.round})`,
    "Delete",
  );
}

/** A file of the session's assessment, of any round: the contact may read what they sent. */
export async function readEvidenceForVendor(
  session: PortalSession,
  evidenceId: number,
): Promise<EvidenceContent> {
  const { organizationId, assessmentId } = session;
  const content = await inOrganizationScope(organizationId, async () => {
    const link = await getEvidenceFileIdQuery(organizationId, assessmentId, evidenceId);
    return link ? readEvidenceFileQuery(organizationId, link.file_id) : null;
  });
  if (!content) throw notFound();
  return content;
}

/**
 * A file of a submitted round, for a staff member of the organization. What a vendor is
 * still drafting is not staff's yet. The read is written to the audit ledger.
 */
export async function readEvidenceForStaff(
  organizationId: number,
  userId: number,
  assessmentId: number,
  evidenceId: number,
): Promise<EvidenceContent> {
  const link = await getEvidenceFileIdQuery(organizationId, assessmentId, evidenceId);
  const content = link?.submitted
    ? await readEvidenceFileQuery(organizationId, link.file_id)
    : null;
  if (!content) throw notFound();
  await recordEvidenceRead(organizationId, assessmentId, userId, evidenceId);
  return content;
}

/** Sends a file as a download. The stored name is already reduced to safe characters. */
export function sendEvidence(res: Response, file: EvidenceContent): Response {
  const filename = file.filename.replace(/[^a-zA-Z0-9-_.]/g, "_");
  res.setHeader("Content-Type", file.type || "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Length", String(file.content.length));
  return res.status(200).end(file.content);
}
