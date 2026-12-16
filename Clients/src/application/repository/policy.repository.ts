// src/repositories/policies.repository.ts

import { apiServices } from "../../infrastructure/api/networkServices";
import { APIError } from "../tools/error";
import { PolicyManagerModel } from "../../domain/models/Common/policy/policyManager.model";
import {
  PolicyApprovalState,
  PolicyClause,
  PolicyClauseCounts,
  PolicyClauseInput,
  PolicyClauseLinkOptionGroup,
  PolicyClauseList,
  PolicyInput,
} from "../../domain/interfaces/i.policy";

function extractData<T>(response: { data: { data: T } }): T {
  return response.data.data;
}

export async function getAllPolicies({
  suppressGlobalErrorToast,
}: {
  /** Skip the global error toast; the caller shows its own message. */
  suppressGlobalErrorToast?: boolean;
} = {}): Promise<PolicyManagerModel[]> {
  try {
    const response = await apiServices.get<{ message: string; data: PolicyManagerModel[] }>(
      "/policies",
      suppressGlobalErrorToast ? { suppressGlobalErrorToast } : {},
    );
    return extractData<PolicyManagerModel[]>(response);
  } catch (error: any) {
    throw new APIError("Failed to fetch policies", error?.response?.status, error);
  }
}

export async function getAllTags(): Promise<string[]> {
  try {
    const response = await apiServices.get<{ message: string; data: string[] }>("/policies/tags");
    return extractData<string[]>(response);
  } catch (error: any) {
    throw new APIError("Failed to fetch tags", error?.response?.status, error);
  }
}

export async function getPolicyById(id: string): Promise<PolicyManagerModel> {
  try {
    const response = await apiServices.get<{
      message: string;
      data: PolicyManagerModel | PolicyManagerModel[];
    }>(`/policies/${id}`);
    const data = extractData<PolicyManagerModel | PolicyManagerModel[]>(response);
    return Array.isArray(data) ? data[0] : data;
  } catch (error: any) {
    throw new APIError(`Failed to fetch policy with ID ${id}`, error?.response?.status, error);
  }
}

export async function createPolicy(input: PolicyInput): Promise<PolicyManagerModel> {
  try {
    const response = await apiServices.post<{ message: string; data: PolicyManagerModel }>(
      "/policies",
      input,
    );
    return extractData<PolicyManagerModel>(response);
  } catch (error: any) {
    throw new APIError("Failed to create policy", error?.response?.status, error);
  }
}

/** A field left out of `input` is left unchanged on the server. */
export async function updatePolicy(
  id: number,
  input: Partial<PolicyInput>,
): Promise<PolicyManagerModel> {
  try {
    const response = await apiServices.put<{ message: string; data: PolicyManagerModel }>(
      `/policies/${id}`,
      input,
    );
    return extractData<PolicyManagerModel>(response);
  } catch (error: any) {
    throw new APIError(`Failed to update policy with ID ${id}`, error?.response?.status, error);
  }
}

export async function deletePolicy(id: number): Promise<void> {
  try {
    await apiServices.delete(`/policies/${id}`);
  } catch (error: any) {
    throw new APIError(`Failed to delete policy with ID ${id}`, error?.response?.status, error);
  }
}

export interface DocxImportResponse {
  html: string;
  warnings: string[];
  /** Images in the document that were not imported. Absent on older servers. */
  skippedImages?: number;
}

export async function importDocxToHtml(file: File): Promise<DocxImportResponse> {
  try {
    const formData = new FormData();
    formData.append("file", file);
    const response = await apiServices.post<{
      message: string;
      data: DocxImportResponse;
    }>("/policies/import/docx", formData, { headers: { "Content-Type": "multipart/form-data" } });
    return extractData<DocxImportResponse>(response);
  } catch (error: any) {
    throw new APIError("Failed to import DOCX file", error?.response?.status, error);
  }
}

export type BulkPolicyAction = "archive" | "set_reviewer" | "set_tags";

export interface BulkUpdatePoliciesPayload {
  ids: number[];
  action: BulkPolicyAction;
  reviewerId?: number;
  tags?: string[];
}

export async function bulkUpdatePolicies(
  payload: BulkUpdatePoliciesPayload,
): Promise<{ updated: number; action: BulkPolicyAction }> {
  try {
    const response = await apiServices.patch<{
      message: string;
      data: { updated: number; action: BulkPolicyAction };
    }>("/policies/bulk", payload);
    return extractData<{ updated: number; action: BulkPolicyAction }>(response);
  } catch (error: any) {
    throw new APIError("Failed to perform bulk policy update", error?.response?.status, error);
  }
}

// ── Approval (api/v1/policies) ──────────────────────────────────────
// These rethrow the request error untouched: its message is the server's
// translated reason (for example "This policy already has a pending approval
// request"), which the approval section shows in place of a global toast.

export async function getPolicyApproval(id: number): Promise<PolicyApprovalState> {
  const response = await apiServices.get<{ message: string; data: PolicyApprovalState }>(
    `/v1/policies/${id}/approval`,
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyApprovalState>(response);
}

export async function submitPolicyForApproval(
  id: number,
  workflowId?: number,
): Promise<{ request_id: number; policy: PolicyManagerModel }> {
  // workflow_id must be a JSON number; the server rejects a string.
  const body = workflowId === undefined ? {} : { workflow_id: Number(workflowId) };
  const response = await apiServices.post<{
    message: string;
    data: { request_id: number; policy: PolicyManagerModel };
  }>(`/v1/policies/${id}/submit-for-approval`, body, { suppressGlobalErrorToast: true });
  return extractData<{ request_id: number; policy: PolicyManagerModel }>(response);
}

export async function approvePolicyDirectly(
  id: number,
  comment?: string,
): Promise<PolicyManagerModel> {
  const body = comment ? { comment } : {};
  const response = await apiServices.post<{ message: string; data: PolicyManagerModel }>(
    `/v1/policies/${id}/approve`,
    body,
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyManagerModel>(response);
}

/** Policies assigned directly to each folder: { [folderId]: count }. */
export async function getPolicyFolderCounts(): Promise<Record<number, number>> {
  const response = await apiServices.get<{ message: string; data: Record<number, number> }>(
    "/v1/policies/folder-counts",
  );
  return extractData<Record<number, number>>(response);
}

// ── Clauses (api/v1/policies/:id/clauses) ───────────────────────────
// Writes rethrow the request error untouched, so the clause dialog can show
// the server's translated reason (a field error, or the pending-approval lock).

export async function getPolicyClauses(policyId: number): Promise<PolicyClauseList> {
  const response = await apiServices.get<{ message: string; data: PolicyClauseList }>(
    `/v1/policies/${policyId}/clauses`,
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyClauseList>(response);
}

export async function createPolicyClause(
  policyId: number,
  input: PolicyClauseInput,
): Promise<PolicyClause> {
  const response = await apiServices.post<{ message: string; data: PolicyClause }>(
    `/v1/policies/${policyId}/clauses`,
    input,
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyClause>(response);
}

export async function updatePolicyClause(
  policyId: number,
  clauseId: number,
  input: PolicyClauseInput,
): Promise<PolicyClause> {
  const response = await apiServices.put<{ message: string; data: PolicyClause }>(
    `/v1/policies/${policyId}/clauses/${clauseId}`,
    input,
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyClause>(response);
}

export async function deletePolicyClause(policyId: number, clauseId: number): Promise<void> {
  await apiServices.delete(`/v1/policies/${policyId}/clauses/${clauseId}`, {
    suppressGlobalErrorToast: true,
  });
}

export async function getPolicyClauseLinkOptions(): Promise<PolicyClauseLinkOptionGroup[]> {
  const response = await apiServices.get<{
    message: string;
    data: PolicyClauseLinkOptionGroup[];
  }>("/v1/policies/clause-link-options", { suppressGlobalErrorToast: true });
  return extractData<PolicyClauseLinkOptionGroup[]>(response);
}

/** Clause counts per policy: { [policyId]: { total, linked } }. */
export async function getPolicyClauseCounts(): Promise<PolicyClauseCounts> {
  const response = await apiServices.get<{ message: string; data: PolicyClauseCounts }>(
    "/v1/policies/clause-counts",
    { suppressGlobalErrorToast: true },
  );
  return extractData<PolicyClauseCounts>(response);
}
