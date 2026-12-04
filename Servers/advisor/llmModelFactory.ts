import { getProviderSpec, type LanguageModel } from "./llmProviders";

/** What `detectProvider` infers from a free-form key name. */
export type DetectedProvider = "Anthropic" | "OpenAI";

/** Raw `llm_keys` row shape. There is no `provider` column — it is inferred. */
export interface LLMKeyRow {
  name?: string | null;
  key: string;
  url?: string | null;
  model?: string | null;
  custom_headers?: Record<string, string> | null;
}

export function detectProvider(name: string | null | undefined): DetectedProvider {
  const n = (name || "").toLowerCase();
  return n.includes("anthropic") || n.includes("claude") ? "Anthropic" : "OpenAI";
}

/**
 * The registry entry for a row: an exact match on the stored provider name,
 * else the Anthropic or OpenAI entry `detectProvider` infers from a free-form
 * name (rows written before the name was a fixed list).
 */
function specFor(name: string | null | undefined) {
  return getProviderSpec(name) ?? getProviderSpec(detectProvider(name))!;
}

/**
 * The model id `createModelFromKey` will actually call out to: `row.model`
 * when set, else the provider's default. Exported so callers that need to
 * *record* which model produced a result (e.g. traceability fields) use the
 * same id the SDK used, rather than persisting `row.model ?? null` and
 * silently losing the default-substitution case.
 */
export function resolveModelId(row: Pick<LLMKeyRow, "name" | "model">): string {
  return row.model || specFor(row.name).defaultModel;
}

/**
 * Build an AI SDK model from a raw llm_keys row.
 *
 * For the OpenAI SDK path (OpenAI, OpenRouter, Custom and unknown names) the
 * openai.chat() branch is load-bearing: only native OpenAI implements the
 * Responses API, so any custom baseURL (OpenRouter, vLLM) must go through
 * Chat Completions or every call fails.
 *
 * Note: llm_keys.url is auto-populated for every non-Custom provider, so in
 * practice baseURL is set for nearly every key and this routes almost all
 * OpenAI traffic through Chat Completions — including native OpenAI. That is
 * deliberate: Chat Completions is universally supported, and it is the path
 * aiSummarizer has been using in production. The bare-callable (Responses)
 * branch remains for keys with genuinely no url, or when a caller asks for
 * it with `openAiApi: "responses"`.
 */
export function createModelFromKey(
  row: LLMKeyRow,
  opts: { openAiApi?: "chat" | "responses" } = {},
): LanguageModel {
  const baseURL = row.url || undefined;
  return specFor(row.name).build({
    apiKey: row.key,
    baseURL,
    headers: row.custom_headers || undefined,
    modelId: resolveModelId(row),
    openAiApi: opts.openAiApi ?? (baseURL ? "chat" : "responses"),
  });
}
