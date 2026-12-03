/**
 * The models endpoints of /api/v1/llm-keys: the body is checked the way
 * create checks it, a saved key is read only in the caller's organization,
 * and the listing's refusals come back with the key check's status and code.
 */
import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({ sequelize: { transaction: jest.fn() } }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({ logEvent: jest.fn() }));
jest.mock("../../utils/llmKey.utils", () => ({
  getLLMKeyWithKeyByIdQuery: jest.fn(),
  isValidLLMProvider: jest.fn((name: string) =>
    (
      jest.requireActual("../../advisor/llmProviders") as { LLM_PROVIDER_NAMES: readonly string[] }
    ).LLM_PROVIDER_NAMES.includes(name),
  ),
  getLLMProviderUrl: jest.fn((name: string) => `https://${name.toLowerCase()}.example.com`),
}));
jest.mock("../../utils/aiDetectionRiskScoring.utils", () => ({
  resetVulnerabilityConsentOnProviderChangeQuery: jest.fn(),
}));
jest.mock("../../services/llmKeyVerification", () => ({
  verifyLLMKey: jest.fn(),
  HAS_NON_KEY_CHARACTERS: /[^\x21-\x7E]/,
}));
jest.mock("../../services/llmModelListing", () => ({ listModelsForKey: jest.fn() }));

import { listLLMKeyModels, listStoredLLMKeyModels } from "../llmKey.ctrl";
import { getLLMKeyWithKeyByIdQuery } from "../../utils/llmKey.utils";
import { listModelsForKey } from "../../services/llmModelListing";
import logger from "../../utils/logger/fileLogger";

const mockList = listModelsForKey as unknown as jest.Mock<any>;
const mockStored = getLLMKeyWithKeyByIdQuery as unknown as jest.Mock<any>;

const t = (key: string, vars?: Record<string, string>) =>
  key.replace(/\{(\w+)\}/g, (_m, name) => vars?.[name] ?? `{${name}}`);

const res = (): any => {
  const r: any = {};
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};
const req = (body: Record<string, unknown>, params: Record<string, string> = {}): any => ({
  organizationId: 7,
  userId: 2,
  params,
  body,
  t,
});
const sent = (r: any) => r.json.mock.calls[0][0];

const listed = {
  ok: true,
  models: [
    { id: "gpt-4o", name: "gpt-4o" },
    { id: "gpt-4.1", name: "gpt-4.1" },
  ],
  defaultModel: "gpt-4o",
  complete: true,
};

describe("listLLMKeyModels (POST /api/v1/llm-keys/models)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lists the models with the registry URL, ignoring a URL sent for a built-in provider", async () => {
    mockList.mockResolvedValue(listed);
    const r = res();
    await listLLMKeyModels(
      req({ name: "OpenAI", key: "sk-1", url: "https://attacker.example/v1" }),
      r,
    );

    expect(mockList).toHaveBeenCalledWith({
      name: "OpenAI",
      key: "sk-1",
      url: "https://openai.example.com",
      custom_headers: null,
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(sent(r)).toEqual({
      message: "OK",
      data: { models: listed.models, defaultModel: "gpt-4o", complete: true },
    });
  });

  it("lists a Custom endpoint's models with its URL and headers", async () => {
    mockList.mockResolvedValue({ ...listed, defaultModel: null, complete: false });
    const r = res();
    await listLLMKeyModels(
      req({
        name: "Custom",
        key: "k-1",
        url: "https://llm.internal/v1",
        custom_headers: { "x-tenant": "a" },
      }),
      r,
    );

    expect(mockList).toHaveBeenCalledWith({
      name: "Custom",
      key: "k-1",
      url: "https://llm.internal/v1",
      custom_headers: { "x-tenant": "a" },
    });
    expect(sent(r).data).toEqual({ models: listed.models, defaultModel: null, complete: false });
  });

  it.each([
    [{ key: "sk-1" }, "Name and key are required"],
    [{ name: "OpenAI" }, "Name and key are required"],
    [{ name: "NotAProvider", key: "sk-1" }, "Invalid provider name. Must be one of: "],
    [{ name: "Custom", key: "k-1" }, "Endpoint URL is required for Custom provider"],
    [
      { name: "OpenAI", key: "sk-1", custom_headers: { a: 1 } },
      "custom_headers must be an object with string keys and string values",
    ],
  ])("refuses %j with a 400 and never calls the provider", async (body, message) => {
    const r = res();
    await listLLMKeyModels(req(body), r);

    expect(r.status).toHaveBeenCalledWith(400);
    expect(sent(r).message).toBe("Bad Request");
    expect(String(sent(r).data)).toContain(message);
    expect(mockList).not.toHaveBeenCalled();
  });

  it("answers a rejected key with a 400 and code invalid_key, without the key", async () => {
    mockList.mockResolvedValue({ ok: false, code: "invalid_key" });
    const r = res();
    await listLLMKeyModels(req({ name: "OpenAI", key: "sk-SECRET" }), r);

    expect(r.status).toHaveBeenCalledWith(400);
    expect(sent(r)).toEqual({
      message: "Bad Request",
      data: {
        message: "The provider rejected this key. Check that you copied all of it.",
        code: "invalid_key",
      },
    });
    expect(JSON.stringify(sent(r))).not.toContain("sk-SECRET");
  });

  it("names a key with characters no key can have, like the key check", async () => {
    mockList.mockResolvedValue({ ok: false, code: "invalid_key" });
    const r = res();
    await listLLMKeyModels(req({ name: "OpenAI", key: "sk-1 2" }), r);

    expect(r.status).toHaveBeenCalledWith(400);
    expect(sent(r).data).toEqual({
      message: "The key contains characters a key cannot have. Paste it again.",
      code: "invalid_key",
      reason: "bad_characters",
    });
  });

  it.each([
    ["OpenAI", "https://openai.example.com", "Could not get the model list from OpenAI."],
    ["Custom", "https://llm.internal/v1", "Could not get the model list from the endpoint."],
  ])(
    "answers an unreadable %s list with a 409 and code unreachable",
    async (name, url, message) => {
      mockList.mockResolvedValue({ ok: false, code: "unreachable" });
      const r = res();
      await listLLMKeyModels(req({ name, key: "k-1", url }), r);

      expect(r.status).toHaveBeenCalledWith(409);
      expect(sent(r)).toEqual({ message: "Conflict", data: { message, code: "unreachable" } });
    },
  );

  it("answers a listing that throws with a 500 and logs only the error's name", async () => {
    const error = new Error("header value sk-SECRET is invalid");
    mockList.mockRejectedValue(error);
    const r = res();
    await listLLMKeyModels(req({ name: "OpenAI", key: "sk-SECRET" }), r);

    expect(r.status).toHaveBeenCalledWith(500);
    const logged = JSON.stringify((logger.error as unknown as jest.Mock).mock.calls);
    expect(logged).not.toContain("sk-SECRET");
  });
});

describe("listStoredLLMKeyModels (GET /api/v1/llm-keys/:id/models)", () => {
  beforeEach(() => jest.clearAllMocks());

  const stored = {
    id: 3,
    name: "Anthropic",
    key: "sk-ant-STORED",
    url: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-5",
    custom_headers: { "anthropic-workspace-id": "wrkspc_1" },
  };

  it("lists the models with the stored key, URL and headers of the caller's organization", async () => {
    mockStored.mockResolvedValue(stored);
    mockList.mockResolvedValue({ ...listed, defaultModel: "claude-sonnet-4-5" });
    const r = res();
    await listStoredLLMKeyModels(req({}, { id: "3" }), r);

    expect(mockStored).toHaveBeenCalledWith(3, 7);
    expect(mockList).toHaveBeenCalledWith({
      name: "Anthropic",
      key: "sk-ant-STORED",
      url: "https://api.anthropic.com/v1",
      custom_headers: { "anthropic-workspace-id": "wrkspc_1" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(sent(r).data).toEqual({
      models: listed.models,
      defaultModel: "claude-sonnet-4-5",
      complete: true,
    });
    expect(JSON.stringify(sent(r))).not.toContain("sk-ant-STORED");
  });

  it("answers an id that is not in the caller's organization with a 404", async () => {
    mockStored.mockResolvedValue(null);
    const r = res();
    await listStoredLLMKeyModels(req({}, { id: "99" }), r);

    expect(mockStored).toHaveBeenCalledWith(99, 7);
    expect(r.status).toHaveBeenCalledWith(404);
    expect(sent(r)).toEqual({ message: "Not Found", data: { message: "LLM key not found" } });
    expect(mockList).not.toHaveBeenCalled();
  });

  it.each(["0", "-1", "abc", "1.5", "1e3", " 2"])(
    "answers id %j with a 404 without a query",
    async (id) => {
      const r = res();
      await listStoredLLMKeyModels(req({}, { id }), r);

      expect(r.status).toHaveBeenCalledWith(404);
      expect(mockStored).not.toHaveBeenCalled();
      expect(mockList).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["invalid_key", 400],
    ["unreachable", 409],
  ])("answers a stored key's %s with a %i and the code", async (code, status) => {
    mockStored.mockResolvedValue(stored);
    mockList.mockResolvedValue({ ok: false, code });
    const r = res();
    await listStoredLLMKeyModels(req({}, { id: "3" }), r);

    expect(r.status).toHaveBeenCalledWith(status);
    expect(sent(r).data.code).toBe(code);
  });
});
