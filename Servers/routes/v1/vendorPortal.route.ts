/**
 * Vendor portal (vendor assessments extension), mounted at /api/v1/vendor-portal.
 *
 * Public: reached by vendor contacts, who are not users. No staff middleware is used here.
 * The first three routes take the invitation token in the body (it travels after `#` in the
 * link, so it is never in a URL the server or a proxy sees). The others require a portal
 * session (authenticateVendorPortal), which names the one assessment they act on; no route
 * has an assessment or organization id in its path.
 *
 * The extension gate is inside the invitation and session checks: a link or session of an
 * organization that has the extension off answers like one that does not exist.
 *
 * Clients/nginx.conf keeps this path out of the access log.
 */
import express from "express";
import {
  deleteFile,
  getAssessment,
  getFile,
  postFile,
  postSubmit,
  putAnswers,
  readInvitation,
  requestInvitationCode,
  verifyInvitationCode,
} from "../../controllers/vendorPortal.ctrl";
import {
  vendorPortalCodeLimiter,
  vendorPortalFilesLimiter,
  vendorPortalInvitationLimiter,
  vendorPortalSaveLimiter,
  vendorPortalVerifyLimiter,
} from "../../middleware/rateLimit.middleware";
import { authenticateVendorPortal } from "../../middleware/vendorPortal.middleware";
import {
  EVIDENCE_EXTENSIONS,
  MAX_EVIDENCE_FILE_BYTES,
} from "../../services/vendorAssessments/evidence.service";
import { createMemoryUpload, createUploadErrorHandler } from "../../utils/upload.utils";

const router = express.Router();

// By extension here; the service then decides the type from the file's bytes. The type a
// browser claims is not used: it differs between systems for the same file.
const upload = createMemoryUpload({
  fileSize: MAX_EVIDENCE_FILE_BYTES,
  files: 1,
  extensions: EVIDENCE_EXTENSIONS,
});
const handleUploadError = createUploadErrorHandler(
  MAX_EVIDENCE_FILE_BYTES,
  "This file type is not accepted. Upload a PDF, DOCX, XLSX, PNG, JPG, TXT or CSV file.",
);

router.post("/invitation", vendorPortalInvitationLimiter, readInvitation);
router.post("/invitation/code", vendorPortalCodeLimiter, requestInvitationCode);
router.post("/invitation/verify", vendorPortalVerifyLimiter, verifyInvitationCode);

router.get("/assessment", authenticateVendorPortal, getAssessment);
router.put("/assessment/answers", authenticateVendorPortal, vendorPortalSaveLimiter, putAnswers);
router.post("/assessment/submit", authenticateVendorPortal, vendorPortalSaveLimiter, postSubmit);
router.post(
  "/assessment/files",
  authenticateVendorPortal,
  vendorPortalFilesLimiter,
  upload.single("file"),
  handleUploadError,
  postFile,
);
router.get("/assessment/files/:id", authenticateVendorPortal, vendorPortalFilesLimiter, getFile);
router.delete(
  "/assessment/files/:id",
  authenticateVendorPortal,
  vendorPortalFilesLimiter,
  deleteFile,
);

export default router;
