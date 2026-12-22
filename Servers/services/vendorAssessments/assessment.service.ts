/**
 * Vendor assessments: the state machine, one function per transition.
 *
 * Each transition is a conditional update on the current status, so a late request (a send
 * after a cancel, two editors at once) changes nothing and is answered 409. This file holds
 * the staff transitions up to sending; the vendor's (first save, submit) are in
 * response.service.ts and a reviewer's decision comes with the review endpoints.
 *
 * - The questions are copied onto the assessment when it is sent. Editing or archiving the
 *   template afterwards never changes a questionnaire a vendor is answering.
 * - Sending opens round 1 as an empty draft, so the portal always has a round to save into.
 * - A send whose invitation email cannot be sent is taken back: the assessment is a draft
 *   again and nothing reached the vendor.
 */
import { randomUUID } from "node:crypto";
import { sequelize } from "../../database/db";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  IVendorAssessment,
  IVendorAssessmentFile,
  IVendorAssessmentWithNames,
  IVendorClarifications,
  IVendorQuestionnaireSchema,
  VENDOR_ASSESSMENT_STATUSES,
  VendorAssessmentStatus,
} from "../../domain.layer/interfaces/i.vendorAssessment";
import { isEmail } from "../../utils/validations/email.utils";
import {
  AssessmentListFilters,
  DraftFields,
  aiAppBelongsToVendorQuery,
  cancelAssessmentQuery,
  getAssessmentByIdQuery,
  getOrganizationNameQuery,
  getVendorNameQuery,
  insertAssessmentQuery,
  insertDraftRoundQuery,
  listAssessmentsQuery,
  listResponsesQuery,
  listSubmittedFilesQuery,
  markSentQuery,
  replaceTokenQuery,
  revertSendQuery,
  revokeTokenQuery,
  updateDraftQuery,
} from "../../utils/vendorAssessments/assessment.utils";
import { getLastSubmittedAnswersQuery } from "../../utils/vendorAssessments/review.utils";
import { getTemplateByIdQuery } from "../../utils/vendorAssessments/template.utils";
import { carryOverAnswers } from "./response.service";
import { sendInvitationEmail } from "./email.service";
import {
  InvitationState,
  NewInvitation,
  createInvitation,
  invitationState,
  portalLink,
} from "./invitation.service";
import { isLlmAnalysisOn } from "./suggestions.service";

const MAX_CONTACT_NAME = 255;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const notFound = () => new NotFoundException("Assessment not found");
const wrongStatus = () =>
  new ConflictException(
    "The assessment changed in the meantime. Reload it and try again.",
    "vendor_assessment",
    "status",
  );

/** What leaves the server for staff: no organization, and the invitation only as a state. */
export interface AssessmentResponse extends Omit<
  IVendorAssessmentWithNames,
  "organization_id" | "has_token" | "token_expires_at" | "token_revoked_at" | "last_opened_at"
> {
  invitation: { state: InvitationState; expires_at: Date | null; last_opened_at: Date | null };
}

/** A copy of `row` without `keys`. */
function omit<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...row };
  for (const key of keys) delete copy[key];
  return copy;
}

export function toAssessmentResponse(row: IVendorAssessmentWithNames): AssessmentResponse {
  return {
    ...omit(row, [
      "organization_id",
      "has_token",
      "token_expires_at",
      "token_revoked_at",
      "last_opened_at",
    ]),
    invitation: {
      state: invitationState(row),
      expires_at: row.token_expires_at,
      last_opened_at: row.last_opened_at,
    },
  };
}

/** A round as staff see it: a round the vendor is still drafting shows no answers. */
export interface RoundResponse {
  round: number;
  status: "draft" | "submitted";
  answers: Record<string, unknown> | null;
  clarifications: IVendorClarifications | null;
  submitted_at: Date | null;
  answers_hash: string | null;
  updated_at: Date;
}

export interface AssessmentDetail extends AssessmentResponse {
  /** Whether the organization has the AI analysis of submitted answers switched on. */
  analysis_enabled: boolean;
  rounds: RoundResponse[];
  files: Array<Omit<IVendorAssessmentFile, "assessment_id" | "response_id" | "file_id">>;
}

const isPositiveInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** A real calendar date in `YYYY-MM-DD`. */
function parseDate(value: unknown): string {
  const match = typeof value === "string" ? DATE_PATTERN.exec(value) : null;
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return match[0];
  }
  throw new ValidationException("Due date must be a date (YYYY-MM-DD)", "due_date");
}

function parseContactName(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationException("Contact name is required", "contact_name");
  }
  // A name goes into an email: one line, no control characters.
  const name = value.trim();
  if (name.length > MAX_CONTACT_NAME || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new ValidationException("Contact name is not valid", "contact_name");
  }
  return name;
}

function parseContactEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : value;
  if (!isEmail(email)) {
    throw new ValidationException("Contact email is not valid", "contact_email");
  }
  return email;
}

/** Left open in a draft: not sent, null, or text with nothing in it. */
const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === "string" && value.trim() === "");

export interface DraftInput {
  ai_app_id?: unknown;
  template_id?: unknown;
  contact_name?: unknown;
  contact_email?: unknown;
  due_date?: unknown;
}

/**
 * Checks the fields of a draft against the organization: the template must be the
 * organization's and not archived, and the AI app one of this vendor's. An id of another
 * organization reads as one that does not exist. The contact and the due date may be left
 * open in a draft; what is given is checked.
 */
async function resolveDraftFields(
  organizationId: number,
  vendorId: number,
  input: Required<DraftInput>,
  currentTemplateId: number | null,
): Promise<DraftFields> {
  if (!isPositiveInt(input.template_id)) {
    throw new ValidationException("Choose a questionnaire", "template_id");
  }
  const template = await getTemplateByIdQuery(organizationId, input.template_id);
  // A draft keeps a template that was archived after it was chosen.
  if (!template || (template.archived_at && template.id !== currentTemplateId)) {
    throw new ValidationException("Choose a questionnaire", "template_id");
  }

  let aiAppId: number | null = null;
  if (input.ai_app_id !== null && input.ai_app_id !== undefined) {
    if (
      !isPositiveInt(input.ai_app_id) ||
      !(await aiAppBelongsToVendorQuery(organizationId, input.ai_app_id, vendorId))
    ) {
      throw new ValidationException("The AI app is not one of this vendor's", "ai_app_id");
    }
    aiAppId = input.ai_app_id;
  }

  return {
    aiAppId,
    templateId: template.id,
    templateName: template.name,
    // A draft may leave these open; sending checks that they are there.
    contactName: isEmpty(input.contact_name) ? null : parseContactName(input.contact_name),
    contactEmail: isEmpty(input.contact_email) ? null : parseContactEmail(input.contact_email),
    dueDate: isEmpty(input.due_date) ? null : parseDate(input.due_date),
  };
}

export function parseListFilters(query: Record<string, unknown>): AssessmentListFilters {
  const filters: AssessmentListFilters = {};
  if (query.vendorId !== undefined) {
    const vendorId = Number(query.vendorId);
    if (!isPositiveInt(vendorId)) throw new ValidationException("Invalid vendor ID", "vendorId");
    filters.vendorId = vendorId;
  }
  if (query.status !== undefined) {
    if (!VENDOR_ASSESSMENT_STATUSES.includes(query.status as VendorAssessmentStatus)) {
      throw new ValidationException("Invalid status", "status");
    }
    filters.status = query.status as VendorAssessmentStatus;
  }
  if (query.due !== undefined) {
    if (query.due !== "overdue") throw new ValidationException("Invalid due filter", "due");
    filters.overdue = true;
  }
  return filters;
}

export async function listAssessments(
  organizationId: number,
  filters: AssessmentListFilters,
): Promise<Array<Omit<AssessmentResponse, "questions_snapshot">>> {
  const rows = await listAssessmentsQuery(organizationId, filters);
  // The questions are on the assessment's own page; a list does not carry them.
  return rows.map((row) => omit(toAssessmentResponse(row), ["questions_snapshot"]));
}

export async function requireAssessment(
  organizationId: number,
  id: number,
): Promise<IVendorAssessmentWithNames> {
  const assessment = await getAssessmentByIdQuery(organizationId, id);
  if (!assessment) throw notFound();
  return assessment;
}

export async function getAssessmentDetail(
  organizationId: number,
  id: number,
): Promise<AssessmentDetail> {
  const assessment = await requireAssessment(organizationId, id);
  const [responses, files, analysisEnabled] = await Promise.all([
    listResponsesQuery(organizationId, id),
    listSubmittedFilesQuery(organizationId, id),
    isLlmAnalysisOn(organizationId),
  ]);
  return {
    ...toAssessmentResponse(assessment),
    analysis_enabled: analysisEnabled,
    rounds: responses.map((response) => ({
      round: response.round,
      status: response.status,
      answers: response.status === "submitted" ? response.answers : null,
      clarifications: response.clarifications,
      submitted_at: response.submitted_at,
      answers_hash: response.answers_hash,
      updated_at: response.updated_at,
    })),
    files: files.map((file) => omit(file, ["assessment_id", "response_id", "file_id"])),
  };
}

export async function createAssessment(
  organizationId: number,
  userId: number,
  input: DraftInput & { vendor_id?: unknown },
): Promise<AssessmentResponse> {
  if (!isPositiveInt(input.vendor_id)) {
    throw new ValidationException("Choose a vendor", "vendor_id");
  }
  if ((await getVendorNameQuery(organizationId, input.vendor_id)) === null) {
    throw new ValidationException("Choose a vendor", "vendor_id");
  }
  const fields = await resolveDraftFields(
    organizationId,
    input.vendor_id,
    {
      ai_app_id: input.ai_app_id ?? null,
      template_id: input.template_id,
      contact_name: input.contact_name,
      contact_email: input.contact_email,
      due_date: input.due_date,
    },
    null,
  );
  const created = await insertAssessmentQuery(organizationId, {
    ...fields,
    vendorId: input.vendor_id,
    contactRef: randomUUID(),
    createdBy: userId,
  });
  return toAssessmentResponse(await requireAssessment(organizationId, created.id));
}

/** Edits a draft. A field left out keeps its value. 409 once the assessment was sent. */
export async function updateDraft(
  organizationId: number,
  id: number,
  input: DraftInput,
): Promise<AssessmentResponse> {
  const current = await requireAssessment(organizationId, id);
  if (current.status !== "draft") {
    throw new ConflictException("Only a draft can be edited", "vendor_assessment", "status");
  }
  if (Object.values(input).every((value) => value === undefined)) {
    throw new ValidationException("Nothing to update");
  }
  const fields = await resolveDraftFields(
    organizationId,
    current.vendor_id,
    {
      ai_app_id: input.ai_app_id !== undefined ? input.ai_app_id : current.ai_app_id,
      template_id: input.template_id ?? current.template_id,
      // null empties the field; a field that is not sent keeps its value.
      contact_name: input.contact_name !== undefined ? input.contact_name : current.contact_name,
      contact_email:
        input.contact_email !== undefined ? input.contact_email : current.contact_email,
      due_date: input.due_date !== undefined ? input.due_date : current.due_date,
    },
    current.template_id,
  );
  if (!(await updateDraftQuery(organizationId, id, fields))) throw wrongStatus();
  return toAssessmentResponse(await requireAssessment(organizationId, id));
}

/** The questions as a vendor will get them, or why the draft cannot be sent yet. */
async function snapshotFor(
  organizationId: number,
  assessment: IVendorAssessment,
): Promise<{ snapshot: IVendorQuestionnaireSchema; templateName: string }> {
  const template =
    assessment.template_id === null
      ? null
      : await getTemplateByIdQuery(organizationId, assessment.template_id);
  if (!template) {
    throw new ValidationException("Choose a questionnaire", "template_id");
  }
  if (template.schema.fields.length === 0) {
    throw new ValidationException("The questionnaire has no questions", "template_id");
  }
  return { snapshot: template.schema, templateName: template.name };
}

async function emailInvitation(
  assessment: IVendorAssessmentWithNames,
  invitation: NewInvitation,
): Promise<void> {
  const organizationName = await getOrganizationNameQuery(assessment.organization_id);
  await sendInvitationEmail({
    organizationId: assessment.organization_id,
    to: assessment.contact_email!,
    contactName: assessment.contact_name!,
    organizationName: organizationName ?? "A VerifyWise customer",
    vendorName: assessment.vendor_name,
    templateName: assessment.template_name,
    dueDate: assessment.due_date!,
    expiresAt: invitation.expiresAt,
    portalUrl: portalLink(invitation.token),
  });
}

function requireContactAndDueDate(assessment: IVendorAssessment): void {
  if (!assessment.contact_name) {
    throw new ValidationException("Contact name is required", "contact_name");
  }
  if (!isEmail(assessment.contact_email)) {
    throw new ValidationException("Contact email is not valid", "contact_email");
  }
  if (!assessment.due_date) {
    throw new ValidationException("Due date must be a date (YYYY-MM-DD)", "due_date");
  }
}

/** draft -> sent. */
export async function sendAssessment(
  organizationId: number,
  id: number,
  now: Date = new Date(),
): Promise<AssessmentResponse> {
  const draft = await requireAssessment(organizationId, id);
  if (draft.status !== "draft") throw wrongStatus();
  requireContactAndDueDate(draft);
  // Yesterday in UTC is still today somewhere, so only an earlier date is refused.
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (draft.due_date! < yesterday) {
    throw new ValidationException("The due date has passed. Choose a later one.", "due_date");
  }
  const { snapshot } = await snapshotFor(organizationId, draft);

  // A reassessment starts from what the vendor answered last time, where it still fits.
  const earlier =
    draft.previous_assessment_id === null
      ? null
      : await getLastSubmittedAnswersQuery(organizationId, draft.previous_assessment_id);
  const prefill = earlier ? carryOverAnswers(snapshot, earlier) : {};

  const invitation = createInvitation(now);
  const sent = await sequelize.transaction(async (transaction) => {
    const row = await markSentQuery(
      organizationId,
      id,
      { snapshot, tokenHash: invitation.tokenHash, tokenExpiresAt: invitation.expiresAt },
      transaction,
    );
    if (!row) return null;
    await insertDraftRoundQuery(organizationId, id, 1, prefill, transaction);
    return row;
  });
  if (!sent) throw wrongStatus();

  try {
    await emailInvitation(draft, invitation);
  } catch (error) {
    await revertSendQuery(organizationId, id, invitation.tokenHash);
    throw error;
  }
  return toAssessmentResponse(await requireAssessment(organizationId, id));
}

/**
 * Sends a new link to the contact of an open assessment. The old link stops working as
 * soon as the new token is stored, also when the email then fails: the editor resends.
 */
export async function resendInvitation(
  organizationId: number,
  id: number,
): Promise<AssessmentResponse> {
  const current = await requireAssessment(organizationId, id);
  requireContactAndDueDate(current);
  const invitation = createInvitation();
  const updated = await replaceTokenQuery(
    organizationId,
    id,
    invitation.tokenHash,
    invitation.expiresAt,
  );
  if (!updated) {
    throw new ConflictException(
      "An invitation can be sent again only while the vendor can still answer",
      "vendor_assessment",
      "status",
    );
  }
  await emailInvitation(current, invitation);
  return toAssessmentResponse(await requireAssessment(organizationId, id));
}

export async function revokeInvitation(
  organizationId: number,
  id: number,
): Promise<AssessmentResponse> {
  await requireAssessment(organizationId, id);
  if (!(await revokeTokenQuery(organizationId, id))) {
    throw new ConflictException(
      "This assessment has no active invitation",
      "vendor_assessment",
      "status",
    );
  }
  return toAssessmentResponse(await requireAssessment(organizationId, id));
}

export async function cancelAssessment(
  organizationId: number,
  id: number,
): Promise<AssessmentResponse> {
  await requireAssessment(organizationId, id);
  if (!(await cancelAssessmentQuery(organizationId, id))) {
    throw new ConflictException(
      "This assessment can no longer be cancelled",
      "vendor_assessment",
      "status",
    );
  }
  return toAssessmentResponse(await requireAssessment(organizationId, id));
}
