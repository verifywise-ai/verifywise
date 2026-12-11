// Same mock trio as directionFilter.spec.ts, plus the key query getOrgModel reads.
jest.mock("../../../utils/riskLink.utils");
jest.mock("../../../utils/llmKey.utils");
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn() },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));
jest.mock("ai", () => {
  const actual = jest.requireActual("ai") as typeof import("ai");
  return { ...actual, wrapLanguageModel: jest.fn(actual.wrapLanguageModel) };
});

import { wrapLanguageModel } from "ai";
import { getLLMKeysWithKeyQuery } from "../../../utils/llmKey.utils";
import { getOrgModel, jsonObjectFallback } from "../direction/direction.service";

const mockKeys = getLLMKeysWithKeyQuery as jest.MockedFunction<typeof getLLMKeysWithKeyQuery>;
const mockWrap = wrapLanguageModel as jest.MockedFunction<typeof wrapLanguageModel>;

const info = (model: unknown) => model as { provider: string; modelId: string };

const withKey = (row: Record<string, unknown>) =>
  mockKeys.mockResolvedValue([{ key: "k", model: "m-1", ...row }] as any);

describe("direction getOrgModel", () => {
  beforeEach(() => {
    mockWrap.mockClear();
  });

  it("returns null when the organization has no key", async () => {
    mockKeys.mockResolvedValue([]);
    expect(await getOrgModel(1)).toBeNull();
  });

  it("wraps OpenAI with a URL in the JSON-object fallback on Chat Completions", async () => {
    withKey({ name: "OpenAI", url: "https://api.openai.com/v1/" });
    const model = info(await getOrgModel(1));
    expect(model.provider).toBe("openai.chat");
    expect(mockWrap).toHaveBeenCalledTimes(1);
    expect(mockWrap.mock.calls[0][0].middleware).toBe(jsonObjectFallback);
  });

  it("leaves OpenAI without a URL on the Responses API, unwrapped", async () => {
    withKey({ name: "OpenAI", url: null });
    expect(info(await getOrgModel(1)).provider).toBe("openai.responses");
    expect(mockWrap).not.toHaveBeenCalled();
  });

  it("does not wrap Anthropic", async () => {
    withKey({ name: "Anthropic", url: "https://api.anthropic.com/v1" });
    expect(info(await getOrgModel(1)).provider.startsWith("anthropic")).toBe(true);
    expect(mockWrap).not.toHaveBeenCalled();
  });

  it("does not wrap Gemini", async () => {
    withKey({ name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta" });
    expect(info(await getOrgModel(1)).provider).toContain("google");
    expect(mockWrap).not.toHaveBeenCalled();
  });

  it("wraps Groq", async () => {
    withKey({ name: "Groq", url: "https://api.groq.com/openai/v1" });
    expect(info(await getOrgModel(1)).provider).toContain("groq");
    expect(mockWrap).toHaveBeenCalledTimes(1);
  });

  it("wraps an unknown name only when a URL is set", async () => {
    withKey({ name: "FutureCo", url: "https://x.example/v1" });
    await getOrgModel(1);
    expect(mockWrap).toHaveBeenCalledTimes(1);
  });

  it("passes the key's custom headers through", async () => {
    withKey({
      name: "Groq",
      url: "https://api.groq.com/openai/v1",
      custom_headers: { "X-Org": "acme" },
    });
    await getOrgModel(1);
    // The wrapped model forwards to the provider model, whose config holds the headers.
    const inner = mockWrap.mock.calls[0][0].model as any;
    expect(inner.config.headers()).toEqual(expect.objectContaining({ "x-org": "acme" }));
  });
});
