import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import superAdminOnly from "../../middleware/superAdminOnly.middleware";
import { resendOrgInvitation, revokeOrgInvitation } from "../../controllers/superAdmin.ctrl";

const router = express.Router();

// Deployment-wide: super admins only. The legacy /api/super-admin router is frozen.
router.use(authenticateJWT, superAdminOnly);

// Pending invitations in any organization: revoke, or re-issue the link.
router.delete("/organizations/:id/invitations/:invitationId", revokeOrgInvitation);
router.post("/organizations/:id/invitations/:invitationId/resend", resendOrgInvitation);

export default router;
