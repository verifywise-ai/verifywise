import express from "express";
const router = express.Router();

import { getCEMarking, updateCEMarking } from "../controllers/ceMarking.ctrl";

import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import { requireProjectAccess } from "../middleware/projectAccess.middleware";
import { validateId } from "../domain.layer/validations/id.valid";

// GET CE Marking data for a project
router.get(
  "/:projectId",
  authenticateJWT,
  validateId("projectId"),
  requireProjectAccess("projectId"),
  getCEMarking,
);

// UPDATE CE Marking data for a project
router.put(
  "/:projectId",
  authenticateJWT,
  authorize("useCase.edit"),
  validateId("projectId"),
  requireProjectAccess("projectId"),
  updateCEMarking,
);

export default router;
