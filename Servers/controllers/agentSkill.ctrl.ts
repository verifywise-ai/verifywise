/**
 * /api/v1/agent-skills: the agent skill registry. Thin handlers: bodies are read
 * in services/agentSkills/agentSkill.validation.ts, the rules live in
 * services/agentSkills/agentSkill.service.ts.
 */
import { Request, Response } from "express";
import * as skillService from "../services/agentSkills/agentSkill.service";
import {
  parseAgentIds,
  parseDraftUpdate,
  parseRevision,
  parseRevisionQuery,
  parseRowId,
  parseSendBack,
  parseSkillCreate,
  parseSkillFilters,
  parseSkillUpdate,
} from "../services/agentSkills/agentSkill.validation";
import { logFailure, logProcessing, logSuccess } from "../utils/logger/logHelper";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { isDomainError, sendDomainError } from "./policyApproval.ctrl";

const FILE_NAME = "agentSkill.ctrl.ts";

interface SkillRequest {
  req: Request;
  viewer: skillService.SkillViewer;
  /** The skill in the path; 0 on a route without one. */
  id: number;
  /** The version in the path; 0 on a route without one. */
  versionId: number;
}

async function viewerOf(req: Request): Promise<skillService.SkillViewer> {
  const [canWrite, canAudit, canAdmin] = await Promise.all([
    requestHasPermission(req, "agentSkill.write"),
    requestHasPermission(req, "agentSkill.audit"),
    requestHasPermission(req, "agentDiscovery.admin"),
  ]);
  return {
    userId: req.userId!,
    organizationId: req.organizationId!,
    canWrite,
    canAudit,
    canAdmin,
  };
}

/**
 * Builds a handler: reads the ids in the path (400 when one is not an id), runs
 * `run`, logs, and answers with its result or the status of its domain error.
 */
const handle =
  (
    functionName: string,
    eventType: "Read" | "Create" | "Update" | "Delete",
    run: (context: SkillRequest) => Promise<unknown>,
  ) =>
  async (req: Request, res: Response): Promise<Response> => {
    const id = req.params.id === undefined ? 0 : parseRowId(req.params.id);
    if (id === null) return res.status(400).json(STATUS_CODE[400](req.t!("Invalid skill ID")));
    const versionId = req.params.versionId === undefined ? 0 : parseRowId(req.params.versionId);
    if (versionId === null) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid version ID")));
    }

    // Ids only: the log is open to people who may not see a draft's name.
    const subject = `${functionName}${id ? `, skill ${id}` : ""}${versionId ? `, version ${versionId}` : ""}`;
    const log = {
      functionName,
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId: req.organizationId!,
    };
    logProcessing({ ...log, description: `Agent skills: ${subject}` });
    try {
      const result = await run({ req, viewer: await viewerOf(req), id, versionId });
      await logSuccess({ ...log, eventType, description: `Agent skills: ${subject}` });
      return eventType === "Create"
        ? res.status(201).json(STATUS_CODE[201](result))
        : res.status(200).json(STATUS_CODE[200](result));
    } catch (error) {
      if (!isDomainError(error)) {
        await logFailure({
          ...log,
          eventType,
          description: `Agent skills: ${subject} failed`,
          error: error as Error,
        });
      }
      return (
        sendDomainError(req, res, error) ??
        res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")))
      );
    }
  };

// GET /v1/agent-skills?search=&status=&owner=&agent=
export const listAgentSkills = handle("listAgentSkills", "Read", ({ req, viewer }) =>
  skillService.listSkills(viewer, parseSkillFilters(req.query)),
);

// GET /v1/agent-skills/:id
export const getAgentSkill = handle("getAgentSkill", "Read", ({ viewer, id }) =>
  skillService.getSkill(viewer, id),
);

// GET /v1/agent-skills/:id/history?limit=&offset=
export const getAgentSkillHistory = handle("getAgentSkillHistory", "Read", (context) => {
  const { req, viewer, id } = context;
  const limit = Math.min(parseRowId(req.query.limit) ?? 100, 500);
  return skillService.getSkillHistory(viewer, id, limit, parseRowId(req.query.offset) ?? 0);
});

// POST /v1/agent-skills  body { name, description, content, source_url?, tools? }
export const createAgentSkill = handle("createAgentSkill", "Create", ({ req, viewer }) =>
  skillService.createSkill(viewer, parseSkillCreate(req.body)),
);

// PATCH /v1/agent-skills/:id  body { name?, owner_id? }
export const updateAgentSkill = handle("updateAgentSkill", "Update", ({ req, viewer, id }) =>
  skillService.updateSkill(viewer, id, parseSkillUpdate(req.body)),
);

// POST /v1/agent-skills/:id/versions
export const startAgentSkillVersion = handle("startAgentSkillVersion", "Create", ({ viewer, id }) =>
  skillService.startVersion(viewer, id),
);

// PATCH /v1/agent-skills/:id/versions/:versionId
// body { revision, description?, content?, source_url?, tools? }
export const updateAgentSkillDraft = handle("updateAgentSkillDraft", "Update", (context) => {
  const { req, viewer, id, versionId } = context;
  return skillService.updateDraft(viewer, id, versionId, parseDraftUpdate(req.body));
});

// DELETE /v1/agent-skills/:id/versions/:versionId?revision=
export const discardAgentSkillDraft = handle("discardAgentSkillDraft", "Delete", (context) => {
  const { req, viewer, id, versionId } = context;
  return skillService.discardDraft(viewer, id, versionId, parseRevisionQuery(req.query));
});

// POST /v1/agent-skills/:id/versions/:versionId/submit  body { revision }
export const submitAgentSkillVersion = handle("submitAgentSkillVersion", "Update", (context) => {
  const { req, viewer, id, versionId } = context;
  return skillService.submitVersion(viewer, id, versionId, parseRevision(req.body));
});

// POST /v1/agent-skills/:id/versions/:versionId/withdraw  body { revision }
export const withdrawAgentSkillVersion = handle(
  "withdrawAgentSkillVersion",
  "Update",
  ({ req, viewer, id, versionId }) =>
    skillService.withdrawVersion(viewer, id, versionId, parseRevision(req.body)),
);

// POST /v1/agent-skills/:id/versions/:versionId/approve  body { revision }
export const approveAgentSkillVersion = handle("approveAgentSkillVersion", "Update", (context) => {
  const { req, viewer, id, versionId } = context;
  return skillService.approveVersion(viewer, id, versionId, parseRevision(req.body));
});

// POST /v1/agent-skills/:id/versions/:versionId/send-back  body { revision, note }
export const sendBackAgentSkillVersion = handle(
  "sendBackAgentSkillVersion",
  "Update",
  ({ req, viewer, id, versionId }) =>
    skillService.sendBackVersion(viewer, id, versionId, parseSendBack(req.body)),
);

// POST /v1/agent-skills/:id/retire
export const retireAgentSkill = handle("retireAgentSkill", "Update", ({ viewer, id }) =>
  skillService.retireSkill(viewer, id),
);

// POST /v1/agent-skills/:id/restore
export const restoreAgentSkill = handle("restoreAgentSkill", "Update", ({ viewer, id }) =>
  skillService.restoreSkill(viewer, id),
);

// PUT /v1/agent-skills/:id/agents  body { agent_ids }
export const setAgentSkillAgents = handle("setAgentSkillAgents", "Update", (context) => {
  const { req, viewer, id } = context;
  return skillService.setSkillAgents(viewer, id, parseAgentIds(req.body));
});
