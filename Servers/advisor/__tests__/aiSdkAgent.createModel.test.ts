import { describe, it, expect, jest } from "@jest/globals";

// aiSdkAgent reaches the database through its memory service; these tests never query.
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { createModel } from "../aiSdkAgent";
import { embeddingKeyFor, type LLMProvider } from "../llmProviders";

/** The model objects carry `provider` and `modelId` at runtime. */
const info = (model: unknown) => model as { provider: string; modelId: string };

const params = (provider: LLMProvider) => ({
  provider,
  apiKey: "k",
  baseURL: "https://api.example.com/v1",
  model: "m-1",
  headers: { "X-Test": "1" },
});

describe("aiSdkAgent.createModel", () => {
  it("keeps native OpenAI on the Responses API even with a URL", () => {
    const model = info(createModel(params("OpenAI")));
    expect(model.provider).toBe("openai.responses");
    expect(model.modelId).toBe("m-1");
  });

  it.each(["OpenRouter", "Custom"] as const)("sends %s through Chat Completions", (provider) => {
    expect(info(createModel(params(provider))).provider).toBe("openai.chat");
  });

  it("builds an Anthropic model", () => {
    const model = info(createModel(params("Anthropic")));
    expect(model.provider.startsWith("anthropic")).toBe(true);
    expect(model.modelId).toBe("m-1");
  });

  it("builds a Gemini model through the Google provider", () => {
    const model = info(createModel(params("Gemini")));
    expect(model.provider).toContain("google");
    expect(model.modelId).toBe("m-1");
  });
});

describe("llmProviders.embeddingKeyFor", () => {
  it.each(["OpenAI", "OpenRouter", "Custom"] as const)(
    "passes the key for embeddings on %s",
    (provider) => {
      expect(embeddingKeyFor(params(provider))).toEqual({
        apiKey: "k",
        baseURL: "https://api.example.com/v1",
        headers: { "X-Test": "1" },
      });
    },
  );

  it.each(["Anthropic", "Gemini"] as const)("keeps %s on keyword routing", (provider) => {
    expect(embeddingKeyFor(params(provider))).toBeUndefined();
  });
});
