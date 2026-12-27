/**
 * The AI Gateway's store of original prompts. Every call shows its own errors,
 * so none raises the global toast.
 *
 * The prompts themselves come from the backend, which checks the permission and
 * writes the audit ledger. The status and the switch go to the gateway.
 */
import { apiServices } from "../../infrastructure/api/networkServices";

const ORIGINALS = "/v1/ai-gateway/raw-prompts";

export interface RawPromptStoreStatus {
  enabled: boolean;
  /** Why the gateway cannot use its key; null when it can. */
  key_problem: "missing" | "invalid" | "same_as_encryption_key" | null;
  /** Prompts given up, and when the last one was. */
  not_stored: number;
  not_stored_at: string | null;
}

/** Admins only: the gateway answers 403 to everyone else. */
export async function getRawPromptStoreStatus(signal?: AbortSignal): Promise<RawPromptStoreStatus> {
  const response = await apiServices.get<RawPromptStoreStatus>("/ai-gateway/raw-prompts/status", {
    signal,
    suppressGlobalErrorToast: true,
  });
  // The proxy answers 200 with an empty list while the gateway is down, which
  // must not read as "off".
  if (typeof response.data?.enabled !== "boolean") {
    throw new Error("The AI Gateway did not return the status of the store");
  }
  return response.data;
}

export async function setRawPromptStore(on: boolean): Promise<void> {
  await apiServices.put(
    "/ai-gateway/guardrails/settings",
    { store_raw_prompts: on },
    { suppressGlobalErrorToast: true },
  );
}

/** One stored prompt as listed: everything but its text. */
export interface OriginalPromptRow {
  id: number;
  ref: string;
  requested_at: string;
  guardrail_outcome: string;
  endpoint_id: number | null;
  endpoint_name: string | null;
  virtual_key_id: number | null;
  virtual_key_name: string | null;
  user_id: number | null;
  user_name: string | null;
}

export interface OriginalPromptPage {
  rows: OriginalPromptRow[];
  next_before_id: number | null;
  /** Every endpoint of the organization, to filter by: on the first page only. */
  endpoints?: { id: number; name: string }[];
}

/** The server's own names for the filters. */
export interface OriginalPromptFilters {
  endpoint_id?: string;
  outcome?: string;
  from?: string;
  to?: string;
}

/** One opened prompt. Its text must not be kept: see ViewOriginalPrompt. */
export interface OriginalPrompt {
  requested_at: string;
  endpoint_id: number | null;
  endpoint_name: string | null;
  incomplete: boolean;
  messages: unknown;
  template_values: unknown;
}

/** A page of stored prompts, newest first. */
export async function listOriginalPrompts(
  filters: OriginalPromptFilters,
  beforeId: number | null,
  signal?: AbortSignal,
): Promise<OriginalPromptPage> {
  const response = await apiServices.get<{ data: OriginalPromptPage }>(ORIGINALS, {
    ...filters,
    ...(beforeId === null ? {} : { before_id: beforeId }),
    signal,
    suppressGlobalErrorToast: true,
  });
  return response.data.data;
}

/**
 * One prompt with its text. Every call is recorded in the audit ledger, so it
 * is made once per click: never from a query, an effect or a retry.
 */
export async function openOriginalPrompt(ref: string, logId?: number): Promise<OriginalPrompt> {
  const response = await apiServices.post<{ data: OriginalPrompt }>(
    `${ORIGINALS}/${encodeURIComponent(ref)}/read`,
    logId === undefined ? {} : { logId },
    { suppressGlobalErrorToast: true },
  );
  return response.data.data;
}
