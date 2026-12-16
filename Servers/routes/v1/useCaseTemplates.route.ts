import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { listUseCaseTemplates } from "../../controllers/useCaseTemplates.ctrl";
import { listOrgUseCaseTemplatesHandler } from "../../controllers/orgUseCaseTemplates.ctrl";

const router = express.Router();

// Templates prefill the "Create use case" form, so reading them takes the
// permission that creating a use case takes (POST /api/projects).
router.get("/", authenticateJWT, authorize("useCase.edit"), listUseCaseTemplates);

/** List the organization's own use case templates for the "Create use case" picker. */
router.get(
  "/organization",
  authenticateJWT,
  authorize("useCase.edit"),
  listOrgUseCaseTemplatesHandler,
);

export default router;
