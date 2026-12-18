import { apiServices } from "../../infrastructure/api/networkServices";
import { APIError } from "../tools/error";
import {
  filenameFromContentDisposition,
  triggerBrowserDownload,
} from "../../presentation/utils/browserDownload.utils";
import {
  VendorAssessmentDetail,
  VendorAssessmentFilters,
  VendorAssessmentHistory,
  VendorAssessmentInput,
  VendorAssessmentAnalysis,
  VendorAssessmentSummary,
  VendorDecisionInput,
  VendorDecisionResult,
  VendorQuestionnaireTemplate,
  VendorQuestionnaireTemplateInput,
  VendorQuestionnaireTemplateSummary,
} from "../../domain/interfaces/i.vendorAssessment";

const TEMPLATES = "/v1/vendor-questionnaire-templates";
const ASSESSMENTS = "/v1/vendor-assessments";

/** Every call here answers a screen that shows the failure itself, so none raises the global toast. */
const QUIET = { suppressGlobalErrorToast: true } as const;

function extractData<T>(response: { data: unknown }): T {
  return (response.data as { data: T }).data;
}

/**
 * `apiServices` rejects with a `CustomException`: `.message` is the server's message, `.status`
 * the HTTP status and `.response` the response body. The status goes on the APIError and the
 * exception stays reachable as `originalError`, where `readVendorAssessmentError` reads the body.
 */
function toAPIError(error: unknown, fallback: string): APIError {
  const failure = error as { message?: string; status?: number } | null | undefined;
  return new APIError(failure?.message || fallback, failure?.status, error);
}

async function call<T>(work: () => Promise<{ data: unknown }>, fallback: string): Promise<T> {
  try {
    return extractData<T>(await work());
  } catch (error) {
    throw toAPIError(error, fallback);
  }
}

export interface VendorAssessmentErrorDetail {
  status?: number;
  /** The problems of a questionnaire the server refused, one sentence each. */
  errors?: string[];
  /** How many assessments use a template that cannot be deleted. */
  assessments?: number;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

/** The status and the detail the server sent with a refusal; empty for any other error. */
export function readVendorAssessmentError(error: unknown): VendorAssessmentErrorDetail {
  if (!(error instanceof APIError)) return {};
  const detail: VendorAssessmentErrorDetail = {};
  if (typeof error.status === "number") detail.status = error.status;
  const data = asRecord(asRecord(asRecord(error.originalError)?.response)?.data);
  if (Array.isArray(data?.errors)) {
    detail.errors = data.errors
      .map((entry) =>
        typeof entry === "string" ? entry : (asRecord(entry)?.message as string | undefined),
      )
      .filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  }
  if (typeof data?.assessments === "number") detail.assessments = data.assessments;
  return detail;
}

// ---- Questionnaire templates ----

export const listVendorQuestionnaireTemplates = (
  includeArchived = false,
): Promise<VendorQuestionnaireTemplateSummary[]> =>
  call(
    () => apiServices.get(`${TEMPLATES}${includeArchived ? "?includeArchived=true" : ""}`, QUIET),
    "Failed to fetch the questionnaires",
  );

export const getVendorQuestionnaireTemplate = (id: number): Promise<VendorQuestionnaireTemplate> =>
  call(() => apiServices.get(`${TEMPLATES}/${id}`, QUIET), "Failed to fetch the questionnaire");

export const createVendorQuestionnaireTemplate = (
  input: VendorQuestionnaireTemplateInput,
): Promise<VendorQuestionnaireTemplate> =>
  call(() => apiServices.post(TEMPLATES, input, QUIET), "Failed to create the questionnaire");

export const updateVendorQuestionnaireTemplate = (
  id: number,
  input: Partial<VendorQuestionnaireTemplateInput>,
): Promise<VendorQuestionnaireTemplate> =>
  call(
    () => apiServices.patch(`${TEMPLATES}/${id}`, input, QUIET),
    "Failed to save the questionnaire",
  );

export const archiveVendorQuestionnaireTemplate = (
  id: number,
  archived: boolean,
): Promise<VendorQuestionnaireTemplate> =>
  call(
    () => apiServices.post(`${TEMPLATES}/${id}/archive`, { archived }, QUIET),
    "Failed to change the questionnaire",
  );

export const duplicateVendorQuestionnaireTemplate = (
  id: number,
): Promise<VendorQuestionnaireTemplate> =>
  call(
    () => apiServices.post(`${TEMPLATES}/${id}/duplicate`, {}, QUIET),
    "Failed to duplicate the questionnaire",
  );

export const deleteVendorQuestionnaireTemplate = (id: number): Promise<{ id: number }> =>
  call(() => apiServices.delete(`${TEMPLATES}/${id}`, QUIET), "Failed to delete the questionnaire");

// ---- Assessments ----

export const listVendorAssessments = (
  filters: VendorAssessmentFilters = {},
): Promise<VendorAssessmentSummary[]> => {
  const query = new URLSearchParams();
  if (filters.vendorId !== undefined) query.set("vendorId", String(filters.vendorId));
  if (filters.status) query.set("status", filters.status);
  if (filters.due) query.set("due", filters.due);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return call(
    () => apiServices.get(`${ASSESSMENTS}${suffix}`, QUIET),
    "Failed to fetch the assessments",
  );
};

export const getVendorAssessment = (id: number): Promise<VendorAssessmentDetail> =>
  call(() => apiServices.get(`${ASSESSMENTS}/${id}`, QUIET), "Failed to fetch the assessment");

export const createVendorAssessment = (
  input: VendorAssessmentInput,
): Promise<VendorAssessmentSummary> =>
  call(() => apiServices.post(ASSESSMENTS, input, QUIET), "Failed to create the assessment");

export const updateVendorAssessment = (
  id: number,
  input: Partial<Omit<VendorAssessmentInput, "vendor_id">>,
): Promise<VendorAssessmentSummary> =>
  call(
    () => apiServices.patch(`${ASSESSMENTS}/${id}`, input, QUIET),
    "Failed to save the assessment",
  );

export type VendorAssessmentAction = "send" | "invitation/resend" | "invitation/revoke" | "cancel";

/** Sends a draft, sends a new invitation link, revokes the link, or cancels the assessment. */
export const runVendorAssessmentAction = (
  id: number,
  action: VendorAssessmentAction,
): Promise<VendorAssessmentSummary> =>
  call(
    () => apiServices.post(`${ASSESSMENTS}/${id}/${action}`, {}, QUIET),
    "Failed to change the assessment",
  );

/** A reviewer's decision on a submitted assessment: approve, reject or ask to clarify. */
export const decideVendorAssessment = (
  id: number,
  input: VendorDecisionInput,
): Promise<VendorDecisionResult> =>
  call(
    () => apiServices.post(`${ASSESSMENTS}/${id}/decision`, input, QUIET),
    "Failed to save the decision",
  );

export const getVendorAssessmentHistory = (id: number): Promise<VendorAssessmentHistory> =>
  call(
    () => apiServices.get(`${ASSESSMENTS}/${id}/history`, QUIET),
    "Failed to fetch the history of the assessment",
  );

/** Starts a reassessment: a new draft linked to this approved or rejected assessment. */
export const reassessVendorAssessment = (id: number): Promise<VendorAssessmentSummary> =>
  call(
    () => apiServices.post(`${ASSESSMENTS}/${id}/reassess`, {}, QUIET),
    "Failed to start the reassessment",
  );

/** Queues the AI analysis of the submitted round again. It runs in the background. */
export const retryVendorAssessmentAnalysis = (
  id: number,
): Promise<{ analysis: VendorAssessmentAnalysis }> =>
  call(
    () => apiServices.post(`${ASSESSMENTS}/${id}/analysis/retry`, {}, QUIET),
    "Failed to start the AI analysis",
  );

/** Downloads an evidence file of a submitted round. `fileId` is the id the assessment lists it under. */
export async function downloadVendorAssessmentFile(
  assessmentId: number,
  fileId: number,
  fallbackName: string,
): Promise<void> {
  try {
    const response = await apiServices.get(`${ASSESSMENTS}/${assessmentId}/files/${fileId}`, {
      responseType: "blob",
      ...QUIET,
    });
    if (!(response.data instanceof Blob) || response.data.size === 0) {
      throw new Error("empty");
    }
    triggerBrowserDownload(
      response.data,
      filenameFromContentDisposition(response.headers?.["content-disposition"], fallbackName),
    );
  } catch (error) {
    throw toAPIError(
      error instanceof Error && error.message === "empty" ? null : error,
      "Failed to download the file",
    );
  }
}
