import { useRef, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { Download, Paperclip, Trash2, Upload } from "lucide-react";
import { CustomizableButton } from "../../components/button/customizable-button";
import type { PortalFile, PortalQuestion } from "../../../domain/interfaces/i.vendorPortal";
import { VendorPortalError } from "../../../infrastructure/api/vendorPortalClient";
import { fileSizeText } from "../Vendors/VendorAssessments/answerText";
import {
  EVIDENCE_ACCEPT,
  MAX_FILES_PER_QUESTION,
  MAX_FILE_BYTES,
  hasAllowedExtension,
} from "./portalLogic";

/** Whole sentences, so each one translates as a whole. */
const UPLOAD_ERROR: Record<string, string> = {
  file_type: "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.",
  file_too_large: "This file is larger than 10 MB.",
  assessment_too_large: "The files of this questionnaire together are over the limit of 100 MB.",
};
const UPLOAD_FAILED = "The file could not be uploaded. Try again.";
const TOO_MANY = "A question takes at most 10 files.";

export interface EvidenceHandlers {
  onUpload: (questionId: string, file: File) => Promise<void>;
  onDelete: (fileId: number) => Promise<void>;
  onDownload: (file: PortalFile) => Promise<void>;
}

interface EvidenceFilesProps {
  question: PortalQuestion;
  files: PortalFile[];
  /** Whether a file is mandatory for the answer given. */
  required: boolean;
  /** Absent when the answers can no longer change, or in a preview: files are only listed. */
  handlers?: EvidenceHandlers;
  /** A preview of the questionnaire: the upload control is shown but does nothing. */
  preview?: boolean;
  /** Without `handlers`: the files can still be downloaded, as after submitting. */
  onDownload?: EvidenceHandlers["onDownload"];
  /**
   * The round being answered. A file of an earlier round was submitted with it and can no
   * longer be removed. Absent: every listed file is of the round being answered.
   */
  round?: number;
}

/** The files of one question: the list, and the control to add one. */
export default function EvidenceFiles({
  question,
  files,
  required,
  handlers,
  preview = false,
  onDownload,
  round,
}: EvidenceFilesProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = Boolean(handlers) || preview;
  const download = handlers?.onDownload ?? onDownload;
  const removable = (file: PortalFile) => round === undefined || file.round === round;

  const upload = async (file: File | undefined) => {
    if (!file || !handlers) return;
    setError(null);
    if (!hasAllowedExtension(file.name)) return setError(UPLOAD_ERROR.file_type);
    if (file.size > MAX_FILE_BYTES) return setError(UPLOAD_ERROR.file_too_large);
    if (files.filter(removable).length >= MAX_FILES_PER_QUESTION) return setError(TOO_MANY);
    setBusy(true);
    try {
      await handlers.onUpload(question.id, file);
    } catch (failure) {
      const code = failure instanceof VendorPortalError ? failure.code : null;
      setError(
        (code && UPLOAD_ERROR[code]) ||
          (failure instanceof VendorPortalError && failure.message) ||
          UPLOAD_FAILED,
      );
    } finally {
      setBusy(false);
    }
  };

  const run = async (work: () => Promise<void>, fallback: string) => {
    setError(null);
    setBusy(true);
    try {
      await work();
    } catch (failure) {
      setError((failure instanceof VendorPortalError && failure.message) || fallback);
    } finally {
      setBusy(false);
    }
  };

  if (!editable && files.length === 0) return null;

  return (
    <Stack sx={{ gap: "8px", mt: "12px" }}>
      {editable && (
        <Stack sx={{ gap: "2px" }}>
          <Typography sx={{ fontSize: 13, fontWeight: 500, color: "text.secondary" }}>
            {required ? "Supporting files (required)" : "Supporting files (optional)"}
          </Typography>
          {question.evidenceHint && (
            <Typography data-vw-no-translate="true" sx={{ fontSize: 12, color: "text.tertiary" }}>
              {question.evidenceHint}
            </Typography>
          )}
        </Stack>
      )}
      {files.map((file) => (
        <Stack
          key={file.id}
          direction="row"
          sx={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}
        >
          <Paperclip size={14} />
          <Typography
            data-vw-no-translate="true"
            sx={{ fontSize: 13, overflowWrap: "anywhere", flex: "1 1 160px", minWidth: 0 }}
          >
            {file.filename}
          </Typography>
          <Typography data-vw-no-translate="true" sx={{ fontSize: 12, color: "text.tertiary" }}>
            {fileSizeText(file.size)}
          </Typography>
          {download && (
            <CustomizableButton
              variant="text"
              size="small"
              icon={<Download size={14} />}
              isDisabled={busy}
              onClick={() => run(() => download(file), "The file could not be downloaded.")}
            >
              Download
            </CustomizableButton>
          )}
          {handlers && removable(file) && (
            <>
              <CustomizableButton
                variant="text"
                size="small"
                color="error"
                icon={<Trash2 size={14} />}
                isDisabled={busy}
                onClick={() =>
                  run(() => handlers.onDelete(file.id), "The file could not be removed.")
                }
              >
                Remove
              </CustomizableButton>
            </>
          )}
        </Stack>
      ))}
      {editable && (
        <Box>
          <input
            ref={input}
            type="file"
            hidden
            accept={EVIDENCE_ACCEPT}
            aria-label="Choose a file to upload"
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <CustomizableButton
            variant="outlined"
            size="small"
            icon={<Upload size={14} />}
            isDisabled={busy || preview}
            onClick={() => input.current?.click()}
          >
            {busy ? "Working..." : "Upload a file"}
          </CustomizableButton>
          <Typography sx={{ fontSize: 12, color: "text.tertiary", mt: "4px" }}>
            PDF, PNG, JPG, DOCX, XLSX, TXT or CSV, up to 10 MB each.
          </Typography>
        </Box>
      )}
      {error && (
        <Typography role="alert" sx={{ fontSize: 12, color: "status.error.text" }}>
          {error}
        </Typography>
      )}
    </Stack>
  );
}
