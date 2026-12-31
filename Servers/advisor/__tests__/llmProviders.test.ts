import { describe, it, expect, jest } from "@jest/globals";

// llmKey.utils pulls in the sequelize instance; these tests never query.
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { createModelFromKey, resolveModelId } from "../llmModelFactory";
import { ANTHROPIC_DEFAULT_MODEL, LLM_PROVIDER_NAMES, getProviderSpec } from "../llmProviders";
import { getLLMProviderUrl, isValidLLMProvider } from "../../utils/llmKey.utils";

/** The model objects carry `provider` and `modelId` at runtime. */
const info = (model: unknown) => model as { provider: string; modelId: string };

const NEW_PROVIDERS: Array<[string, string]> = [
  ["Gemini", "google"],
  ["Mistral", "mistral"],
  ["xAI", "xai"],
  ["Cohere", "cohere"],
  ["Groq", "groq"],
  ["DeepSeek", "deepseek"],
  ["Together", "togetherai"],
  ["Fireworks", "fireworks"],
];

describe("llmProviders registry", () => {
  it.each(NEW_PROVIDERS)(
    "builds a %s model with the registry URL and id",
    (name, providerString) => {
      const url = getLLMProviderUrl(name as any);
      expect(url).not.toBe("");
      const model = info(createModelFromKey({ name, key: "k", url, model: "m-1" }));
      expect(model.modelId).toBe("m-1");
      expect(model.provider).toContain(providerString);
    },
  );

  it("keeps OpenAI on chat completions when a URL is set", () => {
    const row = { name: "OpenAI", key: "k", url: getLLMProviderUrl("OpenAI"), model: "gpt-4o" };
    expect(info(createModelFromKey(row)).provider).toBe("openai.chat");
    expect(info(createModelFromKey(row, { openAiApi: "responses" })).provider).toBe(
      "openai.responses",
    );
  });

  it("keeps OpenAI on the responses API when no URL is set", () => {
    const model = info(createModelFromKey({ name: "OpenAI", key: "k", url: null, model: "a" }));
    expect(model.provider).toBe("openai.responses");
  });

  it("keeps Anthropic", () => {
    const model = info(
      createModelFromKey({
        name: "Anthropic",
        key: "k",
        url: getLLMProviderUrl("Anthropic"),
        model: "claude-x",
      }),
    );
    expect(model.provider.startsWith("anthropic")).toBe(true);
    expect(model.modelId).toBe("claude-x");
  });

  it("falls back to OpenAI-compatible for an unknown stored name", () => {
    const model = info(
      createModelFromKey({ name: "FutureCo", key: "k", url: "https://x.example/v1", model: "a" }),
    );
    expect(model.provider).toBe("openai.chat");
    expect(getProviderSpec("FutureCo")).toBeNull();
    expect(getProviderSpec(null)).toBeNull();
  });

  it("resolveModelId uses the registry default", () => {
    expect(resolveModelId({ name: "Gemini", model: "" })).toBe("gemini-3.8-flash");
    expect(resolveModelId({ name: "Anthropic" })).toBe(ANTHROPIC_DEFAULT_MODEL);
    expect(resolveModelId({ name: "OpenAI" })).toBe("gpt-4o-mini");
    expect(resolveModelId({ name: "Gemini", model: "gemini-2.5-pro" })).toBe("gemini-2.5-pro");
  });

  it("gives an Anthropic key without a model the current default, not the retired model", () => {
    expect(ANTHROPIC_DEFAULT_MODEL).toBe("claude-sonnet-5-5");
    expect(resolveModelId({ name: "Anthropic", model: null })).toBe(ANTHROPIC_DEFAULT_MODEL);
    expect(resolveModelId({ name: "Anthropic", model: "" })).toBe(ANTHROPIC_DEFAULT_MODEL);
    expect(resolveModelId({ name: "My Claude key", model: null })).toBe(ANTHROPIC_DEFAULT_MODEL);
    expect(resolveModelId({ name: "Anthropic" })).not.toBe("claude-sonnet-4-20250514");
  });

  it("keeps an explicit Anthropic model over the default", () => {
    expect(resolveModelId({ name: "Anthropic", model: "claude-opus-5-5" })).toBe("claude-opus-5-5");
  });

  it.each([
    ["Gemini", "gemini-3.8-flash"],
    ["Cohere", "command-a-03-2025"],
    ["Groq", "openai/gpt-oss-120b"],
    ["DeepSeek", "deepseek-flash"],
    ["Together", "Qwen/Qwen3.6-Plus"],
    ["Fireworks", "accounts/fireworks/models/kimi-k3"],
  ])("defaults %s to %s", (name, model) => {
    expect(resolveModelId({ name })).toBe(model);
  });

  it("isValidLLMProvider accepts all 12 and rejects others", () => {
    expect(LLM_PROVIDER_NAMES).toHaveLength(12);
    for (const name of LLM_PROVIDER_NAMES) expect(isValidLLMProvider(name)).toBe(true);
    expect(isValidLLMProvider("gemini")).toBe(false);
    expect(isValidLLMProvider("FutureCo")).toBe(false);
    expect(isValidLLMProvider("")).toBe(false);
  });

  it("keeps the existing default URLs", () => {
    expect(getLLMProviderUrl("Anthropic")).toBe("https://api.anthropic.com/v1");
    expect(getLLMProviderUrl("OpenAI")).toBe("https://api.openai.com/v1/");
    expect(getLLMProviderUrl("OpenRouter")).toBe("https://openrouter.ai/api/v1/");
    expect(getLLMProviderUrl("Custom")).toBe("");
  });

  it("flags OpenAI embeddings and the JSON fallback per provider", () => {
    const embeds = LLM_PROVIDER_NAMES.filter((n) => getProviderSpec(n)!.openAiEmbeddings);
    expect(embeds).toEqual(["OpenAI", "OpenRouter", "Custom"]);

    const fallback = (hasUrl: boolean) =>
      LLM_PROVIDER_NAMES.filter((n) => getProviderSpec(n)!.jsonFallback(hasUrl));
    expect(fallback(true)).toEqual([
      "OpenAI",
      "OpenRouter",
      "Custom",
      "Groq",
      "DeepSeek",
      "Together",
      "Fireworks",
    ]);
    expect(fallback(false)).toEqual(["Groq", "DeepSeek", "Together", "Fireworks"]);
  });
});
