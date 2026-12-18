import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { requireExtensionEnabled } from "../../middleware/requireExtensionEnabled.middleware";
import {
  cancelVendorAssessment,
  createVendorAssessment,
  getVendorAssessment,
  listVendorAssessments,
  resendVendorAssessmentInvitation,
  revokeVendorAssessmentInvitation,
  sendVendorAssessment,
  updateVendorAssessment,
} from "../../controllers/vendorAssessment.ctrl";

/**
 * Vendor assessments extension: assessments as staff use them, served at
 * /api/v1/vendor-assessments. Every route needs a token and the extension enabled for the
 * caller's organization. Reads are open to every member; creating, sending and managing
 * the invitation need the right to edit vendors.
 */
const router = express.Router();

router.use(authenticateJWT);
router.use(requireExtensionEnabled("vendor-assessments"));

// Filters: ?vendorId=, ?status=, ?due=overdue
router.get("/", listVendorAssessments);
// With the submitted rounds and their evidence files.
router.get("/:id", getVendorAssessment);

router.post("/", authorize("vendor.edit"), createVendorAssessment);
// A draft only: 409 once the assessment was sent.
router.patch("/:id", authorize("vendor.edit"), updateVendorAssessment);

// Copies the questions onto the assessment and emails the invitation.
router.post("/:id/send", authorize("vendor.edit"), sendVendorAssessment);
router.post("/:id/invitation/resend", authorize("vendor.edit"), resendVendorAssessmentInvitation);
router.post("/:id/invitation/revoke", authorize("vendor.edit"), revokeVendorAssessmentInvitation);
router.post("/:id/cancel", authorize("vendor.edit"), cancelVendorAssessment);

export default router;
