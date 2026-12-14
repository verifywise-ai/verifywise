/**
 * Copilot usage extension, served at /api/v1/copilot-usage: the Microsoft 365 connection,
 * the teams it covers, its settings, its reviewers, its purposes and their approvals, and what
 * was and was not checked. Every route needs a token, the extension enabled for the caller's
 * organization (404 for one that is not in the pilot) and a permission, reads included:
 * organization.admin for the purposes and approvals, requireCopilotResults (organization.admin
 * or a current reviewer) for the results, extension.admin for everything else. The one
 * exception is /access, which tells every member what they may open. The permission is set per
 * route, so a new route must name its own. A refusal carries `{ message, code }`: in `data` for
 * a 4xx, in `error` for a 502 (Microsoft did not answer).
 */
import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import authorize from "../../middleware/accessControl.middleware";
import { requireExtensionEnabled } from "../../middleware/requireExtensionEnabled.middleware";
import {
  addCopilotUsageStarterPurposes,
  checkCopilotUsageConnection,
  checkCopilotUsageTeam,
  completeCopilotUsageConsent,
  completeCopilotUsageSignIn,
  confirmCopilotUsageNotice,
  createCopilotUsageApproval,
  createCopilotUsagePurpose,
  deleteCopilotUsageApproval,
  deleteCopilotUsagePurpose,
  disconnectCopilotUsage,
  getCopilotUsageAccess,
  getCopilotUsageCoverage,
  getCopilotUsagePurposes,
  getCopilotUsageSettings,
  previewCopilotUsagePrompts,
  requireCopilotResults,
  startCopilotUsageSignIn,
  updateCopilotUsageApproval,
  updateCopilotUsagePurpose,
  updateCopilotUsageReviewers,
  updateCopilotUsageSettings,
  updateCopilotUsageTeams,
} from "../../extensions/copilot-usage/copilotUsage.ctrl";

const router = express.Router();

router.use(authenticateJWT);
router.use(requireExtensionEnabled("copilot-usage"));

const extensionAdmin = authorize("extension.admin");
const organizationAdmin = authorize("organization.admin");

router.get("/access", getCopilotUsageAccess);
router.get("/coverage", requireCopilotResults, getCopilotUsageCoverage);

router.get("/settings", extensionAdmin, getCopilotUsageSettings);
router.put("/settings", extensionAdmin, updateCopilotUsageSettings);
router.put("/reviewers", extensionAdmin, updateCopilotUsageReviewers);

router.put("/teams", extensionAdmin, updateCopilotUsageTeams);
router.post("/teams/check", extensionAdmin, checkCopilotUsageTeam);

// 404 unless the deployment turned the preview on (COPILOT_USAGE_PROMPT_PREVIEW).
router.post("/prompts/preview", extensionAdmin, previewCopilotUsagePrompts);

router.post("/connection/notice", extensionAdmin, confirmCopilotUsageNotice);
router.post("/connection/sign-in", extensionAdmin, startCopilotUsageSignIn);
router.post("/connection/sign-in/complete", extensionAdmin, completeCopilotUsageSignIn);
router.post("/connection/consent/complete", extensionAdmin, completeCopilotUsageConsent);
router.post("/connection/check", extensionAdmin, checkCopilotUsageConnection);
router.delete("/connection", extensionAdmin, disconnectCopilotUsage);

router.get("/purposes", organizationAdmin, getCopilotUsagePurposes);
router.post("/purposes", organizationAdmin, createCopilotUsagePurpose);
router.post("/purposes/starter", organizationAdmin, addCopilotUsageStarterPurposes);
router.put("/purposes/:id", organizationAdmin, updateCopilotUsagePurpose);
router.delete("/purposes/:id", organizationAdmin, deleteCopilotUsagePurpose);

router.post("/approvals", organizationAdmin, createCopilotUsageApproval);
router.put("/approvals/:id", organizationAdmin, updateCopilotUsageApproval);
router.delete("/approvals/:id", organizationAdmin, deleteCopilotUsageApproval);

export default router;
