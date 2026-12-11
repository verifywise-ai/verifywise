/**
 * Framework evidence suggestions, served at /api/v1/framework-evidence-suggestions.
 *
 * The router checks access to the use case (read for the GETs, the write rule
 * and framework.edit for decisions and runs); these handlers act only on the
 * use case that check allowed.
 */

import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { logFailure, logProcessing, logSuccess } from "../utils/logger/logHelper";
import { translateError } from "../utils/i18n.utils";
import { getLLMKeysWithKeyQuery } from "../utils/llmKey.utils";
import { checkedUseCaseId } from "../middleware/projectAccess.middleware";
import {
  getRequirementRowsQuery,
  getRequirementSource,
  listSuggestionsQuery,
  SUGGESTION_STATUSES,
  type SuggestionStatus,
  type Viewer,
} from "../utils/frameworkEvidenceSuggestions.utils";
import {
  decideSuggestion,
  getSuggestionStatus,
  requestFrameworkEvidenceSuggestions,
  type Decision,
} from "../services/frameworkEvidenceSuggestions";

const FILE = "frameworkEvidenceSuggestions.ctrl.ts";

const viewerOf = (req: Request): Viewer => ({
  userId: Number(req.userId),
  role: req.role ?? "",
});

/**
 * The use case the route guard allowed (undefined when it is not in the
 * caller's organization: the handler answers 404) and the framework id.
 */
const routeIds = (req: Request, res: Response) => ({
  projectId: checkedUseCaseId(res),
  frameworkId: Number(req.params.frameworkId),
});

const useCaseNotFound = (req: Request, res: Response) =>
  res.status(404).json(STATUS_CODE[404](req.t!("Use case not found")));

/** GET /projects/:projectId/frameworks/:frameworkId/status */
export async function getStatus(req: Request, res: Response) {
  const { projectId, frameworkId } = routeIds(req, res);
  if (projectId === undefined) return useCaseNotFound(req, res);
  try {
    const status = await getSuggestionStatus(
      req.organizationId!,
      projectId,
      frameworkId,
      viewerOf(req),
    );
    return res.status(200).json(STATUS_CODE[200](status));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: `Failed to read evidence suggestion status for project ${projectId}, framework ${frameworkId}`,
      functionName: "getStatus",
      fileName: FILE,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

const firstQueryValue = (value: unknown): string | undefined => {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" ? v : undefined;
};

/** GET /projects/:projectId/frameworks/:frameworkId/suggestions?status&entity_type&impl_id */
export async function listSuggestions(req: Request, res: Response) {
  const { projectId, frameworkId } = routeIds(req, res);
  if (projectId === undefined) return useCaseNotFound(req, res);

  const status = (firstQueryValue(req.query.status) ?? "suggested") as SuggestionStatus;
  if (!(SUGGESTION_STATUSES as readonly string[]).includes(status)) {
    return res
      .status(400)
      .json(STATUS_CODE[400](req.t!("Status must be suggested, accepted or dismissed")));
  }
  const entityType = firstQueryValue(req.query.entity_type);
  const rawImplId = firstQueryValue(req.query.impl_id);
  const implId = rawImplId !== undefined && /^\d+$/.test(rawImplId) ? Number(rawImplId) : NaN;
  if ((entityType === undefined) !== (rawImplId === undefined)) {
    return res
      .status(400)
      .json(STATUS_CODE[400](req.t!("entity_type and impl_id must be given together")));
  }
  if (rawImplId !== undefined && !(implId > 0)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid ID")));
  }

  try {
    const source = getRequirementSource(frameworkId);
    if (!source) return res.status(200).json(STATUS_CODE[200]([]));
    const rows = await listSuggestionsQuery(source, req.organizationId!, projectId, viewerOf(req), {
      status,
      ...(entityType !== undefined ? { entityType, implId } : {}),
    });
    return res.status(200).json(STATUS_CODE[200](rows));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: `Failed to list evidence suggestions for project ${projectId}, framework ${frameworkId}`,
      functionName: "listSuggestions",
      fileName: FILE,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

const decide = (decision: Decision) => async (req: Request, res: Response) => {
  const suggestionId = Number(req.params.id);
  const functionName = decision === "accepted" ? "acceptSuggestion" : "dismissSuggestion";
  logProcessing({
    description: `${functionName} ${suggestionId}`,
    functionName,
    fileName: FILE,
    userId: req.userId!,
    organizationId: req.organizationId,
  });

  try {
    const outcome = await decideSuggestion({
      suggestionId,
      organizationId: req.organizationId!,
      viewer: viewerOf(req),
      decision,
    });

    switch (outcome.kind) {
      case "not_found":
        return res.status(404).json(STATUS_CODE[404](req.t!("Record not found")));
      case "file_forbidden":
        return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
      case "already_decided":
        return res
          .status(409)
          .json(STATUS_CODE[409](req.t!("This suggestion was already decided")));
      case "requirement_gone":
        return res
          .status(409)
          .json(STATUS_CODE[409](req.t!("The requirement is no longer on this use case")));
      case "pending_approval":
        return res
          .status(403)
          .json(
            STATUS_CODE[403](
              req.t!(
                "This use case has a pending approval request and cannot be modified until the approval process is complete.",
              ),
            ),
          );
    }

    await logSuccess({
      eventType: "Update",
      description:
        decision === "accepted"
          ? `Accepted evidence suggestion ${suggestionId}: file ${outcome.suggestion.file_id} linked as evidence`
          : `Dismissed evidence suggestion ${suggestionId}`,
      functionName,
      fileName: FILE,
      userId: req.userId!,
      organizationId: req.organizationId,
    });
    return res.status(200).json(
      STATUS_CODE[200]({
        suggestion: outcome.suggestion,
        file: outcome.file,
        link_created: outcome.link_created,
      }),
    );
  } catch (error) {
    await logFailure({
      eventType: "Update",
      description: `Failed to decide evidence suggestion ${suggestionId}`,
      functionName,
      fileName: FILE,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/** POST /:id/accept */
export const acceptSuggestion = decide("accepted");

/** POST /:id/dismiss */
export const dismissSuggestion = decide("dismissed");

/** POST /projects/:projectId/frameworks/:frameworkId/analyze-and-match */
export async function analyzeAndMatch(req: Request, res: Response) {
  const { projectId, frameworkId } = routeIds(req, res);
  if (projectId === undefined) return useCaseNotFound(req, res);
  const organizationId = req.organizationId!;
  try {
    const source = getRequirementSource(frameworkId);
    if (!source) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("This framework gets no evidence suggestions")));
    }
    // One requirement row is enough to know the framework is on the use case.
    const rows = await getRequirementRowsQuery(source, organizationId, projectId);
    if (rows.length === 0) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Framework not found")));
    }
    if ((await getLLMKeysWithKeyQuery(organizationId)).length === 0) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("No LLM keys configured for this organization.")));
    }

    await requestFrameworkEvidenceSuggestions({
      organizationId,
      projectId,
      frameworkId,
      userId: Number(req.userId),
      role: req.role ?? "",
      mode: "analyze_and_match",
    });
    await logSuccess({
      eventType: "Update",
      description: `Queued analyze and match for project ${projectId}, framework ${frameworkId}`,
      functionName: "analyzeAndMatch",
      fileName: FILE,
      userId: req.userId!,
      organizationId,
    });
    const status = await getSuggestionStatus(organizationId, projectId, frameworkId, viewerOf(req));
    return res.status(202).json(STATUS_CODE[202](status));
  } catch (error) {
    await logFailure({
      eventType: "Update",
      description: `Failed to queue analyze and match for project ${projectId}, framework ${frameworkId}`,
      functionName: "analyzeAndMatch",
      fileName: FILE,
      error: error as Error,
      userId: req.userId!,
      organizationId,
    });
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
