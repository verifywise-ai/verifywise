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
   * The provider's models list: read by the key check
   * (`services/llmKeyVerification.ts`) and by the form's model list
   * (`services/llmModelListing.ts`), so the list URL and auth live here once.
   */
  models: LLMProviderModels;
}

/** One entry of a provider's models list. */
export interface ListedModelEntry {
  /** The id as listed (Gemini's "models/" prefix removed). */
  id: string;
  /** The provider's display name, else the id. */
  name: string;
  /** Whether the model can serve chat (capability fields and name rules). */
  chat: boolean;
}

/** One page of a models list. */
export interface ModelListPage {
  entries: ListedModelEntry[];
  /** The next page's token; absent on the last page. */
  next?: string;
}

export interface LLMProviderModels {
  /**
   * The models list URL, given the key's stored URL (else `defaultUrl`)
   * without its trailing slashes.
   */
  url: (base: string) => string;
  /** The auth headers; the key's custom headers are applied over them. */
  auth: (key: string) => Record<string, string>;
  /** The page in the body, or null when the body is not a models list. */
  parse: (body: string) => ModelListPage | null;
  /** The URL of the page after `firstUrl` for a `next` token. */
  nextUrl?: (firstUrl: string, token: string) => string;
  /**
   * A query parameter the model listing adds to ask for chat models only.
   * The key check leaves it off, so a stored non-chat model is still found.
   */
  chatOnlyQuery?: { name: string; value: string };
  /**
   * The model the form's list picks first, when the provider lists it.
   * Listing only: a key without a model still runs on the spec's
   * `defaultModel`. Unset means the spec's `defaultModel`.
   */
  defaultModel?: string;
}

/**
 * Model ids that are not chat models whatever the provider says: embeddings,
 * speech, images, video, music, moderation, rerankers, guard models, OCR,
 * and the legacy completion-only base models (babbage, davinci).
 */
const NOT_CHAT_ID =
  /embed|whisper|tts|speech|audio|transcri|voxtral|dall-e|image|imagen|moderation|rerank|guard|realtime|veo|sora|video|lyria|ocr|babbage|davinci/i;

/** True unless the id names a non-chat model (case-insensitive name rules). */
export function isChatModelId(id: string): boolean {
  return !NOT_CHAT_ID.test(id);
}

/** The Anthropic API version every request to Anthropic sends. */
export const ANTHROPIC_VERSION = "2023-06-01";

/** Model an Anthropic key falls back to when it has no model set. */
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5-5";

/** Gemini names its models "models/gemini-3.8-flash"; the key stores "gemini-3.8-flash". */
export const withoutModelsPrefix = (id: string): string =>
  id.startsWith("models/") ? id.slice("models/".length) : id;

const modelsUnder = (url: string) => `${url}/models`;
const fixedUrl = (listUrl: string) => () => listUrl;
const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
const nonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;
const includesString = (value: unknown, wanted: string): boolean =>
  Array.isArray(value) && value.includes(wanted);

interface ListShape {
  /** The array in the body (`{ data: [...] }`); null means the body is the array. */
  listKey: string | null;
  idField: string;
  /** Gemini only: drop the "models/" prefix its ids carry; others keep ids as listed. */
  stripModelsPrefix?: boolean;
  /** The display-name field; the id when unset or not a string. */
  nameField?: string;
  /**
   * Whether the provider's own fields mark the entry as a chat model. The
   * name rules (`isChatModelId`) apply on top, for every provider.
   */
  chat: (entry: Json) => boolean;
  /** The next page's token in the body, if any. */
  next?: (body: Json) => string | undefined;
}

const listParser =
  ({ listKey, idField, stripModelsPrefix, nameField, chat, next }: ListShape) =>
  (body: string): ModelListPage | null => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
    const root = asObject(parsed);
    const list = listKey === null ? parsed : root?.[listKey];
    if (!Array.isArray(list)) return null;
    const entries: ListedModelEntry[] = [];
    for (const item of list) {
      const entry = asObject(item);
      const rawId = entry?.[idField];
      if (!entry || typeof rawId !== "string" || rawId.length === 0) continue;
      const id = stripModelsPrefix ? withoutModelsPrefix(rawId) : rawId;
      const name = nameField ? nonEmptyString(entry[nameField]) : undefined;
      entries.push({ id, name: name ?? id, chat: chat(entry) && isChatModelId(id) });
    }
    const token = root && next ? next(root) : undefined;
    return token ? { entries, next: token } : { entries };
  };

/** No capability field: the name rules alone decide. */
const anyEntry = () => true;

/** The URL with one more query parameter, the value encoded. */
export const withParam = (url: string, name: string, value: string) =>
  `${url}${url.includes("?") ? "&" : "?"}${name}=${encodeURIComponent(value)}`;
const pageParam = (name: string) => (firstUrl: string, token: string) =>
  withParam(firstUrl, name, token);

/** OpenAI-style `{ data: [{ id }] }`, chat by name rules. */
const OPENAI_STYLE_MODELS: LLMProviderModels = {
  url: modelsUnder,
  auth: bearer,
  parse: listParser({ listKey: "data", idField: "id", chat: anyEntry }),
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
    defaultModel: ANTHROPIC_DEFAULT_MODEL,
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createAnthropic({ apiKey, baseURL, headers })(modelId),
    models: {
      url: fixedUrl("https://api.anthropic.com/v1/models?limit=1000"),
      defaultModel: "claude-haiku-4-5-20251001",
      auth: (key) => ({ "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION }),
      parse: listParser({
        listKey: "data",
        idField: "id",
        nameField: "display_name",
        chat: anyEntry,
        next: (body) => (body.has_more === true ? nonEmptyString(body.last_id) : undefined),
      }),
      nextUrl: pageParam("after_id"),
    },
  },
  {
    name: "OpenAI",
    defaultUrl: "https://api.openai.com/v1/",
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
    models: {
      ...OPENAI_STYLE_MODELS,
      url: fixedUrl("https://api.openai.com/v1/models"),
      defaultModel: "gpt-4.1-mini",
    },
  },
  {
    name: "OpenRouter",
    defaultUrl: "https://openrouter.ai/api/v1/",
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
    models: {
      // The list is public; the key is sent anyway, as on every other request.
      url: fixedUrl("https://openrouter.ai/api/v1/models"),
      // OpenRouter lists vendor-prefixed ids; the runtime default stays as is.
      defaultModel: "openai/gpt-4o-mini",
      auth: bearer,
      parse: listParser({
        listKey: "data",
        idField: "id",
        nameField: "name",
        chat: (entry) => {
          const outputs = asObject(entry.architecture)?.output_modalities;
          return outputs === undefined || includesString(outputs, "text");
        },
      }),
    },
  },
  {
    name: "Custom",
    defaultUrl: null,
    defaultModel: "gpt-4o-mini",
    openAiEmbeddings: true,
    jsonFallback: whenUrlSet,
    build: buildOpenAI,
    models: OPENAI_STYLE_MODELS,
  },
  {
    name: "Gemini",
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-3.8-flash",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createGoogle({ apiKey, baseURL, headers })(modelId),
    models: {
      // The list is paged (50 by default); ask for the largest page.
      url: (url) => `${url}/models?pageSize=1000`,
      auth: (key) => ({ "x-goog-api-key": key }),
      // Names come as "models/gemini-3.8-flash"; the parser strips the prefix.
      parse: listParser({
        listKey: "models",
        idField: "name",
        stripModelsPrefix: true,
        nameField: "displayName",
        chat: (entry) => includesString(entry.supportedGenerationMethods, "generateContent"),
        next: (body) => nonEmptyString(body.nextPageToken),
      }),
      nextUrl: pageParam("pageToken"),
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
    models: OPENAI_STYLE_MODELS,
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
    models: OPENAI_STYLE_MODELS,
  },
  {
    name: "Cohere",
    defaultUrl: "https://api.cohere.com/v2",
    defaultModel: "command-a-03-2025",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createCohere({ apiKey, baseURL, headers })(modelId),
    models: {
      // The models list is a v1 endpoint, whatever version the key's URL names.
      // It is paged (20 by default); ask for the largest page.
      url: fixedUrl("https://api.cohere.com/v1/models?page_size=1000"),
      auth: bearer,
      parse: listParser({
        listKey: "models",
        idField: "name",
        nameField: "name",
        chat: (entry) => includesString(entry.endpoints, "chat"),
        next: (body) => nonEmptyString(body.next_page_token),
      }),
      nextUrl: pageParam("page_token"),
      chatOnlyQuery: { name: "endpoint", value: "chat" },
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
    models: OPENAI_STYLE_MODELS,
  },
  {
    name: "DeepSeek",
    defaultUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createDeepSeek({ apiKey, baseURL, headers })(modelId),
    models: { ...OPENAI_STYLE_MODELS, url: fixedUrl("https://api.deepseek.com/models") },
  },
  {
    name: "Together",
    defaultUrl: "https://api.together.xyz/v1",
    defaultModel: "Qwen/Qwen3.6-Plus",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createTogetherAI({ apiKey, baseURL, headers })(modelId),
    models: {
      ...OPENAI_STYLE_MODELS,
      // A bare array, each entry typed ("chat", "embedding", "image", ...).
      parse: listParser({
        listKey: null,
        idField: "id",
        nameField: "display_name",
        chat: (entry) => entry.type === "chat",
      }),
    },
  },
  {
    name: "Fireworks",
    defaultUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/kimi-k3",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createFireworks({ apiKey, baseURL, headers })(modelId),
    models: OPENAI_STYLE_MODELS,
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
