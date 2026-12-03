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
  /** Live key check (list models). Filled in per provider by the key-check task. */
  check?: {
    listUrl: (url: string) => string;
    auth: (key: string) => Record<string, string>;
    idsFrom: (body: string) => string[] | null;
  };
}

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
    defaultModel: "gemini-2.5-flash",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createGoogle({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "Mistral",
    defaultUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createMistral({ apiKey, baseURL, headers })(modelId),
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
  },
  {
    name: "Cohere",
    defaultUrl: "https://api.cohere.com/v2",
    defaultModel: "command-a-03-2025",
    openAiEmbeddings: false,
    jsonFallback: never,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createCohere({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "Groq",
    defaultUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createGroq({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "DeepSeek",
    defaultUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-chat",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createDeepSeek({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "Together",
    defaultUrl: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createTogetherAI({ apiKey, baseURL, headers })(modelId),
  },
  {
    name: "Fireworks",
    defaultUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    openAiEmbeddings: false,
    jsonFallback: always,
    build: ({ apiKey, baseURL, headers, modelId }) =>
      createFireworks({ apiKey, baseURL, headers })(modelId),
  },
];

const SPECS_BY_NAME = new Map<string, LLMProviderSpec>(SPECS.map((s) => [s.name, s]));

/** The registry entry for a stored provider name (exact match), else null. */
export function getProviderSpec(name: string | null | undefined): LLMProviderSpec | null {
  return (name && SPECS_BY_NAME.get(name)) || null;
}
