import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { listUseCaseTemplates } from "../../controllers/useCaseTemplates.ctrl";

const router = express.Router();

// Templates prefill the "Create use case" form, so reading them takes the
// permission that creating a use case takes (POST /api/projects).
router.get("/", authenticateJWT, authorize("useCase.edit"), listUseCaseTemplates);

export default router;
