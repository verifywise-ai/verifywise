import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/safeOutboundUrl", () => ({ safeFetch: jest.fn() }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn() },
}));

import { verifyLLMKey } from "../llmKeyVerification";
import { safeFetch } from "../../utils/safeOutboundUrl";
import { getProviderSpec, LLMProvider } from "../../advisor/llmProviders";

const mockFetch = safeFetch as unknown as jest.Mock<any>;

// A real Response, so the capped body reader runs as in production.
const reply = (status: number, body: unknown = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

const sentUrl = (call = 0): string => mockFetch.mock.calls[call][0] as string;
const sentHeaders = (call = 0): Headers =>
  (mockFetch.mock.calls[call][1] as RequestInit).headers as Headers;

/** The stored row for a new provider: url is the registry default (auto-filled on save). */
const keyFor = (name: LLMProvider, model: string, extra: Record<string, unknown> = {}) => ({
  name,
  key: "k",
  model,
  url: getProviderSpec(name)!.defaultUrl,
  ...extra,
});

describe("verifyLLMKey for the list-checked providers", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("Gemini", () => {
    it("lists the models with x-goog-api-key and matches a models/ id", async () => {
      mockFetch.mockResolvedValue(reply(200, { models: [{ name: "models/gemini-2.5-flash" }] }));
      await expect(verifyLLMKey(keyFor("Gemini", "gemini-2.5-flash"))).resolves.toEqual({
        ok: true,
      });
      expect(sentUrl()).toBe("https://generativelanguage.googleapis.com/v1beta/models");
      expect(sentHeaders().get("x-goog-api-key")).toBe("k");
      expect(sentHeaders().get("authorization")).toBeNull();
    });

    it("reports a 400 API_KEY_INVALID as invalid_key", async () => {
      mockFetch.mockResolvedValue(
        reply(
          400,
          '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}',
        ),
      );
      await expect(verifyLLMKey(keyFor("Gemini", "gemini-2.5-flash"))).resolves.toEqual({
        ok: false,
        code: "invalid_key",
      });
    });

    it("keeps any other 400 as unreachable", async () => {
      mockFetch.mockResolvedValue(reply(400, { error: { status: "FAILED_PRECONDITION" } }));
      await expect(verifyLLMKey(keyFor("Gemini", "gemini-2.5-flash"))).resolves.toEqual({
        ok: false,
        code: "unreachable",
      });
    });
  });

  describe("Mistral", () => {
    it("warns, without refusing, when the list lacks the model", async () => {
      mockFetch.mockResolvedValue(reply(200, { data: [{ id: "mistral-small-latest" }] }));
      await expect(verifyLLMKey(keyFor("Mistral", "mistral-large-latest"))).resolves.toEqual({
        ok: false,
        code: "unreachable",
        reason: "model_not_listed",
      });
    });
  });

  describe("Together", () => {
    it("reads a bare array list", async () => {
      mockFetch.mockResolvedValue(reply(200, [{ id: "meta-llama/Llama-3.3-70B-Instruct-Turbo" }]));
      await expect(
        verifyLLMKey(keyFor("Together", "meta-llama/Llama-3.3-70B-Instruct-Turbo")),
      ).resolves.toEqual({ ok: true });
    });
  });

  describe("Cohere", () => {
    it("lists the fixed v1 models URL with a bearer token", async () => {
      mockFetch.mockResolvedValue(reply(200, { models: [{ name: "command-a-03-2025" }] }));
      await expect(verifyLLMKey(keyFor("Cohere", "command-a-03-2025"))).resolves.toEqual({
        ok: true,
      });
      expect(sentUrl()).toBe("https://api.cohere.com/v1/models");
      expect(sentHeaders().get("authorization")).toBe("Bearer k");
    });
  });

  describe("Groq", () => {
    const groq = keyFor("Groq", "llama-3.3-70b-versatile");

    it("reports 401 as invalid_key", async () => {
      mockFetch.mockResolvedValue(reply(401, { error: { message: "Invalid API Key" } }));
      await expect(verifyLLMKey(groq)).resolves.toEqual({ ok: false, code: "invalid_key" });
    });

    it("reports 500 as unreachable", async () => {
      mockFetch.mockResolvedValue(reply(500));
      await expect(verifyLLMKey(groq)).resolves.toEqual({ ok: false, code: "unreachable" });
    });

    it("reports a network error as unreachable", async () => {
      mockFetch.mockRejectedValue(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
      await expect(verifyLLMKey(groq)).resolves.toEqual({ ok: false, code: "unreachable" });
    });
  });

  it("sends the key's custom headers, which override the auth header", async () => {
    mockFetch.mockResolvedValue(reply(200, { data: [{ id: "grok-4.7" }] }));
    await verifyLLMKey(
      keyFor("xAI", "grok-4.7", {
        custom_headers: { authorization: "Bearer other", "x-team": "t1" },
      }),
    );
    expect(sentHeaders().get("authorization")).toBe("Bearer other");
    expect(sentHeaders().get("x-team")).toBe("t1");
  });

  it.each([
    ["Gemini", "https://generativelanguage.googleapis.com/v1beta/models"],
    ["Mistral", "https://api.mistral.ai/v1/models"],
    ["xAI", "https://api.x.ai/v1/models"],
    ["Cohere", "https://api.cohere.com/v1/models"],
    ["Groq", "https://api.groq.com/openai/v1/models"],
    ["DeepSeek", "https://api.deepseek.com/models"],
    ["Together", "https://api.together.xyz/v1/models"],
    ["Fireworks", "https://api.fireworks.ai/inference/v1/models"],
  ] as [LLMProvider, string][])("%s lists %s", async (name, listUrl) => {
    mockFetch.mockResolvedValue(reply(200, { data: [{ id: "m" }] }));
    await verifyLLMKey(keyFor(name, "m"));
    expect(sentUrl()).toBe(listUrl);
  });

  it("uses the registry default URL when the key has none stored", async () => {
    mockFetch.mockResolvedValue(reply(200, { data: [{ id: "m" }] }));
    await verifyLLMKey({ name: "Fireworks", key: "k", model: "m", url: null });
    expect(sentUrl()).toBe("https://api.fireworks.ai/inference/v1/models");
  });

  it("accepts a valid key whose list cannot be read", async () => {
    mockFetch.mockResolvedValue(reply(200, "not json"));
    await expect(verifyLLMKey(keyFor("DeepSeek", "deepseek-chat"))).resolves.toEqual({ ok: true });
  });
});
