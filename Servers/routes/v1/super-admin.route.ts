import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import superAdminOnly from "../../middleware/superAdminOnly.middleware";
import { listSuperAdminActivity } from "../../controllers/superAdminActivity.ctrl";

const router = express.Router();

// Deployment-wide super admin endpoints: every route needs a super admin.
router.use(authenticateJWT, superAdminOnly);

router.get("/activity", listSuperAdminActivity);

export default router;
