import express from "express";
const router = express.Router();
import authenticateJWT from "../../middleware/auth.middleware";
import { requireOwnSubmissionOrIntakeManager } from "../../middleware/intakeSubmissionAccess.middleware";
import authorize from "../../middleware/accessControl.middleware";
import {
  approveSubmissionV1,
  getRejectionProposal,
  getSubmissionPreviewV1,
} from "../../controllers/intakeForm.ctrl";

// Intake submission review with custom field values (#5262). Same middleware
// as the legacy /api/intake/submissions/:id/preview and .../approve, whose
// responses keep their old shape.
router.get(
  "/:id/preview",
  authenticateJWT,
  requireOwnSubmissionOrIntakeManager,
  getSubmissionPreviewV1,
);
router.post("/:id/approve", authenticateJWT, authorize("intakeForm.edit"), approveSubmissionV1);

// Draft a rejection reason and suggested fix (#5249). Same permission as the
// legacy reject route; the controller checks the lane.
router.post(
  "/:id/rejection-proposal",
  authenticateJWT,
  authorize("intakeForm.edit"),
  getRejectionProposal,
);

export default router;
