/**
 * The AI Gateway's store of original prompts. Both calls show their own errors,
 * so neither raises the global toast.
 */
import { apiServices } from "../../infrastructure/api/networkServices";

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
  return response.data;
}

export async function setRawPromptStore(on: boolean): Promise<void> {
  await apiServices.put(
    "/ai-gateway/guardrails/settings",
    { store_raw_prompts: on },
    { suppressGlobalErrorToast: true },
  );
}
