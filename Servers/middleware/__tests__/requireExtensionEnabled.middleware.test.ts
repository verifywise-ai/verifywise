import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import type { Request, Response } from "express";

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    401: (message: string) => ({ message }),
    403: (message: string) => ({ message }),
    404: (message: string) => ({ message }),
    500: (message: string) => ({ message }),
  },
}));
jest.mock("../../utils/validations/validation.utils", () => ({
  sanitizeForLog: (value: string) => value,
}));

const mockLogError = jest.fn();
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  logStructured: jest.fn(),
  logStructuredError: (...args: unknown[]) => mockLogError(...args),
}));

const mockFindByKey = jest.fn();
const mockFindByExtensionId = jest.fn();

jest.mock("../../domain.layer/models/extension/extension.model", () => ({
  ExtensionModel: {
    findByKey: (...args: unknown[]) => mockFindByKey(...args),
  },
}));
jest.mock("../../domain.layer/models/extension/extensionEnablement.model", () => ({
  ExtensionEnablementModel: {
    findByExtensionId: (...args: unknown[]) => mockFindByExtensionId(...args),
  },
}));

// Import the middleware AFTER mocks are wired.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  requireExtensionEnabled,
  isExtensionEnabledForOrganization,
} = require("../requireExtensionEnabled.middleware");

function makeReq(organizationId?: number): Partial<Request> {
  return {
    t: (key: string) => key,
    ...(organizationId !== undefined ? { organizationId } : {}),
  } as any;
}
function makeRes(): Partial<Response> {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res) as any;
  res.json = jest.fn().mockReturnValue(res) as any;
  return res;
}

describe("requireExtensionEnabled middleware", () => {
  beforeEach(() => {
    mockFindByKey.mockReset();
    mockFindByExtensionId.mockReset();
  });

  it("rejects with 401 when organizationId is missing", async () => {
    const mw = requireExtensionEnabled("slack");
    const req = makeReq() as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects with 404 when the extension key does not exist in the catalog", async () => {
    mockFindByKey.mockResolvedValueOnce(null as never);
    const mw = requireExtensionEnabled("nonexistent");
    const req = makeReq(1) as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects with 403 when the extension is not enabled for the caller's org", async () => {
    mockFindByKey.mockResolvedValueOnce({ id: 42 } as never);
    mockFindByExtensionId.mockResolvedValueOnce(null as never);
    const mw = requireExtensionEnabled("slack");
    const req = makeReq(7) as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(mockFindByExtensionId).toHaveBeenCalledWith(42, 7);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects with 403 when the enablement row exists but enabled=false", async () => {
    mockFindByKey.mockResolvedValueOnce({ id: 42 } as never);
    mockFindByExtensionId.mockResolvedValueOnce({ enabled: false } as never);
    const mw = requireExtensionEnabled("slack");
    const req = makeReq(7) as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes through to next() when the extension is enabled for the org", async () => {
    mockFindByKey.mockResolvedValueOnce({ id: 42 } as never);
    mockFindByExtensionId.mockResolvedValueOnce({ enabled: true } as never);
    const mw = requireExtensionEnabled("slack");
    const req = makeReq(7) as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("caches the extension id lookup across calls (single DB roundtrip per key)", async () => {
    mockFindByKey.mockResolvedValueOnce({ id: 42 } as never);
    mockFindByExtensionId.mockResolvedValue({ enabled: true } as never);
    const mw = requireExtensionEnabled("mlflow-cache-test");
    const req = makeReq(7) as Request;
    const next = jest.fn();

    await mw(req, makeRes() as Response, next);
    await mw(req, makeRes() as Response, next);
    await mw(req, makeRes() as Response, next);

    // ExtensionModel.findByKey should only fire on the first call thanks
    // to the in-process cache in the middleware.
    expect(mockFindByKey).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(3);
  });

  it("returns a generic 500 and logs the cause when the DB layer throws", async () => {
    const cause = new Error('relation "extension_enablements" does not exist');
    mockFindByKey.mockRejectedValueOnce(cause as never);
    const mw = requireExtensionEnabled("slack-crash");
    const req = makeReq(7) as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: "Internal server error" });
    expect(JSON.stringify((res.json as jest.Mock).mock.calls)).not.toContain(
      "extension_enablements",
    );
    expect(mockLogError).toHaveBeenCalledWith(
      expect.stringContaining("slack-crash"),
      cause,
      "checkEnabled",
      "requireExtensionEnabled.middleware.ts",
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("takes the key from a route parameter when asked to", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireExtensionEnabledFromParam } = require("../requireExtensionEnabled.middleware");
    mockFindByKey.mockResolvedValue({ id: 31 });
    mockFindByExtensionId.mockResolvedValue({ enabled: true });
    const mw = requireExtensionEnabledFromParam("key");
    const req = { ...makeReq(7), params: { key: "param-ext" } } as unknown as Request;
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(req, res, next);

    expect(mockFindByKey).toHaveBeenCalledWith("param-ext");
    expect(mockFindByExtensionId).toHaveBeenCalledWith(31, 7);
    expect(next).toHaveBeenCalled();
  });
});

describe("isExtensionEnabledForOrganization", () => {
  beforeEach(() => {
    mockFindByKey.mockReset();
    mockFindByExtensionId.mockReset();
  });

  it("is true when the organization enabled the extension", async () => {
    mockFindByKey.mockResolvedValue({ id: 41 } as never);
    mockFindByExtensionId.mockResolvedValue({ enabled: true } as never);

    await expect(isExtensionEnabledForOrganization("lookup-on", 7)).resolves.toBe(true);
    expect(mockFindByExtensionId).toHaveBeenCalledWith(41, 7);
  });

  it("is false when the organization disabled the extension", async () => {
    mockFindByKey.mockResolvedValue({ id: 42 } as never);
    mockFindByExtensionId.mockResolvedValue({ enabled: false } as never);
    await expect(isExtensionEnabledForOrganization("lookup-off", 7)).resolves.toBe(false);
  });

  it("is false when the organization never enabled the extension", async () => {
    mockFindByKey.mockResolvedValue({ id: 43 } as never);
    mockFindByExtensionId.mockResolvedValue(null as never);
    await expect(isExtensionEnabledForOrganization("lookup-never", 7)).resolves.toBe(false);
  });

  it("is false for an extension missing from the catalog", async () => {
    mockFindByKey.mockResolvedValue(null as never);
    await expect(isExtensionEnabledForOrganization("lookup-missing", 7)).resolves.toBe(false);
    expect(mockFindByExtensionId).not.toHaveBeenCalled();
  });
});

describe("an extension that is not available on the deployment", () => {
  const saved = { ...process.env };

  beforeEach(() => {
    mockFindByKey.mockReset();
    mockFindByExtensionId.mockReset();
    for (const name of Object.keys(process.env)) {
      if (name.startsWith("COPILOT_USAGE_")) delete process.env[name];
    }
    mockFindByKey.mockResolvedValue({ id: 90 } as never);
    mockFindByExtensionId.mockResolvedValue({ enabled: true } as never);
  });

  afterAll(() => {
    process.env = saved;
  });

  it("is not enabled for the organization even with an enabled row", async () => {
    await expect(isExtensionEnabledForOrganization("copilot-usage", 7)).resolves.toBe(false);
  });

  it("makes the gate answer 404 even with an enabled row", async () => {
    const mw = requireExtensionEnabled("copilot-usage");
    const res = makeRes() as Response;
    const next = jest.fn();

    await mw(makeReq(7) as Request, res, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it("opens again, without a restart, once the credentials are set", async () => {
    Object.assign(process.env, {
      COPILOT_USAGE_CLIENT_ID: "id",
      COPILOT_USAGE_CERTIFICATE: "cert",
      COPILOT_USAGE_PRIVATE_KEY: "key",
      COPILOT_USAGE_HASH_KEY: "hash",
    });
    const next = jest.fn();
    await requireExtensionEnabled("copilot-usage")(
      makeReq(7) as Request,
      makeRes() as Response,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);

    process.env.COPILOT_USAGE_HASH_KEY = "";
    const res = makeRes() as Response;
    await requireExtensionEnabled("copilot-usage")(makeReq(7) as Request, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it("ignores a leftover COPILOT_USAGE_ORG_IDS value", async () => {
    Object.assign(process.env, {
      COPILOT_USAGE_CLIENT_ID: "id",
      COPILOT_USAGE_CERTIFICATE: "cert",
      COPILOT_USAGE_PRIVATE_KEY: "key",
      COPILOT_USAGE_HASH_KEY: "hash",
      COPILOT_USAGE_ORG_IDS: "3",
    });
    const next = jest.fn();
    await requireExtensionEnabled("copilot-usage")(
      makeReq(7) as Request,
      makeRes() as Response,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    await expect(isExtensionEnabledForOrganization("copilot-usage", 7)).resolves.toBe(true);
  });
});
