import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import superAdminOnly from "../../middleware/superAdminOnly.middleware";
import { createUserResetLink } from "../../controllers/superAdmin.ctrl";
import { listSuperAdminActivity } from "../../controllers/superAdminActivity.ctrl";

const router = express.Router();

// All routes require authentication + super-admin role. Deployment-level, not
// organization-scoped: a super admin acts across organizations by design
// (docs/technical/security/tenant-isolation.md, SuperAdmin exception).
router.use(authenticateJWT, superAdminOnly);

// Single-use password reset link for another user (seven days), emailed when
// mail is set up. The legacy /api/super-admin router is frozen.
router.post("/users/:id/reset-link", createUserResetLink);

// Log of super admin actions.
router.get("/activity", listSuperAdminActivity);

export default router;
