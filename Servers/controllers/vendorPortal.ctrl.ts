/**
 * Vendor portal, /api/v1/vendor-portal: what a vendor contact can do with the one
 * assessment their invitation names.
 *
 * The three sign-in handlers take the invitation token in the body. The rest take the
 * assessment and the organization from the portal session (res.locals.vendorPortal, set by
 * authenticateVendorPortal) and from nowhere else: no handler reads an assessment or
 * organization id from the path, the query or the body.
 *
 * Answers carry a `code` beside the message, so the portal can show its own text in the
 * visitor's language. Log lines name the assessment by id only: never the token, the code,
 * the contact or a file name.
 */
import { Request, Response } from "express";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import { getPortalSession } from "../middleware/vendorPortal.middleware";
import {
  VendorEmailCapError,
  VendorEmailNotSentError,
} from "../services/vendorAssessments/email.service";
import {
  deleteEvidence,
  EvidenceTooLargeError,
  EvidenceTypeError,
  readEvidenceForVendor,
  sendEvidence,
  uploadEvidence,
} from "../services/vendorAssessments/evidence.service";
import {
  openInvitation,
  requestCode,
  verifyCode,
} from "../services/vendorAssessments/portalAccess.service";
import {
  AnswersInvalidError,
  getPortalAssessment,
  saveAnswers,
  SubmissionIncompleteError,
  submitRound,
} from "../services/vendorAssessments/response.service";
import { translateError } from "../utils/i18n.utils";
import { logStructuredError } from "../utils/logger/fileLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { toId } from "../utils/validations/validation.utils";

const FILE_NAME = "vendorPortal.ctrl.ts";

/** One answer for every way a link can fail to work. */
const linkNotFound = (req: Request, res: Response): Response =>
  res.status(404).json(
    STATUS_CODE[404]({
      code: "invitation_not_found",
      message: req.t!("This link is not valid or no longer works"),
    }),
  );

/** Answers a thrown refusal with its status and code; anything else is a logged 500. */
function answerError(req: Request, res: Response, error: unknown, functionName: string): Response {
  const message = translateError(req, error);
  if (error instanceof SubmissionIncompleteError) {
    return res
      .status(400)
      .json(STATUS_CODE[400]({ code: "incomplete", message, problems: error.problems }));
  }
  if (error instanceof AnswersInvalidError) {
    return res
      .status(400)
      .json(STATUS_CODE[400]({ code: "answers_invalid", message, problems: error.problems }));
  }
  if (error instanceof EvidenceTypeError) {
    return res.status(415).json(STATUS_CODE[415]({ code: "file_type", message }));
  }
  if (error instanceof EvidenceTooLargeError) {
    return res.status(413).json(STATUS_CODE[413]({ code: `${error.scope}_too_large`, message }));
  }
  if (error instanceof ValidationException) {
    return res.status(400).json(STATUS_CODE[400]({ code: "invalid", message }));
  }
  if (error instanceof NotFoundException) {
    return res.status(404).json(STATUS_CODE[404]({ code: "not_found", message }));
  }
  if (error instanceof ConflictException) {
    return res.status(409).json(STATUS_CODE[409]({ code: "not_open", message }));
  }
  if (error instanceof VendorEmailCapError) {
    // The organization's cap is not the visitor's business: to them, the email did not go.
    return res.status(503).json(
      STATUS_CODE[503]({
        code: "email_not_sent",
        message: req.t!("The email could not be sent. Try again later."),
      }),
    );
  }
  if (error instanceof VendorEmailNotSentError) {
    return res.status(503).json(STATUS_CODE[503]({ code: "email_not_sent", message }));
  }
  logStructuredError("vendor portal request failed", error, functionName, FILE_NAME);
  return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
}

export async function readInvitation(req: Request, res: Response): Promise<Response> {
  try {
    const invitation = await openInvitation(req.body?.token);
    if (!invitation) return linkNotFound(req, res);
    return res.status(200).json(STATUS_CODE[200](invitation));
  } catch (error) {
    return answerError(req, res, error, "readInvitation");
  }
}

export async function requestInvitationCode(req: Request, res: Response): Promise<Response> {
  try {
    const result = await requestCode(req.body?.token);
    if (result.status === "not_found") return linkNotFound(req, res);
    if (result.status === "too_many") {
      return res.status(429).json(
        STATUS_CODE[429]({
          code: "too_many_codes",
          message: req.t!("Too many codes were sent. Try again in an hour."),
        }),
      );
    }
    return res
      .status(200)
      .json(
        STATUS_CODE[200]({ masked_email: result.masked_email, code_minutes: result.code_minutes }),
      );
  } catch (error) {
    return answerError(req, res, error, "requestInvitationCode");
  }
}

export async function verifyInvitationCode(req: Request, res: Response): Promise<Response> {
  try {
    const result = await verifyCode(req.body?.token, req.body?.code);
    switch (result.status) {
      case "ok":
        return res.status(200).json(
          STATUS_CODE[200]({
            session_token: result.session_token,
            expires_in_seconds: result.expires_in_seconds,
          }),
        );
      case "not_found":
        return linkNotFound(req, res);
      case "wrong":
        return res.status(400).json(
          STATUS_CODE[400]({
            code: "code_wrong",
            message: req.t!("This code is not correct"),
            remaining: result.remaining,
          }),
        );
      case "locked":
        return res.status(400).json(
          STATUS_CODE[400]({
            code: "code_locked",
            message: req.t!("Too many wrong codes. Ask for a new code."),
          }),
        );
      case "no_code":
        return res.status(400).json(
          STATUS_CODE[400]({
            code: "code_expired",
            message: req.t!("This code no longer works. Ask for a new code."),
          }),
        );
    }
  } catch (error) {
    return answerError(req, res, error, "verifyInvitationCode");
  }
}

export async function getAssessment(req: Request, res: Response): Promise<Response> {
  try {
    const assessment = await getPortalAssessment(getPortalSession(res));
    if (!assessment) {
      return res.status(401).json(STATUS_CODE[401]({ message: req.t!("Your session has ended") }));
    }
    return res.status(200).json(STATUS_CODE[200](assessment));
  } catch (error) {
    return answerError(req, res, error, "getAssessment");
  }
}

export async function putAnswers(req: Request, res: Response): Promise<Response> {
  try {
    const saved = await saveAnswers(getPortalSession(res), req.body?.answers);
    return res.status(200).json(STATUS_CODE[200](saved));
  } catch (error) {
    return answerError(req, res, error, "putAnswers");
  }
}

export async function postSubmit(req: Request, res: Response): Promise<Response> {
  try {
    const submitted = await submitRound(getPortalSession(res));
    return res.status(200).json(STATUS_CODE[200](submitted));
  } catch (error) {
    return answerError(req, res, error, "postSubmit");
  }
}

export async function postFile(req: Request, res: Response): Promise<Response> {
  try {
    const file = (req as Request & { file?: { originalname: string; buffer: Buffer } }).file;
    const uploaded = await uploadEvidence(getPortalSession(res), req.body?.question_id, file);
    return res.status(201).json(STATUS_CODE[201](uploaded));
  } catch (error) {
    return answerError(req, res, error, "postFile");
  }
}

/** The evidence id of the path, or a 404 already sent: a malformed id names no file. */
function evidenceId(req: Request, res: Response): number | null {
  const id = toId(req.params.id);
  if (Number.isSafeInteger(id) && id > 0) return id;
  res.status(404).json(STATUS_CODE[404]({ code: "not_found", message: req.t!("File not found") }));
  return null;
}

export async function getFile(req: Request, res: Response): Promise<Response> {
  const id = evidenceId(req, res);
  if (id === null) return res;
  try {
    return sendEvidence(res, await readEvidenceForVendor(getPortalSession(res), id));
  } catch (error) {
    return answerError(req, res, error, "getFile");
  }
}

export async function deleteFile(req: Request, res: Response): Promise<Response> {
  const id = evidenceId(req, res);
  if (id === null) return res;
  try {
    await deleteEvidence(getPortalSession(res), id);
    return res.status(200).json(STATUS_CODE[200]({ id }));
  } catch (error) {
    return answerError(req, res, error, "deleteFile");
  }
}
