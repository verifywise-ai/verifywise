import express from "express";
const router = express.Router();

import {
  getAllAssessments,
  getAnswers,
  getAssessmentById,
  getAssessmentByProjectId,
  createAssessment,
  updateAssessmentById,
  deleteAssessmentById,
} from "../controllers/assessment.ctrl";

import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import {
  requireProjectAccess,
  requireUseCaseAccessVia,
} from "../middleware/projectAccess.middleware";
import { useCaseOfAssessment } from "../utils/useCaseOfChild.utils";

// GET requests
router.get("/", authenticateJWT, getAllAssessments);
router.get("/getAnswers/:id", authenticateJWT, getAnswers);
router.get("/:id", authenticateJWT, getAssessmentById);
router.get("/project/byid/:id", authenticateJWT, getAssessmentByProjectId);

// POST requests
// Writes need useCase.edit and write access to every use case they touch: the
// assessment's current one and, for project_id in the body, the target one.
router.post(
  "/",
  authenticateJWT,
  authorize("useCase.edit"),
  requireProjectAccess("project_id", "body"),
  createAssessment,
);

// PUT requests
router.put(
  "/:id",
  authenticateJWT,
  authorize("useCase.edit"),
  requireUseCaseAccessVia(useCaseOfAssessment),
  requireProjectAccess("project_id", "body"),
  updateAssessmentById,
);

// DELETE requests
router.delete(
  "/:id",
  authenticateJWT,
  authorize("useCase.edit"),
  requireUseCaseAccessVia(useCaseOfAssessment),
  deleteAssessmentById,
);

export default router;
