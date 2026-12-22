/**
 * Vendor assessments (vendor assessments extension), /api/v1/vendor-assessments: the staff
 * side. The vendor's side is /api/v1/vendor-portal, with its own authentication.
 *
 * The organization and the user always come from the request, never from the body or the
 * path. An assessment of another organization is a 404, the same as one that does not
 * exist. Log lines and audit entries name the assessment by id and never hold the
 * contact's name or email.
 */
import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import { logFailure, logSuccess, EventType } from "../utils/logger/logHelper";
import { toId } from "../utils/validations/validation.utils";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  cancelAssessment,
  createAssessment,
  getAssessmentDetail,
  listAssessments,
  parseListFilters,
  resendInvitation,
  revokeInvitation,
  sendAssessment,
  updateDraft,
} from "../services/vendorAssessments/assessment.service";
import {
  decideAssessment,
  getAssessmentHistory,
  parseDecision,
  reassess,
} from "../services/vendorAssessments/review.service";
import { readEvidenceForStaff, sendEvidence } from "../services/vendorAssessments/evidence.service";
import { retryAssessmentAnalysis } from "../services/vendorAssessments/analysis.service";
import {
  VendorEmailCapError,
  VendorEmailNotSentError,
} from "../services/vendorAssessments/email.service";

const FILE_NAME = "vendorAssessment.ctrl.ts";

const positiveId = (value: unknown): number => {
  const id = toId(value);
  return Number.isSafeInteger(id) && id > 0 ? id : NaN;
};

/** The status of a refusal the caller can act on; undefined for a fault of the server. */
function refusalStatus(error: unknown): 400 | 404 | 409 | 429 | 502 | undefined {
  if (error instanceof NotFoundException) return 404;
  if (error instanceof ConflictException) return 409;
  if (error instanceof ValidationException) return 400;
  if (error instanceof VendorEmailCapError) return 429;
  if (error instanceof VendorEmailNotSentError) return 502;
  return undefined;
}

interface Action<T> {
  functionName: string;
  eventType: EventType;
  /** What was done, for the event log and the audit ledger. Ids only. */
  describe: (result: T) => string;
  failure: string;
  successStatus?: 200 | 201 | 202;
}

/**
 * Runs one service call and answers it. A refusal is answered with its own status and is
 * not logged as a failure; a write that succeeded is recorded in the event log, which
 * appends it to the audit ledger.
 */
async function run<T>(
  req: Request,
  res: Response,
  action: Action<T>,
  work: () => Promise<T>,
): Promise<Response> {
  try {
    const result = await work();
    if (action.eventType !== "Read") {
      await logSuccess({
        eventType: action.eventType,
        description: action.describe(result),
        functionName: action.functionName,
        fileName: FILE_NAME,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
    }
    const status = action.successStatus ?? 200;
    return res.status(status).json(STATUS_CODE[status](result));
  } catch (error) {
    const status = refusalStatus(error);
    if (status === undefined || status === 502) {
      await logFailure({
        eventType: action.eventType,
        description: action.failure,
        functionName: action.functionName,
        fileName: FILE_NAME,
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
    }
    const code = status ?? 500;
    return res.status(code).json(STATUS_CODE[code](translateError(req, error)));
  }
}

/** The assessment id of the path, or a 400 already sent. */
function assessmentId(req: Request, res: Response): number | null {
  const id = positiveId(req.params.id);
  if (isNaN(id)) {
    res.status(400).json(STATUS_CODE[400](req.t!("Invalid assessment ID")));
    return null;
  }
  return id;
}

export async function listVendorAssessments(req: Request, res: Response): Promise<Response> {
  return run(
    req,
    res,
    {
      functionName: "listVendorAssessments",
      eventType: "Read",
      describe: () => "",
      failure: "failed to list vendor assessments",
    },
    async () => listAssessments(req.organizationId!, parseListFilters(req.query)),
  );
}

export async function getVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "getVendorAssessment",
      eventType: "Read",
      describe: () => "",
      failure: `failed to read vendor assessment ID ${id}`,
    },
    () => getAssessmentDetail(req.organizationId!, id),
  );
}

export async function createVendorAssessment(req: Request, res: Response): Promise<Response> {
  const body = req.body ?? {};
  return run(
    req,
    res,
    {
      functionName: "createVendorAssessment",
      eventType: "Create",
      describe: (created) =>
        `created vendor assessment ID ${created.id} for vendor ID ${created.vendor_id}`,
      failure: "failed to create vendor assessment",
      successStatus: 201,
    },
    () =>
      createAssessment(req.organizationId!, req.userId!, {
        vendor_id: body.vendor_id,
        ai_app_id: body.ai_app_id,
        template_id: body.template_id,
        contact_name: body.contact_name,
        contact_email: body.contact_email,
        due_date: body.due_date,
      }),
  );
}

export async function updateVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  const body = req.body ?? {};
  const changed = ["ai_app_id", "template_id", "contact_name", "contact_email", "due_date"].filter(
    (key) => body[key] !== undefined,
  );
  return run(
    req,
    res,
    {
      functionName: "updateVendorAssessment",
      eventType: "Update",
      // Which fields changed, not their values: two of them are the contact's name and email.
      describe: () => `edited draft vendor assessment ID ${id}: ${changed.join(", ")}`,
      failure: `failed to edit vendor assessment ID ${id}`,
    },
    () =>
      updateDraft(req.organizationId!, id, {
        ai_app_id: body.ai_app_id,
        template_id: body.template_id,
        contact_name: body.contact_name,
        contact_email: body.contact_email,
        due_date: body.due_date,
      }),
  );
}

export async function sendVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "sendVendorAssessment",
      eventType: "Update",
      describe: () => `sent vendor assessment ID ${id}: invitation emailed to the contact`,
      failure: `failed to send vendor assessment ID ${id}`,
    },
    () => sendAssessment(req.organizationId!, id),
  );
}

export async function resendVendorAssessmentInvitation(
  req: Request,
  res: Response,
): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "resendVendorAssessmentInvitation",
      eventType: "Update",
      describe: () =>
        `sent a new invitation for vendor assessment ID ${id}; the earlier link no longer works`,
      failure: `failed to resend the invitation of vendor assessment ID ${id}`,
    },
    () => resendInvitation(req.organizationId!, id),
  );
}

export async function revokeVendorAssessmentInvitation(
  req: Request,
  res: Response,
): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "revokeVendorAssessmentInvitation",
      eventType: "Update",
      describe: () => `revoked the invitation of vendor assessment ID ${id}`,
      failure: `failed to revoke the invitation of vendor assessment ID ${id}`,
    },
    () => revokeInvitation(req.organizationId!, id),
  );
}

export async function cancelVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "cancelVendorAssessment",
      eventType: "Update",
      describe: () => `cancelled vendor assessment ID ${id}`,
      failure: `failed to cancel vendor assessment ID ${id}`,
    },
    () => cancelAssessment(req.organizationId!, id),
  );
}

const DECISION_WORDS = {
  approve: "approved",
  reject: "rejected",
  clarify: "asked the vendor to clarify",
} as const;

/**
 * A reviewer's decision on a submitted assessment: approve, reject or clarify. The notes
 * are not written to the event log or the ledger; they stay on the assessment.
 */
export async function decideVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  const outcome = (req.body ?? {}).outcome as keyof typeof DECISION_WORDS;
  return run(
    req,
    res,
    {
      functionName: "decideVendorAssessment",
      eventType: "Update",
      describe: (decided) =>
        `${DECISION_WORDS[outcome]} vendor assessment ID ${id}` +
        (outcome === "clarify" ? `: round ${decided.current_round} opened` : "") +
        (decided.contact_notified ? "" : "; the email to the contact was not sent"),
      failure: `failed to decide vendor assessment ID ${id}`,
    },
    async () =>
      decideAssessment(req.organizationId!, req.userId!, id, parseDecision(req.body ?? {})),
  );
}

/** The rounds with what changed in each, and the assessments this one follows. */
export async function getVendorAssessmentHistory(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "getVendorAssessmentHistory",
      eventType: "Read",
      describe: () => "",
      failure: `failed to read the history of vendor assessment ID ${id}`,
    },
    () => getAssessmentHistory(req.organizationId!, id),
  );
}

/** Starts a reassessment: a new draft linked to this decided assessment. */
export async function reassessVendorAssessment(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "reassessVendorAssessment",
      eventType: "Create",
      describe: (created) =>
        `started reassessment ID ${created.id} of vendor assessment ID ${id} for vendor ID ${created.vendor_id}`,
      failure: `failed to start a reassessment of vendor assessment ID ${id}`,
      successStatus: 201,
    },
    () => reassess(req.organizationId!, req.userId!, id),
  );
}

/**
 * Queues the AI analysis of the submitted round again. 202: the analysis runs in the
 * background and its state is on the assessment.
 */
export async function retryVendorAssessmentAnalysis(
  req: Request,
  res: Response,
): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  return run(
    req,
    res,
    {
      functionName: "retryVendorAssessmentAnalysis",
      eventType: "Update",
      describe: () => `queued the AI analysis of vendor assessment ID ${id} again`,
      failure: `failed to queue the AI analysis of vendor assessment ID ${id}`,
      successStatus: 202,
    },
    async () => ({ analysis: await retryAssessmentAnalysis(req.organizationId!, id) }),
  );
}

/**
 * Downloads an evidence file a vendor uploaded, for any signed-in member of the
 * organization. Always an attachment. The read is written to the audit ledger.
 */
export async function downloadVendorAssessmentFile(req: Request, res: Response): Promise<Response> {
  const id = assessmentId(req, res);
  if (id === null) return res;
  const evidenceId = positiveId(req.params.fileId);
  if (isNaN(evidenceId)) {
    return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
  }
  try {
    const file = await readEvidenceForStaff(req.organizationId!, req.userId!, id, evidenceId);
    return sendEvidence(res, file);
  } catch (error) {
    const status = refusalStatus(error);
    if (status === undefined) {
      await logFailure({
        eventType: "Read",
        description: `failed to download evidence file ID ${evidenceId} of vendor assessment ID ${id}`,
        functionName: "downloadVendorAssessmentFile",
        fileName: FILE_NAME,
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
    }
    const code = status ?? 500;
    return res.status(code).json(STATUS_CODE[code](translateError(req, error)));
  }
}
