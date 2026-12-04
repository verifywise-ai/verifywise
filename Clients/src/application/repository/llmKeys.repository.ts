import { LLMKeysModel } from "../../domain/models/Common/llmKeys/llmKeys.model";
import { apiServices } from "../../infrastructure/api/networkServices";

/**
 * Create and update go through /v1/llm-keys, which checks the key with its
 * provider before saving. A refusal is a 400 and "could not check" a 409,
 * both with { message, code }; skip_verification: true saves past the 409.
 */
export type LLMKeyWriteBody = Partial<LLMKeysModel> & { skip_verification?: boolean };

export async function createLLMKey({ body }: { body: LLMKeyWriteBody }): Promise<any> {
  // The form shows refusals and failures itself, so no global toast.
  const response = await apiServices.post("/v1/llm-keys", body, {
    suppressGlobalErrorToast: true,
  });
  return response;
}

export async function editLLMKey({
  id,
  body,
}: {
  id: string;
  body: LLMKeyWriteBody;
}): Promise<any> {
  const response = await apiServices.patch(`/v1/llm-keys/${id}`, body, {
    suppressGlobalErrorToast: true,
  });
  return response;
}

/** A chat model a key can use, as its provider lists it. */
export interface LLMKeyModelOption {
  id: string;
  name: string;
}

/**
 * The chat models a key can use. `defaultModel` is the server's default for
 * the provider when the list has it; `complete` is false when the provider's
 * list was cut short.
 */
export interface LLMKeyModelList {
  models: LLMKeyModelOption[];
  defaultModel: string | null;
  complete: boolean;
}

/** What POST /v1/llm-keys/models needs: the key before it is saved. */
export type LLMKeyModelsBody = Pick<LLMKeyWriteBody, "name" | "key" | "url" | "custom_headers">;

const toModelList = (data: unknown): LLMKeyModelList => {
  const list = (data as { data?: Partial<LLMKeyModelList> } | undefined)?.data;
  return {
    models: Array.isArray(list?.models) ? list.models : [],
    defaultModel: typeof list?.defaultModel === "string" ? list.defaultModel : null,
    complete: list?.complete !== false,
  };
};

/**
 * The models a key that is not saved yet can use. The provider refusing the
 * key is a 400 with { message, code: "invalid_key" }; not reaching it is a
 * 409 with { message, code: "unreachable" }. The form shows both itself.
 */
export async function listLLMKeyModels({
  body,
  signal,
}: {
  body: LLMKeyModelsBody;
  signal?: AbortSignal;
}): Promise<LLMKeyModelList> {
  const response = await apiServices.post("/v1/llm-keys/models", body, {
    signal,
    suppressGlobalErrorToast: true,
  });
  return toModelList(response.data);
}

/** The models a saved key can use, with its stored key, URL and headers. */
export async function listStoredLLMKeyModels({
  id,
  signal,
}: {
  id: string;
  signal?: AbortSignal;
}): Promise<LLMKeyModelList> {
  const response = await apiServices.get(`/v1/llm-keys/${encodeURIComponent(id)}/models`, {
    signal,
    suppressGlobalErrorToast: true,
  });
  return toModelList(response.data);
}

export async function getLLMKeys(): Promise<any> {
  const response = await apiServices.get("/llm-keys");
  return response;
}

export async function getLLMKey(name: string): Promise<any> {
  const response = await apiServices.get(`/llm-keys/${name}`);
  return response;
}

export async function deleteLLMKey(id: string): Promise<any> {
  const response = await apiServices.delete(`/llm-keys/${id}`);
  return response;
}

export interface LLMKeyStatus {
  hasKeys: boolean;
  keyCount: number;
  providers: string[];
}

export async function getLLMKeyStatus(): Promise<LLMKeyStatus> {
  const response = await apiServices.get("/llm-keys/status");
  const status = (response.data as any)?.data as LLMKeyStatus | undefined;
  // A body without a status (a proxy page, a cached or truncated response) is
  // a failed load, not "no keys": callers show the add-a-key prompt only on a
  // real answer.
  if (typeof status?.hasKeys !== "boolean") {
    throw new Error("Unexpected LLM key status response");
  }
  return status;
}
