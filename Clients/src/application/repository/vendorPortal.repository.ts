/**
 * The vendor portal API (`/api/v1/vendor-portal`), through the portal's own client. The link
 * token goes in request bodies only, never in a URL, so it cannot reach an access log.
 */
import { portalCall, portalDownload } from "../../infrastructure/api/vendorPortalClient";
import {
  PortalAnswers,
  PortalAssessment,
  PortalFile,
  PortalInvitation,
  PortalSessionGrant,
} from "../../domain/interfaces/i.vendorPortal";

export const openPortalInvitation = (token: string): Promise<PortalInvitation> =>
  portalCall("/invitation", { method: "POST", json: { token } });

export const requestPortalCode = (token: string): Promise<PortalInvitation> =>
  portalCall("/invitation/code", { method: "POST", json: { token } });

export const verifyPortalCode = (token: string, code: string): Promise<PortalSessionGrant> =>
  portalCall("/invitation/verify", { method: "POST", json: { token, code } });

export const getPortalAssessment = (session: string): Promise<PortalAssessment> =>
  portalCall("/assessment", { session });

export const savePortalAnswers = (
  session: string,
  answers: PortalAnswers,
): Promise<{ saved_at: string }> =>
  portalCall("/assessment/answers", { method: "PUT", session, json: { answers } });

export const submitPortalAssessment = (
  session: string,
): Promise<{ round: number; submitted_at: string; answers_hash: string }> =>
  portalCall("/assessment/submit", { method: "POST", session, json: {} });

export const uploadPortalFile = (
  session: string,
  questionId: string,
  file: File,
): Promise<PortalFile> => {
  const form = new FormData();
  form.append("question_id", questionId);
  form.append("file", file);
  return portalCall("/assessment/files", { method: "POST", session, form });
};

export const deletePortalFile = (session: string, fileId: number): Promise<{ id: number }> =>
  portalCall(`/assessment/files/${fileId}`, { method: "DELETE", session });

export const downloadPortalFile = (session: string, fileId: number): Promise<Blob> =>
  portalDownload(`/assessment/files/${fileId}`, session);
