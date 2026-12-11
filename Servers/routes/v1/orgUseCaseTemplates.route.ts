import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { templateIdParam } from "../../middleware/validators/orgUseCaseTemplate.validator";
import {
  applyOrgUseCaseTemplateMissingHandler,
  createOrgUseCaseTemplateHandler,
  deleteOrgUseCaseTemplateHandler,
  getOrgUseCaseTemplateHandler,
  getOrgUseCaseTemplateMissingHandler,
  listOrgUseCaseTemplatesHandler,
  updateOrgUseCaseTemplateHandler,
} from "../../controllers/orgUseCaseTemplates.ctrl";

const router = express.Router();

// The organization's use case template library. Admins manage it
// (organization.admin); the use case form reads it through
// GET /use-case-templates/organization (useCase.edit).

/** List the organization's use case templates, by name, with how many use cases use each. */
router.get("/", authenticateJWT, authorize("organization.admin"), listOrgUseCaseTemplatesHandler);

/** Create a template: name, optional prefill fields, framework ids and up to 50 risks. */
router.post("/", authenticateJWT, authorize("organization.admin"), createOrgUseCaseTemplateHandler);

/** Read one template with its frameworks and risks. */
router.get(
  "/:id",
  authenticateJWT,
  authorize("organization.admin"),
  templateIdParam,
  getOrgUseCaseTemplateHandler,
);

/** Replace a template. Risks sent with an id keep it; risks left out are removed. */
router.put(
  "/:id",
  authenticateJWT,
  authorize("organization.admin"),
  templateIdParam,
  updateOrgUseCaseTemplateHandler,
);

/** Delete a template. Linked use cases and their risks stay; only the link clears. */
router.delete(
  "/:id",
  authenticateJWT,
  authorize("organization.admin"),
  templateIdParam,
  deleteOrgUseCaseTemplateHandler,
);

/**
 * The use cases linked to the template that lack some of its frameworks or
 * risks: per use case, the missing framework ids and template risk ids.
 * Retired and organization-wide projects are left out.
 */
router.get(
  "/:id/missing",
  authenticateJWT,
  authorize("organization.admin"),
  templateIdParam,
  getOrgUseCaseTemplateMissingHandler,
);

/**
 * Add selected missing items: body { items: [{ project_id, framework_ids,
 * template_risk_ids }] }, at most 500. Additions only, one transaction per use
 * case. Answers { updated, skipped: [{ project_id, project_title, reason,
 * frameworks_only, framework_ids? }] }; framework_ids lists the refused
 * frameworks on a frameworks-only "failed" skip.
 */
router.post(
  "/:id/apply",
  authenticateJWT,
  authorize("organization.admin"),
  templateIdParam,
  applyOrgUseCaseTemplateMissingHandler,
);

export default router;
