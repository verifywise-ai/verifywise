import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import {
  requireProjectAccess,
  requireUseCaseAccessVia,
} from "../../middleware/projectAccess.middleware";
import { validateId } from "../../domain.layer/validations/id.valid";
import { getProjectOfSuggestionQuery } from "../../utils/frameworkEvidenceSuggestions.utils";
import {
  acceptSuggestion,
  analyzeAndMatch,
  dismissSuggestion,
  getStatus,
  listSuggestions,
} from "../../controllers/frameworkEvidenceSuggestions.ctrl";

/**
 * Evidence suggestions for a use case's framework requirements, served at
 * /api/v1/framework-evidence-suggestions.
 *
 * Reading needs read access to the use case. Accepting, dismissing and
 * "analyze and match" need the write rule on the use case and framework.edit;
 * analyze and match also needs fileManager.contribute, the permission the
 * analyze button of a single file requires.
 */
const router = express.Router();

router.use(authenticateJWT);

const projectFrameworkIds = [...validateId("projectId"), ...validateId("frameworkId")];

const useCaseOfSuggestion = requireUseCaseAccessVia(
  (id, organizationId) => getProjectOfSuggestionQuery(id, organizationId),
  { param: "id" },
);

// GET /projects/:projectId/frameworks/:frameworkId/status — run state and counts
router.get(
  "/projects/:projectId/frameworks/:frameworkId/status",
  projectFrameworkIds,
  requireProjectAccess("projectId"),
  getStatus,
);

// GET /projects/:projectId/frameworks/:frameworkId/suggestions — the suggestions
router.get(
  "/projects/:projectId/frameworks/:frameworkId/suggestions",
  projectFrameworkIds,
  requireProjectAccess("projectId"),
  listSuggestions,
);

// POST /projects/:projectId/frameworks/:frameworkId/analyze-and-match — analyze, then match
router.post(
  "/projects/:projectId/frameworks/:frameworkId/analyze-and-match",
  authorize("framework.edit"),
  authorize("fileManager.contribute"),
  projectFrameworkIds,
  requireProjectAccess("projectId"),
  analyzeAndMatch,
);

// POST /:id/accept — link the file to the requirement as evidence
router.post(
  "/:id/accept",
  authorize("framework.edit"),
  validateId("id"),
  useCaseOfSuggestion,
  acceptSuggestion,
);

// POST /:id/dismiss — dismiss the suggestion
router.post(
  "/:id/dismiss",
  authorize("framework.edit"),
  validateId("id"),
  useCaseOfSuggestion,
  dismissSuggestion,
);

export default router;
