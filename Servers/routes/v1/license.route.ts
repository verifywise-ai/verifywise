/**
 * Deployment license (self-hosted). The status is readable by every signed-in
 * user because it drives the evaluation badge in the sidebar; installing and
 * removing a license is for super admins, since a license covers the whole
 * deployment rather than one organization.
 */
import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import superAdminOnly from "../../middleware/superAdminOnly.middleware";
import {
  getLicenseStatusHandler,
  installLicenseHandler,
  removeLicenseHandler,
} from "../../controllers/license.ctrl";

const router = express.Router();

router.get("/", authenticateJWT, getLicenseStatusHandler);
router.put("/", authenticateJWT, superAdminOnly, installLicenseHandler);
router.delete("/", authenticateJWT, superAdminOnly, removeLicenseHandler);

export default router;
