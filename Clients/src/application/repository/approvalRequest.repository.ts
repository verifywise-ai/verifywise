import { apiServices } from "../../infrastructure/api/networkServices";
import type { ApiResponse } from "../../infrastructure/api/api.types";

export interface ApprovalRequestStep {
  id: number;
  step_name?: string;
  status?: string;
  date_assigned?: string;
  date_completed?: string;
  approver_ids?: number[];
  [key: string]: unknown;
}

export interface ApprovalRequest {
  id: number;
  workflow_id?: number;
  entity_type?: string;
  entity_id?: number;
  status?: string;
  requested_by?: number;
  created_at?: string;
  steps?: ApprovalRequestStep[];
  [key: string]: unknown;
}

export async function createApprovalRequest({
  body,
}: {
  body: Record<string, unknown>;
}): Promise<ApiResponse<unknown>> {
  const response = await apiServices.post<unknown>("/approval-requests", body);
  return response;
}

export async function getMyApprovalRequests({
  signal,
}: {
  signal?: AbortSignal;
} = {}): Promise<{ data: ApprovalRequest[] }> {
  const response = await apiServices.get<{ data: ApprovalRequest[] }>(
    "/approval-requests/my-requests",
    {
      signal,
    },
  );
  return response.data;
}

export async function getPendingApprovals({
  signal,
}: {
  signal?: AbortSignal;
} = {}): Promise<{ data: ApprovalRequest[] }> {
  const response = await apiServices.get<{ data: ApprovalRequest[] }>(
    "/approval-requests/pending-approvals",
    {
      signal,
    },
  );
  return response.data;
}

export async function getAllApprovalRequests({
  signal,
}: {
  signal?: AbortSignal;
} = {}): Promise<{ data: ApprovalRequest[] }> {
  const response = await apiServices.get<{ data: ApprovalRequest[] }>("/approval-requests/all", {
    signal,
  });
  return response.data;
}

export async function getApprovalRequestById({
  id,
  signal,
}: {
  id: number;
  signal?: AbortSignal;
}): Promise<{ data: ApprovalRequest }> {
  const response = await apiServices.get<{ data: ApprovalRequest }>(`/approval-requests/${id}`, {
    signal,
  });
  return response.data;
}

// Note: the cross-page refresh event for AI write actions is the
// `aiAction:completed` CustomEvent dispatched by RequestorApprovalModal
// (where it has access to the entity_type and tool name). See
// `application/events/aiActionEvents.ts`.

export async function approveRequest({
  id,
  body,
}: {
  id: number;
  body: { comments?: string };
}): Promise<ApiResponse<unknown>> {
  const response = await apiServices.post<unknown>(`/approval-requests/${id}/approve`, body);
  return response;
}

export async function rejectRequest({
  id,
  body,
}: {
  id: number;
  body: { comments?: string };
}): Promise<ApiResponse<unknown>> {
  const response = await apiServices.post<unknown>(`/approval-requests/${id}/reject`, body);
  return response;
}

export async function withdrawRequest({
  id,
  suppressGlobalErrorToast,
}: {
  id: number;
  /** Skip the global error toast; the caller shows its own message. */
  suppressGlobalErrorToast?: boolean;
}): Promise<ApiResponse<unknown>> {
  const url = `/approval-requests/${id}/withdraw`;
  const response = suppressGlobalErrorToast
    ? await apiServices.post<unknown>(url, {}, { suppressGlobalErrorToast })
    : await apiServices.post<unknown>(url, {});
  return response;
}
