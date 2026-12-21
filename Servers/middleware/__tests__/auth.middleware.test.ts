import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";

// The token hashing module requires a server-side HMAC secret at load time.
process.env.API_TOKEN_HASH_SECRET = "test-api-token-hash-secret";

// Mock dependencies before importing the module under test
jest.mock("../../utils/jwt.utils", () => ({
  getTokenPayload: jest.fn(),
}));
jest.mock("../../utils/user.utils", () => ({
  getUserByIdQuery: jest.fn(),
}));
jest.mock("../../tools/getTenantHash", () => ({
  getTenantHash: jest.fn(),
}));
jest.mock("../../utils/security.utils", () => ({
  isValidTenantHash: jest.fn(),
}));
jest.mock("../../utils/tokens.utils", () => ({
  // Keep the real, deterministic hash so the middleware computes a genuine
  // sha256 of the incoming token; only the DB-touching functions are mocked.
  hashApiToken: jest.requireActual("../../utils/tokens.utils").hashApiToken,
  getActiveApiTokenByHashQuery: jest.fn(),
  touchApiTokenLastUsedQuery: jest.fn(),
}));
jest.mock("../../utils/context/context", () => ({
  readClientDateHeader: jest.requireActual("../../utils/context/context").readClientDateHeader,
  asyncLocalStorage: {
    run: jest.fn((_ctx: any, cb: () => void) => cb()),
  },
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleNameById: jest.fn(),
  hasRoleId: jest.fn(),
  invalidateRoleMapCache: jest.fn(),
}));
jest.mock("../../utils/superAdmin.utils", () => ({
  isUserSuperAdmin: jest.fn().mockResolvedValue(false),
}));
jest.mock("../../mcp/oauth", () => ({
  activeGrantForAccessToken: jest.fn(),
}));
jest.mock("../../utils/mcpOAuth.utils", () => ({
  touchGrantLastUsedQuery: jest.fn(),
}));

import authenticateJWT, { authenticateJWTForMcp } from "../auth.middleware";
import { activeGrantForAccessToken } from "../../mcp/oauth";
import { touchGrantLastUsedQuery } from "../../utils/mcpOAuth.utils";
import { getTokenPayload } from "../../utils/jwt.utils";
import { getUserByIdQuery } from "../../utils/user.utils";
import { isUserSuperAdmin } from "../../utils/superAdmin.utils";
import { getTenantHash } from "../../tools/getTenantHash";
import { isValidTenantHash } from "../../utils/security.utils";
import { getRoleNameById } from "../../utils/roleMap";
import { getActiveApiTokenByHashQuery, touchApiTokenLastUsedQuery } from "../../utils/tokens.utils";
import { asyncLocalStorage } from "../../utils/context/context";

// Cast mocks for type safety
const mockGetTokenPayload = getTokenPayload as jest.MockedFunction<typeof getTokenPayload>;
const mockIsUserSuperAdmin = isUserSuperAdmin as jest.MockedFunction<typeof isUserSuperAdmin>;
const mockGetUserById = getUserByIdQuery as jest.MockedFunction<typeof getUserByIdQuery>;
const mockGetTenantHash = getTenantHash as jest.MockedFunction<typeof getTenantHash>;
const mockIsValidTenantHash = isValidTenantHash as jest.MockedFunction<typeof isValidTenantHash>;
const mockGetRoleNameById = getRoleNameById as jest.MockedFunction<typeof getRoleNameById>;
const mockGetActiveApiToken = getActiveApiTokenByHashQuery as jest.MockedFunction<
  typeof getActiveApiTokenByHashQuery
>;
const mockTouchApiToken = touchApiTokenLastUsedQuery as jest.MockedFunction<
  typeof touchApiTokenLastUsedQuery
>;

function createReq(authHeader?: string): Partial<Request> {
  return {
    headers: authHeader ? { authorization: authHeader } : {},
    // The real i18nMiddleware runs before auth; simulate with an identity
    // translator so assertions still match the English source string.
    t: (key: string) => key,
  } as Partial<Request>;
}

function createRes(): Partial<Response> & { _status?: number; _json?: any } {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

const validPayload = {
  id: 1,
  email: "user@test.com",
  roleName: "Admin",
  organizationId: 10,
  expire: Date.now() + 3600000,
};

function setupValidMocks() {
  mockGetTokenPayload.mockReturnValue(validPayload as any);
  mockGetUserById.mockResolvedValue({ id: 1, role_id: 1 } as any);
  mockGetRoleNameById.mockResolvedValue("Admin");
  mockIsValidTenantHash.mockReturnValue(true);
  mockGetTenantHash.mockReturnValue("a1b2c3d4e5");
}

describe("authenticateJWT middleware", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let next: any;

  beforeEach(() => {
    next = jest.fn();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("role resolution", () => {
    it("looks up the user's expected role name via getRoleNameById (DB-backed cache)", async () => {
      setupValidMocks();
      const req = createReq("Bearer valid-token") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetRoleNameById).toHaveBeenCalledWith(1);
      expect(next).toHaveBeenCalled();
    });
  });

  describe("token presence", () => {
    it("should return 400 when no Authorization header", async () => {
      const req = createReq();
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 400 when Authorization header has no Bearer token", async () => {
      const req = createReq("Bearer ");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      // "Bearer ".split(" ")[1] is "" which is falsy
      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("httpOnly access_token cookie", () => {
    it("should authenticate using the access_token cookie when no Bearer header is present", async () => {
      setupValidMocks();
      const req = createReq() as any;
      req.cookies = { access_token: "cookie-jwt" };
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetTokenPayload).toHaveBeenCalledWith("cookie-jwt");
      expect(next).toHaveBeenCalled();
      expect(req.userId).toBe(1);
      expect(req.organizationId).toBe(10);
    });

    it("should prefer the Authorization Bearer header over the access_token cookie", async () => {
      setupValidMocks();
      const req = createReq("Bearer header-jwt") as any;
      req.cookies = { access_token: "cookie-jwt" };
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetTokenPayload).toHaveBeenCalledWith("header-jwt");
      expect(next).toHaveBeenCalled();
    });

    it("should reject typed API tokens presented via the access_token cookie", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        type: "api_token",
      } as any);
      const req = createReq() as any;
      req.cookies = { access_token: "api-token-jwt" };
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetActiveApiToken).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("JWT verification", () => {
    it("should return 401 when JWT is invalid", async () => {
      mockGetTokenPayload.mockReturnValue(null);
      const req = createReq("Bearer invalid-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("token expiration", () => {
    it("should return 406 when token is expired", async () => {
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        expire: Date.now() - 1000, // expired
      } as any);
      const req = createReq("Bearer expired-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(406);
    });
  });

  describe("payload validation", () => {
    it("should return 400 when id is missing", async () => {
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        id: undefined,
      } as any);
      const req = createReq("Bearer bad-payload");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid token" });
    });

    it("should return 400 when id is not a positive number", async () => {
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        id: -1,
      } as any);
      const req = createReq("Bearer bad-id");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 400 when roleName is missing", async () => {
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        roleName: undefined,
      } as any);
      const req = createReq("Bearer no-role");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("organization membership", () => {
    it("loads the user as a member of the token's organization", async () => {
      setupValidMocks();
      const req = createReq("Bearer valid-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetUserById).toHaveBeenCalledWith(1, null, 10);
      expect(next).toHaveBeenCalled();
    });

    it("should return 403 when user does not belong to organization", async () => {
      mockGetTokenPayload.mockReturnValue(validPayload as any);
      // Not a member of org 10, but the account exists.
      mockGetUserById.mockImplementation((async (_id: number, _tx: unknown, orgId?: number) =>
        orgId === undefined ? { id: 1 } : undefined) as any);
      const req = createReq("Bearer valid-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        message: "Forbidden",
        data: "User does not belong to this organization",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 when the account no longer exists", async () => {
      mockGetTokenPayload.mockReturnValue(validPayload as any);
      mockGetUserById.mockResolvedValue(undefined as any);
      const req = createReq("Bearer valid-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("token types", () => {
    it("rejects the organization-selection token as an access token", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue({
        ...validPayload,
        type: "organization_selection",
      } as any);
      const req = createReq("Bearer selection-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetUserById).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("pure super admin (token without an organization)", () => {
    const pureSuperAdminPayload = { ...validPayload, roleName: "SuperAdmin", organizationId: null };

    it("authenticates a user with a super_admins row, without an organization", async () => {
      mockGetTokenPayload.mockReturnValue(pureSuperAdminPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1 } as any);
      mockIsUserSuperAdmin.mockResolvedValueOnce(true);
      const req = createReq("Bearer super-admin") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetUserById).toHaveBeenCalledWith(1);
      expect(req.isSuperAdmin).toBe(true);
      expect(req.organizationId).toBeUndefined();
      expect(next).toHaveBeenCalled();
    });

    it("refuses a token without an organization for a user with no super_admins row", async () => {
      mockGetTokenPayload.mockReturnValue(pureSuperAdminPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1 } as any);
      mockIsUserSuperAdmin.mockResolvedValueOnce(false);
      const req = createReq("Bearer no-org") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("role consistency", () => {
    it("should return 403 when role has changed since token was issued", async () => {
      mockGetTokenPayload.mockReturnValue(validPayload as any);
      // Token says Admin, but DB now resolves role_id 3 to "Editor"
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 3 } as any);
      mockGetRoleNameById.mockResolvedValue("Editor");
      const req = createReq("Bearer role-changed");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        message: "Forbidden",
        data: "Not allowed to access",
      });
    });

    it("should return 403 when the role id has been deleted (lookup returns undefined)", async () => {
      mockGetTokenPayload.mockReturnValue(validPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 99 } as any);
      mockGetRoleNameById.mockResolvedValue(undefined);
      const req = createReq("Bearer stale-role");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe("successful authentication", () => {
    it("should attach user context to req and call next()", async () => {
      setupValidMocks();
      const req = createReq("Bearer valid-token") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(req.userId).toBe(1);
      expect(req.role).toBe("Admin");
      expect(req.organizationId).toBe(10);
      // A session JWT is the console (super admin activity channel).
      expect(req.authMethod).toBe("session");
      expect(next).toHaveBeenCalled();
    });

    it("puts the client's local date header into the request context", async () => {
      setupValidMocks();
      const req = createReq("Bearer valid-token") as any;
      req.headers["x-client-date"] = "2026-11-24";

      await authenticateJWT(req as Request, createRes() as Response, next);

      expect(asyncLocalStorage.run).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 1, organizationId: 10, clientDate: "2026-11-24" }),
        expect.any(Function),
      );
    });
  });

  describe("API token validation", () => {
    const apiTokenPayload = {
      ...validPayload,
      type: "api_token",
    };

    it("should NOT perform a DB lookup for normal session JWTs", async () => {
      setupValidMocks(); // validPayload has no `type` claim
      const req = createReq("Bearer session-jwt");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetActiveApiToken).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalled();
    });

    it("should authenticate when the api_token hash is found and active", async () => {
      mockGetTokenPayload.mockReturnValue(apiTokenPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 1 } as any);
      mockGetTenantHash.mockReturnValue("a1b2c3d4e5");
      // Token row exists, not revoked
      mockGetActiveApiToken.mockResolvedValue({ id: 7, revoked: false } as any);
      mockTouchApiToken.mockResolvedValue(undefined as any);

      const req = createReq("Bearer api-token-value") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockGetActiveApiToken).toHaveBeenCalledTimes(1);
      // looked up by org + hash of the raw token, never the raw token itself
      const [orgArg, hashArg] = mockGetActiveApiToken.mock.calls[0];
      expect(orgArg).toBe(10);
      expect(hashArg).not.toBe("api-token-value");
      expect(typeof hashArg).toBe("string");
      expect((hashArg as string).length).toBe(64); // sha256 hex
      expect(req.authMethod).toBe("api_token");
      expect(next).toHaveBeenCalled();
    });

    it("should touch last_used_at on a successful api_token request", async () => {
      mockGetTokenPayload.mockReturnValue(apiTokenPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 1 } as any);
      mockGetTenantHash.mockReturnValue("a1b2c3d4e5");
      mockGetActiveApiToken.mockResolvedValue({ id: 7, revoked: false } as any);
      mockTouchApiToken.mockResolvedValue(undefined as any);

      const req = createReq("Bearer api-token-value");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(mockTouchApiToken).toHaveBeenCalledWith(7, 10);
      expect(next).toHaveBeenCalled();
    });

    it("should return 401 when the api_token hash is not found (revoked or deleted)", async () => {
      mockGetTokenPayload.mockReturnValue(apiTokenPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 1 } as any);
      // No active row for this hash
      mockGetActiveApiToken.mockResolvedValue(null as any);

      const req = createReq("Bearer revoked-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
      expect(mockTouchApiToken).not.toHaveBeenCalled();
    });

    it("should return 401 for an api_token even with a valid signature when the row is gone", async () => {
      // This is the core regression: a correctly-signed, unexpired JWT must
      // still be rejected once its api_tokens row no longer exists.
      mockGetTokenPayload.mockReturnValue(apiTokenPayload as any);
      mockGetUserById.mockResolvedValue({ id: 1, role_id: 1 } as any);
      mockGetActiveApiToken.mockResolvedValue(null as any);

      const req = createReq("Bearer signed-but-revoked") as any;
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("MCP access tokens", () => {
    const mcpPayload = { ...validPayload, type: "mcp_access", grantId: 11, aud: "x" };
    const mockActiveGrant = activeGrantForAccessToken as jest.MockedFunction<
      typeof activeGrantForAccessToken
    >;

    /** They come from the MCP sign-in and are meant for /api/mcp only. */
    it("are refused everywhere else", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue(mcpPayload as any);
      const res = createRes();

      await authenticateJWT(createReq("Bearer mcp") as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockActiveGrant).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    it("are accepted on /api/mcp while their grant is active", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue(mcpPayload as any);
      mockActiveGrant.mockResolvedValue({ id: 11 } as any);
      const req = createReq("Bearer mcp") as any;

      await authenticateJWTForMcp(req as Request, createRes() as Response, next);

      expect(mockActiveGrant).toHaveBeenCalledWith(mcpPayload);
      expect(touchGrantLastUsedQuery).toHaveBeenCalledWith(11);
      expect(req.userId).toBe(1);
      expect(req.organizationId).toBe(10);
      expect(next).toHaveBeenCalled();
    });

    it("are refused once their grant is revoked", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue(mcpPayload as any);
      mockActiveGrant.mockResolvedValue(null);
      const res = createRes();

      await authenticateJWTForMcp(createReq("Bearer mcp") as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    /** 401, not 406: an OAuth client refreshes on 401. */
    it("answer 401 when expired", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue({ ...mcpPayload, expire: Date.now() - 1000 } as any);
      const res = createRes();

      await authenticateJWTForMcp(createReq("Bearer mcp") as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockActiveGrant).not.toHaveBeenCalled();
    });

    it("still go through the role check", async () => {
      setupValidMocks();
      mockGetTokenPayload.mockReturnValue(mcpPayload as any);
      mockActiveGrant.mockResolvedValue({ id: 11 } as any);
      mockGetRoleNameById.mockResolvedValue("Editor");
      const res = createRes();

      await authenticateJWTForMcp(createReq("Bearer mcp") as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("error handling", () => {
    it("should return 500 on unexpected errors", async () => {
      mockGetTokenPayload.mockImplementation(() => {
        throw new Error("Unexpected failure");
      });
      const req = createReq("Bearer crash-token");
      const res = createRes();

      await authenticateJWT(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(next).not.toHaveBeenCalled();
    });
  });
});
