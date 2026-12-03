import { getModelsForProvider, type ModelInfo } from "../../../utils/providers";
import type { LLMProviderId } from "../../../../domain/models/Common/llmKeys/llmKeys.model";

/**
 * The model list the LLM keys form offers for each provider.
 *
 * Anthropic, OpenAI and OpenRouter use the shared lists as they are. Gemini,
 * Mistral and xAI reuse the shared Google, Mistral and xAI lists with the
 * provider's default model marked as recommended. The other five have short
 * lists here: the shared `PROVIDERS` registry feeds the Evals model picker,
 * so they stay out of it.
 *
 * Every list is a suggestion: the form always adds "Other (enter manually)".
 */

const COHERE_MODELS: ModelInfo[] = [
  { id: "command-a-03-2025", name: "Command A", recommended: true },
  { id: "command-a-reasoning-08-2025", name: "Command A Reasoning" },
  { id: "command-r-plus-08-2024", name: "Command R+" },
  { id: "command-r-08-2024", name: "Command R" },
  { id: "command-r7b-12-2024", name: "Command R7B" },
];

const GROQ_MODELS: ModelInfo[] = [
  { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B", recommended: true },
  { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B" },
];

const DEEPSEEK_MODELS: ModelInfo[] = [
  { id: "deepseek-flash", name: "DeepSeek Flash", recommended: true },
  { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
];

const TOGETHER_MODELS: ModelInfo[] = [
  { id: "Qwen/Qwen3.6-Plus", name: "Qwen3.6 Plus", recommended: true },
  { id: "deepseek-ai/DeepSeek-V4.1-Flash", name: "DeepSeek V4.1 Flash" },
  { id: "moonshotai/Kimi-K3.1-Pro", name: "Kimi K3.1 Pro" },
];

const FIREWORKS_MODELS: ModelInfo[] = [
  { id: "accounts/fireworks/models/kimi-k3", name: "Kimi K3", recommended: true },
  { id: "accounts/fireworks/models/glm-5p3-flash", name: "GLM 5.3 Flash" },
];

/** The Mistral default, which the shared list names only by version. */
const MISTRAL_LARGE_LATEST: ModelInfo = {
  id: "mistral-large-latest",
  name: "Mistral Large (latest)",
};

/**
 * A shared list with only `defaultId` marked recommended. When the list lacks
 * that model, `fallback` is put first.
 */
const withDefault = (models: ModelInfo[], defaultId: string, fallback?: ModelInfo) => {
  const list = !models.some((m) => m.id === defaultId) && fallback ? [fallback, ...models] : models;
  return list.map((m) => ({ ...m, recommended: m.id === defaultId }));
};

/** xAI's default: the shared list's recommended model, else its first. */
const xaiModels = (): ModelInfo[] => {
  const models = getModelsForProvider("xai");
  const defaultId = (models.find((m) => m.recommended) ?? models[0])?.id;
  return defaultId ? withDefault(models, defaultId) : models;
};

export const getLLMKeyModels = (providerId: LLMProviderId): ModelInfo[] => {
  switch (providerId) {
    case "anthropic":
    case "openai":
    case "openrouter":
      return getModelsForProvider(providerId);
    case "gemini":
      return withDefault(getModelsForProvider("google"), "gemini-3.8-flash");
    case "mistral":
      return withDefault(
        getModelsForProvider("mistral"),
        MISTRAL_LARGE_LATEST.id,
        MISTRAL_LARGE_LATEST,
      );
    case "xai":
      return xaiModels();
    case "cohere":
      return COHERE_MODELS;
    case "groq":
      return GROQ_MODELS;
    case "deepseek":
      return DEEPSEEK_MODELS;
    case "together":
      return TOGETHER_MODELS;
    case "fireworks":
      return FIREWORKS_MODELS;
    case "custom":
      return [];
  }
};

/** The model the form selects first for a provider, if it has one. */
export const getLLMKeyRecommendedModel = (providerId: LLMProviderId): ModelInfo | undefined =>
  getLLMKeyModels(providerId).find((m) => m.recommended);
