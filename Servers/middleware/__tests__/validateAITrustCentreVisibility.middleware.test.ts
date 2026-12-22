import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request, Response } from "express";
import { validateVisibility } from "../validateAITrustCentreVisibility.middleware";

jest.mock("../../utils/aiTrustCentre.utils", () => ({
  getIsVisibleQuery: jest.fn(),
}));
jest.mock("../../tools/getTenantHash", () => ({
  getOrganizationIdFromTenantHash: jest.fn(),
}));
jest.mock("../../utils/jwt.utils", () => ({
  getTokenPayload: jest.fn(),
}));
jest.mock("../../utils/user.utils", () => ({
  getUserByIdQuery: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import { getIsVisibleQuery } from "../../utils/aiTrustCentre.utils";
import { getOrganizationIdFromTenantHash } from "../../tools/getTenantHash";
import { getTokenPayload } from "../../utils/jwt.utils";
import { getUserByIdQuery } from "../../utils/user.utils";

const mockGetTokenPayload = getTokenPayload as jest.MockedFunction<any>;
const mockGetUserByIdQuery = getUserByIdQuery as jest.MockedFunction<any>;

const mockGetIsVisibleQuery = getIsVisibleQuery as jest.MockedFunction<typeof getIsVisibleQuery>;
const mockGetOrganizationIdFromTenantHash = getOrganizationIdFromTenantHash as jest.MockedFunction<
  typeof getOrganizationIdFromTenantHash
>;

function createMockReq(hash?: string | string[], token?: string): Partial<Request> {
  return {
    params: { hash },
    headers: token ? { authorization: `Bearer ${token}` } : {},
    t: (key: string) => key,
  } as Partial<Request>;
}

const session = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  organizationId: 1,
  roleName: "Admin",
  expire: Date.now() + 60_000,
  ...overrides,
});

function createMockRes(): Partial<Response> {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("validateAITrustCentreVisibility middleware", () => {
  let next: jest.Mock;

  beforeEach(() => {
    next = jest.fn();
    jest.clearAllMocks();
  });

  it("should return 400 when hash is missing", async () => {
    const req = createMockReq(undefined) as Request;
    const res = createMockRes();

    await validateVisibility(req, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid hash" });
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 400 when hash is empty string", async () => {
    const req = createMockReq("") as Request;
    const res = createMockRes();

    await validateVisibility(req, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 400 when hash length is not 10", async () => {
    const req = createMockReq("short") as Request;
    const res = createMockRes();

    await validateVisibility(req, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 404 when organization is not found for hash", async () => {
    mockGetOrganizationIdFromTenantHash.mockResolvedValue(null);
    const req = createMockReq("abc123def4") as Request;
    const res = createMockRes();

    await validateVisibility(req, res as Response, next);

    expect(mockGetOrganizationIdFromTenantHash).toHaveBeenCalledWith("abc123def4");
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      message: "Not Found",
      data: "Organization not found",
    });
    expect(next).not.toHaveBeenCalled();
  });

  describe("when the trust centre is hidden", () => {
    beforeEach(() => {
      mockGetOrganizationIdFromTenantHash.mockResolvedValue(1);
      mockGetIsVisibleQuery.mockResolvedValue(false);
    });

    const expectNotFound = (res: Partial<Response>) => {
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "AI Trust Centre not found",
      });
      expect(next).not.toHaveBeenCalled();
    };

    it("returns 404 to an anonymous visitor", async () => {
      const res = createMockRes();

      await validateVisibility(createMockReq("abc123def4") as Request, res as Response, next);

      expectNotFound(res);
      expect(mockGetTokenPayload).not.toHaveBeenCalled();
    });

    it("lets a signed-in member of the organization preview it", async () => {
      mockGetTokenPayload.mockReturnValue(session());
      mockGetUserByIdQuery.mockResolvedValue({ id: 7 });
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
      expect(mockGetUserByIdQuery).toHaveBeenCalledWith(7, null, 1);
    });

    it("lets a member preview it with the browser session's cookie and no header", async () => {
      mockGetTokenPayload.mockReturnValue({ id: 5, organizationId: 1, expire: Date.now() + 60000 });
      mockGetUserByIdQuery.mockResolvedValue({ id: 5 });
      const req = { ...createMockReq("abcdefghij"), cookies: { access_token: "cookie-jwt" } };
      const res = createMockRes();
      const next = jest.fn();

      await validateVisibility(req as Request, res as Response, next);

      expect(mockGetTokenPayload).toHaveBeenCalledWith("cookie-jwt");
      expect(next).toHaveBeenCalled();
    });

    it("returns 404 to a signed-in user of another organization", async () => {
      mockGetTokenPayload.mockReturnValue(session({ organizationId: 2 }));
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expectNotFound(res);
      expect(mockGetUserByIdQuery).not.toHaveBeenCalled();
    });

    it("returns 404 when the token's user is no longer a member", async () => {
      mockGetTokenPayload.mockReturnValue(session());
      mockGetUserByIdQuery.mockResolvedValue(null);
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expectNotFound(res);
    });

    it("returns 406 for a member's expired session, so the client refreshes it", async () => {
      mockGetTokenPayload.mockReturnValue(session({ expire: Date.now() - 1 }));
      mockGetUserByIdQuery.mockResolvedValue({ id: 7 });
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expect(res.status).toHaveBeenCalledWith(406);
      expect(next).not.toHaveBeenCalled();
    });

    it("returns 404 for the expired session of a former member", async () => {
      mockGetTokenPayload.mockReturnValue(session({ expire: Date.now() - 1 }));
      mockGetUserByIdQuery.mockResolvedValue(null);
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expectNotFound(res);
    });

    it.each([
      ["an invalid signature", null],
      ["an expired session of another organization", session({ organizationId: 2, expire: 1 })],
      ["an expired API token", session({ type: "api_token", expire: 1 })],
      ["an API token", session({ type: "api_token" })],
      ["an organization-selection token", session({ type: "org_selection" })],
    ])("returns 404 for %s", async (_label, payload) => {
      mockGetTokenPayload.mockReturnValue(payload);
      mockGetUserByIdQuery.mockResolvedValue({ id: 7 });
      const res = createMockRes();

      await validateVisibility(
        createMockReq("abc123def4", "tok") as Request,
        res as Response,
        next,
      );

      expectNotFound(res);
      expect(mockGetUserByIdQuery).not.toHaveBeenCalled();
    });
  });

  it("returns 500, not 404, when the visibility cannot be read", async () => {
    mockGetOrganizationIdFromTenantHash.mockResolvedValue(1);
    mockGetIsVisibleQuery.mockRejectedValue(new Error("connection lost"));
    const res = createMockRes();

    await validateVisibility(createMockReq("abc123def4") as Request, res as Response, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });

  it("should call next() when organization is found and visibility is true", async () => {
    mockGetOrganizationIdFromTenantHash.mockResolvedValue(1);
    mockGetIsVisibleQuery.mockResolvedValue(true);
    const req = createMockReq("abc123def4") as Request;
    const res = createMockRes();

    await validateVisibility(req, res as Response, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
});
