import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { requireExtensionEnabled } from "../../middleware/requireExtensionEnabled.middleware";
import { fileOperationsLimiter } from "../../middleware/rateLimit.middleware";
import {
  cancelVendorAssessment,
  createVendorAssessment,
  decideVendorAssessment,
  downloadVendorAssessmentFile,
  getVendorAssessment,
  getVendorAssessmentHistory,
  listVendorAssessments,
  reassessVendorAssessment,
  retryVendorAssessmentAnalysis,
  resendVendorAssessmentInvitation,
  revokeVendorAssessmentInvitation,
  sendVendorAssessment,
  updateVendorAssessment,
} from "../../controllers/vendorAssessment.ctrl";

/**
 * Vendor assessments extension: assessments as staff use them, served at
 * /api/v1/vendor-assessments. Every route needs a token and the extension enabled for the
 * caller's organization. Reads are open to every member; creating, sending, managing the
 * invitation and reassessing need the right to edit vendors; a decision needs the right to
 * review vendor assessments.
 */
const router = express.Router();

router.use(authenticateJWT);
router.use(requireExtensionEnabled("vendor-assessments"));

// Filters: ?vendorId=, ?status=, ?due=overdue
router.get("/", listVendorAssessments);
// With the submitted rounds and their evidence files.
router.get("/:id", getVendorAssessment);

// An evidence file of a submitted round, as a download. :fileId is the id the assessment
// lists the file under, not a File Manager id. Rate limited like other file downloads.
router.get("/:id/files/:fileId", fileOperationsLimiter, downloadVendorAssessmentFile);

router.post("/", authorize("vendor.edit"), createVendorAssessment);
// A draft only: 409 once the assessment was sent.
router.patch("/:id", authorize("vendor.edit"), updateVendorAssessment);

// Copies the questions onto the assessment and emails the invitation.
router.post("/:id/send", authorize("vendor.edit"), sendVendorAssessment);
router.post("/:id/invitation/resend", authorize("vendor.edit"), resendVendorAssessmentInvitation);
router.post("/:id/invitation/revoke", authorize("vendor.edit"), revokeVendorAssessmentInvitation);
router.post("/:id/cancel", authorize("vendor.edit"), cancelVendorAssessment);

// The rounds with the answers that changed in each, and the assessments this one follows.
router.get("/:id/history", getVendorAssessmentHistory);

// { outcome: approve | reject | clarify, note?, sharedNote?, reviewDate?, clarifications? }.
// Deciding is a right of its own: a Reviewer decides without editing, an Editor edits
// without deciding. 409 when the assessment is not waiting for a decision.
router.post("/:id/decision", authorize("vendorAssessment.review"), decideVendorAssessment);

// A new draft linked to this approved or rejected assessment.
router.post("/:id/reassess", authorize("vendor.edit"), reassessVendorAssessment);
// Queues the AI analysis of the submitted round again: after a failure, once a key exists, or
// when the analysis was switched on after the vendor submitted. 409 when it is off, complete
// or still running.
router.post("/:id/analysis/retry", authorize("vendor.edit"), retryVendorAssessmentAnalysis);

export default router;
