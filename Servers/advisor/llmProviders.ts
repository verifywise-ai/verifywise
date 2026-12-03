import { createAnthropic } from "@ai-sdk/anthropic";
import { createCohere } from "@ai-sdk/cohere";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createFireworks } from "@ai-sdk/fireworks";
import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createTogetherAI } from "@ai-sdk/togetherai";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel as AnyLanguageModel } from "ai";

/**
 * Every provider an organization can store an LLM key for. The stored
 * `llm_keys.name` is one of these strings; there is no separate provider
 * column.
 */
export const LLM_PROVIDER_NAMES = [
  "Anthropic",
  "OpenAI",
  "OpenRouter",
  "Custom",
  "Gemini",
  "Mistral",
  "xAI",
  "Cohere",
  "Groq",
  "DeepSeek",
  "Together",
  "Fireworks",
] as const;

export type LLMProvider = (typeof LLM_PROVIDER_NAMES)[number];

/**
 * The model object a provider factory returns. `ai`'s `LanguageModel` also
 * admits a bare gateway model-id string; the factories here never return
 * one, so callers keep the object type they had before the registry.
 */
export type LanguageModel = Extract<AnyLanguageModel, { specificationVersion: "v4" }>;

export interface LLMProviderBuildArgs {
  apiKey: string;
  baseURL?: string;
  headers?: Record<string, string>;
  modelId: string;
  /** OpenAI-family only: Chat Completions or the Responses API. */
  openAiApi: "chat" | "responses";
}

export interface LLMProviderSpec {
  name: LLMProvider;
  /** Pre-filled `llm_keys.url`; null means the Admin must supply one. */
  defaultUrl: string | null;
  /** Model used when the key has no model set. */
  defaultModel: string;
  /** Whether the advisor can use this key for OpenAI-style embeddings. */
  openAiEmbeddings: boolean;
  /** Whether structured-output calls wrap the model in the JSON-object fallback. */
  jsonFallback: (hasUrl: boolean) => boolean;
  build: (args: LLMProviderBuildArgs) => LanguageModel;
  /**
   * Key check by listing models (`services/llmKeyVerification.ts`). Unset for
   * Anthropic, OpenAI, OpenRouter and Custom, which have their own checks.
   */
  check?: LLMProviderCheck;
}

export interface LLMProviderCheck {
  /**
   * The models list URL, given the key's stored URL (else `defaultUrl`)
   * without its trailing slashes.
   */
  listUrl: (url: string) => string;
  /** The auth headers; the key's custom headers are applied over them. */
  auth: (key: string) => Record<string, string>;
  /** Model ids in the list body, or null when the body is not a list. */
  idsFrom: (body: string) => string[] | null;
  /**
   * Whether the body says more pages follow. A model missing from a page
   * that is not the last one is left unchecked rather than reported.
   */
  hasMorePages?: (body: string) => boolean;
}

const modelsUnder = (url: string) => `${url}/models`;
const fixedUrl = (listUrl: string) => () => listUrl;
const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** True when the body's `field` holds a non-empty next-page token. */
const nextPageToken =
  (field: string) =>
  (body: string): boolean => {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (!parsed || typeof parsed !== "object") return false;
      const token = (parsed as Record<string, unknown>)[field];
      return typeof token === "string" && token.length > 0;
    } catch {
      return false;
    }
  };

/**
 * The string `field` of each entry in a list. `listKey` names the array in
 * the body (`{ data: [...] }`); null means the body is the array itself.
 */
const idsFromList =
  (listKey: string | null, field: string) =>
  (body: string): string[] | null => {
    try {
      const parsed = JSON.parse(body) as unknown;
      const list =
        listKey === null
          ? parsed
          : parsed && typeof parsed === "object"
            ? (parsed as Record<string, unknown>)[listKey]
            : undefined;
      if (!Array.isArray(list)) return null;
      const ids = list
        .map((m) =>
          m && typeof m === "object" ? (m as Record<string, unknown>)[field] : undefined,
        )
        .filter((id): id is string => typeof id === "string");
      return ids.length > 0 ? ids : null;
    } catch {
      return null;
    }
  };

const OPENAI_STYLE_CHECK: LLMProviderCheck = {
  listUrl: modelsUnder,
  auth: bearer,
  idsFrom: idsFromList("data", "id"),
};

/**
 * The OpenAI SDK path shared by OpenAI, OpenRouter and Custom. Only native
 * OpenAI implements the Responses API, so any custom baseURL goes through
 * Chat Completions (see `createModelFromKey` for the default rule).
 */
const buildOpenAI = ({ apiKey, baseURL, headers, modelId, openAiApi }: LLMProviderBuildArgs) => {
  const openai = createOpenAI({ apiKey, baseURL, headers });
  return openAiApi === "chat" ? openai.chat(modelId) : openai(modelId);
};

const whenUrlSet = (hasUrl: boolean) => hasUrl;
const never = () => false;
const always = () => true;

const SPECS: LLMProviderSpec[] = [
  {
    name: "Anthropic",
    defaultUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createAnthropic({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "OpenAI",
    defaultUrl: "https://api.openai.com/v1/",
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
  },
  {
    name: "OpenRouter",
    defaultUrl: "https://openrouter.ai/api/v1/",
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
  },
  {
    name: "Custom",
    defaultUrl: null,
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
  },
  {
    name: "Gemini",
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-3.8-flash",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createGoogle({ apiKey, baseURL, headers })(modelId),
    check: {
      // The list is paged (50 by default); ask for the largest page.
      listUrl: (url) => `${url}/models?pageSize=1000`,
      auth: (key) => ({ "x-goog-api-key": key }),
      // Names come as "models/gemini-3.8-flash"; the check strips the prefix.
      idsFrom: idsFromList("models", "name"),
      hasMorePages: nextPageToken("nextPageToken"),
    },
  },
  {
    name: "Mistral",
    defaultUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createMistral({ apiKey, baseURL, headers })(modelId),
    check: OPENAI_STYLE_CHECK,
  },
  {
    name: "xAI",
    defaultUrl: "https://api.x.ai/v1",
    // First id in the client's xAI catalogue
    // (Clients/src/presentation/utils/providers/xai/models.json).
    defaultModel: "grok-4.7",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createXai({ apiKey, baseURL, headers })(modelId),
    check: OPENAI_STYLE_CHECK,
  },
  {
    name: "Cohere",
    defaultUrl: "https://api.cohere.com/v2",
    defaultModel: "command-a-03-2025",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createCohere({ apiKey, baseURL, headers })(modelId),
    check: {
      // The models list is a v1 endpoint, whatever version the key's URL names.
      // It is paged (20 by default); ask for the largest page.
      listUrl: fixedUrl("https://api.cohere.com/v1/models?page_size=1000"),
      auth: bearer,
      idsFrom: idsFromList("models", "name"),
      hasMorePages: nextPageToken("next_page_token"),
    },
  },
  {
    name: "Groq",
    defaultUrl: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-120b",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createGroq({ apiKey, baseURL, headers })(modelId),
    check: OPENAI_STYLE_CHECK,
  },
  {
    name: "DeepSeek",
    defaultUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createDeepSeek({ apiKey, baseURL, headers })(modelId),
    check: { ...OPENAI_STYLE_CHECK, listUrl: fixedUrl("https://api.deepseek.com/models") },
  },
  {
    name: "Together",
    defaultUrl: "https://api.together.xyz/v1",
    defaultModel: "Qwen/Qwen3.6-Plus",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createTogetherAI({ apiKey, baseURL, headers })(modelId),
    check: { ...OPENAI_STYLE_CHECK, idsFrom: idsFromList(null, "id") },
  },
  {
    name: "Fireworks",
    defaultUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/kimi-k3",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createFireworks({ apiKey, baseURL, headers })(modelId),
    check: OPENAI_STYLE_CHECK,
  },
];

const SPECS_BY_NAME = new Map<string, LLMProviderSpec>(SPECS.map((s) => [s.name, s]));

/** The registry entry for a stored provider name (exact match), else null. */
export function getProviderSpec(name: string | null | undefined): LLMProviderSpec | null {
  return (name && SPECS_BY_NAME.get(name)) || null;
}

/** The parts of a key the embedding call needs. */
export interface EmbeddingKeySource {
  provider: LLMProvider;
  apiKey: string;
  baseURL: string;
  headers?: Record<string, string>;
}

/**
 * The key to use for OpenAI-style embeddings (tool routing, control
 * matching), or undefined when the provider has no such endpoint; callers
 * then fall back to keyword scoring.
 */
export function embeddingKeyFor({ provider, apiKey, baseURL, headers }: EmbeddingKeySource) {
  return getProviderSpec(provider)?.openAiEmbeddings ? { apiKey, baseURL, headers } : undefined;
}
