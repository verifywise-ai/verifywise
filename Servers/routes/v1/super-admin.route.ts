import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import superAdminOnly from "../../middleware/superAdminOnly.middleware";
import {
  createUserResetLink,
  resendOrgInvitation,
  revokeOrgInvitation,
} from "../../controllers/superAdmin.ctrl";

const router = express.Router();

// All routes require authentication + super-admin role. Deployment-level, not
// organization-scoped: a super admin acts across organizations by design
// (docs/technical/security/tenant-isolation.md, SuperAdmin exception).
// The legacy /api/super-admin router is frozen.
router.use(authenticateJWT, superAdminOnly);

// Pending invitations in any organization: revoke, or re-issue the link.
router.delete("/organizations/:id/invitations/:invitationId", revokeOrgInvitation);
router.post("/organizations/:id/invitations/:invitationId/resend", resendOrgInvitation);

// Single-use password reset link for another user (seven days), emailed when
// mail is set up.
router.post("/users/:id/reset-link", createUserResetLink);

export default router;
