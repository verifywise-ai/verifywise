jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));
jest.mock("../../../utils/aiDetectionRiskScoring.utils");
jest.mock("../../../utils/llmKey.utils");

import { getLLMKeysWithKeyQuery } from "../../../utils/llmKey.utils";
import { resolveLLMModel } from "../riskScoring";
import { getProviderSpec } from "../../../advisor/llmProviders";

const mockKeys = getLLMKeysWithKeyQuery as jest.MockedFunction<typeof getLLMKeysWithKeyQuery>;

/** The model objects carry `provider`, `modelId` and their config at runtime. */
type ModelInfo = {
  provider: string;
  modelId: string;
  config: { url: (o: any) => string; headers: () => Record<string, string | undefined> };
};

const resolve = async (row: Record<string, unknown>) => {
  mockKeys.mockResolvedValue([{ id: 7, key: "k", ...row }] as any);
  const resolved = await resolveLLMModel(7, 1);
  return resolved!.model as unknown as ModelInfo;
};

describe("aiDetection resolveLLMModel", () => {
  it("returns null when the key is missing", async () => {
    mockKeys.mockResolvedValue([]);
    expect(await resolveLLMModel(7, 1)).toBeNull();
  });

  it("keeps OpenAI keys on the Responses API with the legacy default model", async () => {
    const model = await resolve({ name: "OpenAI", url: "https://api.openai.com/v1/", model: null });
    expect(model.provider).toBe("openai.responses");
    expect(model.modelId).toBe("gpt-4");
  });

  it("builds an OpenRouter key through the registry with its custom headers", async () => {
    const model = await resolve({
      name: "OpenRouter",
      url: "https://openrouter.ai/api/v1/",
      model: "a/b",
      custom_headers: { "HTTP-Referer": "https://app.example" },
    });
    expect(model.provider).toBe("openai.chat");
    expect(model.modelId).toBe("a/b");
    expect(model.config.url({ path: "/chat/completions" })).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect(model.config.headers()["http-referer"]).toBe("https://app.example");
  });

  it("keeps an OpenRouter key without a URL on the OpenRouter endpoint", async () => {
    const model = await resolve({ name: "OpenRouter", url: null, model: "a/b" });
    expect(model.config.url({ path: "/chat/completions" })).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
  });

  it("builds a Custom key through the registry with its URL and custom headers", async () => {
    const model = await resolve({
      name: "Custom",
      url: "https://gw.example/v1",
      model: "llama-3",
      custom_headers: { "x-tenant": "acme" },
    });
    expect(model.provider).toBe("openai.chat");
    expect(model.modelId).toBe("llama-3");
    expect(model.config.url({ path: "/chat/completions" })).toBe(
      "https://gw.example/v1/chat/completions",
    );
    expect(model.config.headers()["x-tenant"]).toBe("acme");
  });

  it("gives an Anthropic key without a model the registry default", async () => {
    const model = await resolve({ name: "Anthropic", url: null, model: null });
    expect(model.provider.startsWith("anthropic")).toBe(true);
    expect(model.modelId).toBe(getProviderSpec("Anthropic")!.defaultModel);
    expect(model.modelId).not.toBe("claude-sonnet-4-5-20250514");
  });

  it("builds a Gemini key through the Google provider", async () => {
    const model = await resolve({
      name: "Gemini",
      url: "https://generativelanguage.googleapis.com/v1beta",
      model: "gemini-3.8-flash",
    });
    expect(model.provider).toContain("google");
    expect(model.modelId).toBe("gemini-3.8-flash");
  });

  it("uses the registry default model for a new provider without one", async () => {
    const model = await resolve({ name: "Groq", url: null, model: null });
    expect(model.provider).toContain("groq");
    expect(model.modelId).toBe("openai/gpt-oss-120b");
  });
});
