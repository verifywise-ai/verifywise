/**
 * Copilot usage extension, served at /api/v1/copilot-usage: the Microsoft 365 connection,
 * the teams it covers, its settings, its purposes and their approvals, and what was and was not
 * checked, and the organization's own Microsoft app registration. Every route needs a token, the
 * extension enabled for the caller's organization and a permission, reads included:
 * organization.admin for the purposes, the approvals and the results (requireCopilotResults, for
 * its own refusal), extension.admin for everything else. The one exception is /access, which
 * tells every member what they may open. The permission is set per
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
  dismissCopilotUsageFinding,
  getCopilotUsageAccess,
  getCopilotUsageAppRegistration,
  getCopilotUsageCoverage,
  getCopilotUsageFinding,
  getCopilotUsageFindings,
  getCopilotUsagePurposes,
  getCopilotUsageSettings,
  previewCopilotUsagePrompts,
  removeCopilotUsageAppRegistration,
  requireCopilotResults,
  saveCopilotUsageAppRegistration,
  startCopilotUsageSignIn,
  updateCopilotUsageApproval,
  updateCopilotUsagePurpose,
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
router.get("/findings", requireCopilotResults, getCopilotUsageFindings);
router.get("/findings/:id", requireCopilotResults, getCopilotUsageFinding);
router.post("/findings/:id/dismiss", requireCopilotResults, dismissCopilotUsageFinding);

router.get("/settings", extensionAdmin, getCopilotUsageSettings);
router.put("/settings", extensionAdmin, updateCopilotUsageSettings);

router.put("/teams", extensionAdmin, updateCopilotUsageTeams);
router.post("/teams/check", extensionAdmin, checkCopilotUsageTeam);

// 404 unless the deployment lists the organization in COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS.
router.post("/prompts/preview", extensionAdmin, previewCopilotUsagePrompts);

router.post("/connection/notice", extensionAdmin, confirmCopilotUsageNotice);
router.post("/connection/sign-in", extensionAdmin, startCopilotUsageSignIn);
router.post("/connection/sign-in/complete", extensionAdmin, completeCopilotUsageSignIn);
router.post("/connection/consent/complete", extensionAdmin, completeCopilotUsageConsent);
router.post("/connection/check", extensionAdmin, checkCopilotUsageConnection);
router.delete("/connection", extensionAdmin, disconnectCopilotUsage);

// Refused with 409 disconnect_first while Microsoft 365 is connected (save and remove).
router.get("/app-registration", extensionAdmin, getCopilotUsageAppRegistration);
router.put("/app-registration", extensionAdmin, saveCopilotUsageAppRegistration);
router.delete("/app-registration", extensionAdmin, removeCopilotUsageAppRegistration);

router.get("/purposes", organizationAdmin, getCopilotUsagePurposes);
router.post("/purposes", organizationAdmin, createCopilotUsagePurpose);
router.post("/purposes/starter", organizationAdmin, addCopilotUsageStarterPurposes);
router.put("/purposes/:id", organizationAdmin, updateCopilotUsagePurpose);
router.delete("/purposes/:id", organizationAdmin, deleteCopilotUsagePurpose);

router.post("/approvals", organizationAdmin, createCopilotUsageApproval);
router.put("/approvals/:id", organizationAdmin, updateCopilotUsageApproval);
router.delete("/approvals/:id", organizationAdmin, deleteCopilotUsageApproval);

export default router;
