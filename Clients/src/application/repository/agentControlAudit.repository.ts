import CustomAxios from "../../infrastructure/api/customAxios";
import { filenameFromContentDisposition } from "../../presentation/utils/browserDownload.utils";

/**
 * Longer than the client's 120 s default: the gateway streams the activity in
 * batches. Still bounded, so a gateway that never answers frees the button.
 */
const EXPORT_TIMEOUT_MS = 15 * 60 * 1000;

// The Activity page shows its own message, so no global error toast (read by
// customAxios; a request option, not a query parameter).
const QUIET = { suppressGlobalErrorToast: true };

export type AgentControlExportFormat = "csv" | "json";

export interface AgentControlExportFilters {
  tool_name?: string;
  result_status?: string;
}

/**
 * Download Agent Control activity (Admins and Auditors only), oldest first,
 * with the Activity table's filters. The caller shows its own error message.
 */
export async function exportAgentControlActivity(
  format: AgentControlExportFormat,
  filters: AgentControlExportFilters = {},
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  const query = new URLSearchParams({ format });
  if (filters.tool_name) query.set("tool_name", filters.tool_name);
  if (filters.result_status) query.set("result_status", filters.result_status);
  const response = await CustomAxios.get(`/ai-gateway/mcp/audit/export?${query.toString()}`, {
    responseType: "blob",
    timeout: EXPORT_TIMEOUT_MS,
    signal,
    ...QUIET,
  });
  const fallback = `agent-control-audit-${new Date().toISOString().slice(0, 10)}.${format}`;
  return {
    blob: response.data,
    filename: filenameFromContentDisposition(response.headers?.["content-disposition"], fallback),
  };
}
