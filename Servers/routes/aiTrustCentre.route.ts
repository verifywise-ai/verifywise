import express from "express";
const router = express.Router();
import { createMemoryUpload, handleUploadError } from "../utils/upload.utils";
// Security: bounded upload config (30MB/file, 10 files, MIME allowlist).
const upload = createMemoryUpload();
import { validateVisibility } from "../middleware/validateAITrustCentreVisibility.middleware";

import {
  createAITrustResource,
  createAITrustSubprocessor,
  deleteAITrustResource,
  deleteAITrustSubprocessor,
  deleteCompanyLogo,
  getAITrustCentreOverview,
  getAITrustCentrePublicPage,
  getAITrustCentrePublicResource,
  getAITrustCentreResources,
  getAITrustCentreSubprocessors,
  getCompanyLogo,
  updateAITrustOverview,
  updateAITrustResource,
  updateAITrustSubprocessor,
  uploadCompanyLogo,
} from "../controllers/aiTrustCentre.ctrl";

import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import { validateId } from "../domain.layer/validations/id.valid";
import {
  validateAITrustHashParam,
  validateAITrustHashWithIdParam,
  validateCreateAITrustResource,
  validateCreateAITrustSubprocessor,
  validateUpdateAITrustOverview,
  validateUpdateAITrustResource,
  validateUpdateAITrustSubprocessor,
} from "../middleware/validators/aiTrustCentre.validator";

// The trust centre is the organization's public page: changing it is an
// organization setting.
const ORG_ADMIN = authorize("organization.admin");

router.get("/overview", authenticateJWT, getAITrustCentreOverview);
router.get("/resources", authenticateJWT, getAITrustCentreResources);
router.get("/subprocessors", authenticateJWT, getAITrustCentreSubprocessors);
router.get("/:hash", validateAITrustHashParam, validateVisibility, getAITrustCentrePublicPage);
router.get("/:hash/logo", validateAITrustHashParam, validateVisibility, getCompanyLogo);
router.get(
  "/:hash/resources/:id",
  validateAITrustHashWithIdParam,
  validateVisibility,
  getAITrustCentrePublicResource,
);

router.post(
  "/resources",
  authenticateJWT,
  ORG_ADMIN,
  upload.single("file"),
  handleUploadError,
  validateCreateAITrustResource,
  createAITrustResource,
);
router.post(
  "/subprocessors",
  authenticateJWT,
  ORG_ADMIN,
  validateCreateAITrustSubprocessor,
  createAITrustSubprocessor,
);
router.post(
  "/logo",
  authenticateJWT,
  ORG_ADMIN,
  upload.single("logo"),
  handleUploadError,
  uploadCompanyLogo,
);

router.put(
  "/overview",
  authenticateJWT,
  ORG_ADMIN,
  validateUpdateAITrustOverview,
  updateAITrustOverview,
);
router.put(
  "/resources/:id",
  authenticateJWT,
  ORG_ADMIN,
  upload.single("file"),
  handleUploadError,
  validateUpdateAITrustResource,
  updateAITrustResource,
);
router.put(
  "/subprocessors/:id",
  authenticateJWT,
  ORG_ADMIN,
  validateUpdateAITrustSubprocessor,
  updateAITrustSubprocessor,
);

router.delete("/logo", authenticateJWT, ORG_ADMIN, deleteCompanyLogo);
router.delete(
  "/resources/:id",
  authenticateJWT,
  ORG_ADMIN,
  validateId("id"),
  deleteAITrustResource,
);
router.delete(
  "/subprocessors/:id",
  authenticateJWT,
  ORG_ADMIN,
  validateId("id"),
  deleteAITrustSubprocessor,
);

export default router;
