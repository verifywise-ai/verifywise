/**
 * Deployment license (self-hosted). The status is readable by every signed-in
 * user because it drives the evaluation badge in the sidebar. Installing and
 * removing a license is for super admins, since a license covers the whole
 * deployment; on a deployment with no super admin, holders of
 * organization.admin instead (services/license/licenseAccess.ts).
 */
import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import {
  getLicenseStatusHandler,
  installLicenseHandler,
  removeLicenseHandler,
  requireLicenseManager,
} from "../../controllers/license.ctrl";

const router = express.Router();

router.get("/", authenticateJWT, getLicenseStatusHandler);
router.put("/", authenticateJWT, requireLicenseManager, installLicenseHandler);
router.delete("/", authenticateJWT, requireLicenseManager, removeLicenseHandler);

export default router;
