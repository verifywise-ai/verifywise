import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
// accessControl.middleware exports authorize as its DEFAULT export.
import authorize from "../../middleware/accessControl.middleware";
import {
  approveAgentSkillVersion,
  createAgentSkill,
  discardAgentSkillDraft,
  getAgentSkill,
  getAgentSkillHistory,
  listAgentSkills,
  restoreAgentSkill,
  retireAgentSkill,
  sendBackAgentSkillVersion,
  setAgentSkillAgents,
  startAgentSkillVersion,
  submitAgentSkillVersion,
  updateAgentSkill,
  updateAgentSkillDraft,
  withdrawAgentSkillVersion,
} from "../../controllers/agentSkill.ctrl";

const router = express.Router();

// Any member of the organization may ask: the service leaves out, or answers
// 404 for, what the caller may not see.
router.get("/", authenticateJWT, listAgentSkills);
router.get("/:id", authenticateJWT, getAgentSkill);
router.get("/:id/history", authenticateJWT, getAgentSkillHistory);

// Open to the skill's owner or creator with agentSkill.write and to
// agentDiscovery.admin. authorize() takes one key and a custom role may hold
// either, so the service checks both and answers 403.
router.post("/", authenticateJWT, createAgentSkill);
router.patch("/:id", authenticateJWT, updateAgentSkill);
router.put("/:id/agents", authenticateJWT, setAgentSkillAgents);
router.post("/:id/versions", authenticateJWT, startAgentSkillVersion);
router.patch("/:id/versions/:versionId", authenticateJWT, updateAgentSkillDraft);
router.delete("/:id/versions/:versionId", authenticateJWT, discardAgentSkillDraft);
router.post("/:id/versions/:versionId/submit", authenticateJWT, submitAgentSkillVersion);
router.post("/:id/versions/:versionId/withdraw", authenticateJWT, withdrawAgentSkillVersion);

router.post(
  "/:id/versions/:versionId/approve",
  authenticateJWT,
  authorize("agentDiscovery.admin"),
  approveAgentSkillVersion,
);
router.post(
  "/:id/versions/:versionId/send-back",
  authenticateJWT,
  authorize("agentDiscovery.admin"),
  sendBackAgentSkillVersion,
);
router.post("/:id/retire", authenticateJWT, authorize("agentDiscovery.admin"), retireAgentSkill);
router.post("/:id/restore", authenticateJWT, authorize("agentDiscovery.admin"), restoreAgentSkill);

export default router;
