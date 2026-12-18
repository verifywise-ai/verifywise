import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { requireExtensionEnabled } from "../../middleware/requireExtensionEnabled.middleware";
import {
  archiveVendorQuestionnaireTemplate,
  createVendorQuestionnaireTemplate,
  deleteVendorQuestionnaireTemplate,
  duplicateVendorQuestionnaireTemplate,
  getVendorQuestionnaireTemplate,
  listVendorQuestionnaireTemplates,
  updateVendorQuestionnaireTemplate,
} from "../../controllers/vendorQuestionnaireTemplate.ctrl";

/**
 * Vendor assessments extension: questionnaire templates, served at
 * /api/v1/vendor-questionnaire-templates. Every route needs a token and the extension
 * enabled for the caller's organization. Reads are open to every member; writes need the
 * right to edit vendors.
 */
const router = express.Router();

router.use(authenticateJWT);
router.use(requireExtensionEnabled("vendor-assessments"));

// The first list copies the system template to the organization.
router.get("/", listVendorQuestionnaireTemplates);
router.get("/:id", getVendorQuestionnaireTemplate);

router.post("/", authorize("vendor.edit"), createVendorQuestionnaireTemplate);
router.patch("/:id", authorize("vendor.edit"), updateVendorQuestionnaireTemplate);
// Answers 409 for the system template and while an assessment references the template.
router.delete("/:id", authorize("vendor.edit"), deleteVendorQuestionnaireTemplate);

// `{ "archived": false }` restores; no body archives.
router.post("/:id/archive", authorize("vendor.edit"), archiveVendorQuestionnaireTemplate);
router.post("/:id/duplicate", authorize("vendor.edit"), duplicateVendorQuestionnaireTemplate);

export default router;
