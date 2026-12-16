import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
// accessControl.middleware exports authorize as its DEFAULT export.
import authorize from "../../middleware/accessControl.middleware";
import {
  submitPolicyForApproval,
  approvePolicyDirectly,
  getPolicyApprovalState,
  getPolicyFolderCounts,
} from "../../controllers/policyApproval.ctrl";
import {
  getPolicyClauses,
  createPolicyClause,
  updatePolicyClause,
  deletePolicyClause,
  getPolicyClauseLinkOptions,
  getPolicyClauseCounts,
} from "../../controllers/policyClauses.ctrl";

const router = express.Router();

// Policy approval through the generic approval workflows. These replace the
// deprecated legacy /policies/:id/review/* endpoints (ADR 0001 §7).

// Policies per folder for the policies folder sidebar. Any member of the
// organization may read it. Registered before the /:id routes.
router.get("/folder-counts", authenticateJWT, getPolicyFolderCounts);

// Clause counts per policy for the policy list. Any member may read them.
router.get("/clause-counts", authenticateJWT, getPolicyClauseCounts);

// What a clause can be linked to, for the clause dialog. Only someone who may
// edit policies opens that dialog.
router.get(
  "/clause-link-options",
  authenticateJWT,
  authorize("policy.edit"),
  getPolicyClauseLinkOptions,
);

// Approval state for the editor: any member of the organization may read it.
router.get("/:id/approval", authenticateJWT, getPolicyApprovalState);

// Opens an approval request on a usable policy workflow.
router.post(
  "/:id/submit-for-approval",
  authenticateJWT,
  authorize("policy.edit"),
  submitPolicyForApproval,
);

// Admin approval when the organization has no usable policy workflow. The
// Admin check (organization.admin) is made in the service and answers 403.
router.post("/:id/approve", authenticateJWT, authorize("policy.edit"), approvePolicyDirectly);

// Policy clauses: reads follow the policy read (any member), writes the
// policy update (policy.edit). Writes are refused while an approval request
// is pending, like the title and content.
router.get("/:id/clauses", authenticateJWT, getPolicyClauses);
router.post("/:id/clauses", authenticateJWT, authorize("policy.edit"), createPolicyClause);
router.put("/:id/clauses/:clauseId", authenticateJWT, authorize("policy.edit"), updatePolicyClause);
router.delete(
  "/:id/clauses/:clauseId",
  authenticateJWT,
  authorize("policy.edit"),
  deletePolicyClause,
);

export default router;
