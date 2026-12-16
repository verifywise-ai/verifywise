/**
 * /api/v1/policies clause endpoints: list a policy's clauses with their live
 * status, create, update and delete a clause, the picker's link options and
 * the clause counts for the policy list. Thin handlers: the rules live in
 * services/policies/policyClauses.service.ts.
 */
import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";
import * as policyClausesService from "../services/policies/policyClauses.service";
import {
  invalidIdResponse,
  isDomainError,
  parsePolicyId,
  sendDomainError,
} from "./policyApproval.ctrl";

const FILE_NAME = "policyClauses.ctrl.ts";

const invalidClauseIdResponse = (req: Request, res: Response) =>
  res.status(400).json(STATUS_CODE[400](req.t!("Invalid clause ID")));

type EventType = "Read" | "Create" | "Update" | "Delete";

/** Logs and answers a failed call: domain errors map to 4xx, anything else to 500. */
async function fail(
  req: Request,
  res: Response,
  error: unknown,
  eventType: EventType,
  functionName: string,
  description: string,
) {
  if (!isDomainError(error)) {
    await logFailure({
      eventType,
      description,
      functionName,
      fileName: FILE_NAME,
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId,
    });
  }
  return (
    sendDomainError(req, res, error) ??
    res.status(500).json(STATUS_CODE[500](translateError(req, error)))
  );
}

// GET /v1/policies/:id/clauses
export async function getPolicyClauses(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  const policyId = parsePolicyId(req);
  if (policyId === null) return invalidIdResponse(req, res);

  logProcessing({
    description: `Listing clauses of policy ${policyId}`,
    functionName: "getPolicyClauses",
    fileName: FILE_NAME,
    userId: req.userId!,
    organizationId,
  });
  try {
    const result = await policyClausesService.listPolicyClauses(organizationId, policyId);
    await logSuccess({
      eventType: "Read",
      description: `Listed ${result.total} clauses of policy ${policyId}`,
      functionName: "getPolicyClauses",
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId,
    });
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    return fail(
      req,
      res,
      error,
      "Read",
      "getPolicyClauses",
      `Failed to list clauses of policy ${policyId}`,
    );
  }
}

// POST /v1/policies/:id/clauses  body { text, link_type?, link_id? }
export async function createPolicyClause(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  const userId = req.userId!;
  const policyId = parsePolicyId(req);
  if (policyId === null) return invalidIdResponse(req, res);

  logProcessing({
    description: `Adding a clause to policy ${policyId}`,
    functionName: "createPolicyClause",
    fileName: FILE_NAME,
    userId,
    organizationId,
  });
  try {
    const clause = await policyClausesService.createPolicyClause({
      organizationId,
      policyId,
      userId,
      body: req.body,
    });
    await logSuccess({
      eventType: "Create",
      description: `Clause ${clause.id} added to policy ${policyId}`,
      functionName: "createPolicyClause",
      fileName: FILE_NAME,
      userId,
      organizationId,
    });
    return res.status(201).json(STATUS_CODE[201](clause));
  } catch (error) {
    return fail(
      req,
      res,
      error,
      "Create",
      "createPolicyClause",
      `Failed to add a clause to policy ${policyId}`,
    );
  }
}

// PUT /v1/policies/:id/clauses/:clauseId  body { text, link_type?, link_id? }
export async function updatePolicyClause(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  const userId = req.userId!;
  const policyId = parsePolicyId(req);
  if (policyId === null) return invalidIdResponse(req, res);
  const clauseId = parsePolicyId(req, "clauseId");
  if (clauseId === null) return invalidClauseIdResponse(req, res);

  logProcessing({
    description: `Updating clause ${clauseId} of policy ${policyId}`,
    functionName: "updatePolicyClause",
    fileName: FILE_NAME,
    userId,
    organizationId,
  });
  try {
    const clause = await policyClausesService.updatePolicyClause({
      organizationId,
      policyId,
      clauseId,
      userId,
      body: req.body,
    });
    await logSuccess({
      eventType: "Update",
      description: `Clause ${clauseId} of policy ${policyId} updated`,
      functionName: "updatePolicyClause",
      fileName: FILE_NAME,
      userId,
      organizationId,
    });
    return res.status(200).json(STATUS_CODE[200](clause));
  } catch (error) {
    return fail(
      req,
      res,
      error,
      "Update",
      "updatePolicyClause",
      `Failed to update clause ${clauseId} of policy ${policyId}`,
    );
  }
}

// DELETE /v1/policies/:id/clauses/:clauseId
export async function deletePolicyClause(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  const userId = req.userId!;
  const policyId = parsePolicyId(req);
  if (policyId === null) return invalidIdResponse(req, res);
  const clauseId = parsePolicyId(req, "clauseId");
  if (clauseId === null) return invalidClauseIdResponse(req, res);

  logProcessing({
    description: `Deleting clause ${clauseId} of policy ${policyId}`,
    functionName: "deletePolicyClause",
    fileName: FILE_NAME,
    userId,
    organizationId,
  });
  try {
    await policyClausesService.deletePolicyClause({ organizationId, policyId, clauseId, userId });
    await logSuccess({
      eventType: "Delete",
      description: `Clause ${clauseId} of policy ${policyId} deleted`,
      functionName: "deletePolicyClause",
      fileName: FILE_NAME,
      userId,
      organizationId,
    });
    return res.status(200).json(STATUS_CODE[200]({ id: clauseId }));
  } catch (error) {
    return fail(
      req,
      res,
      error,
      "Delete",
      "deletePolicyClause",
      `Failed to delete clause ${clauseId} of policy ${policyId}`,
    );
  }
}

// GET /v1/policies/clause-link-options
export async function getPolicyClauseLinkOptions(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  logProcessing({
    description: "Listing clause link options",
    functionName: "getPolicyClauseLinkOptions",
    fileName: FILE_NAME,
    userId: req.userId!,
    organizationId,
  });
  try {
    const groups = await policyClausesService.getPolicyClauseLinkOptions(organizationId);
    await logSuccess({
      eventType: "Read",
      description: "Listed clause link options",
      functionName: "getPolicyClauseLinkOptions",
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId,
    });
    return res.status(200).json(STATUS_CODE[200](groups));
  } catch (error) {
    return fail(
      req,
      res,
      error,
      "Read",
      "getPolicyClauseLinkOptions",
      "Failed to list clause link options",
    );
  }
}

// GET /v1/policies/clause-counts
export async function getPolicyClauseCounts(req: Request, res: Response) {
  const organizationId = req.organizationId!;
  logProcessing({
    description: "Counting policy clauses",
    functionName: "getPolicyClauseCounts",
    fileName: FILE_NAME,
    userId: req.userId!,
    organizationId,
  });
  try {
    const counts = await policyClausesService.getPolicyClauseCounts(organizationId);
    await logSuccess({
      eventType: "Read",
      description: "Counted policy clauses",
      functionName: "getPolicyClauseCounts",
      fileName: FILE_NAME,
      userId: req.userId!,
      organizationId,
    });
    return res.status(200).json(STATUS_CODE[200](counts));
  } catch (error) {
    return fail(req, res, error, "Read", "getPolicyClauseCounts", "Failed to count policy clauses");
  }
}
