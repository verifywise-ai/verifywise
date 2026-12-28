import { describe, it, expect, jest, beforeAll, beforeEach } from "@jest/globals";

// Mock dependencies
jest.mock("../jwt.utils", () => ({
  generateToken: jest.fn(),
  generateRefreshToken: jest.fn(),
  ONE_HOUR_MS: 3600 * 1000,
  THIRTY_DAYS_MS: 30 * 24 * 3600 * 1000,
}));
jest.mock("../refreshToken.utils", () => ({
  storeRefreshToken: jest.fn<(...args: any[]) => Promise<void>>().mockResolvedValue(undefined),
}));

import { generateUserTokens } from "../auth.utils";
import { generateToken, generateRefreshToken } from "../jwt.utils";
import { getTenantHash } from "../../tools/getTenantHash";

const mockGenerateToken = generateToken as jest.MockedFunction<typeof generateToken>;
const mockGenerateRefreshToken = generateRefreshToken as jest.MockedFunction<
  typeof generateRefreshToken
>;

describe("auth.utils", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "development";
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateToken.mockReturnValue("access-token-123");
    mockGenerateRefreshToken.mockReturnValue("refresh-token-456");
  });

  describe("generateUserTokens", () => {
    const userData = {
      id: 1,
      email: "user@test.com",
      roleName: "Admin",
      organizationId: 10,
    };

    function createMockRes() {
      const res: any = {};
      res.cookie = jest.fn<any>();
      return res;
    }

    it("should generate both access and refresh tokens", async () => {
      const res = createMockRes();
      const result = await generateUserTokens(userData, res);

      expect(result.accessToken).toBe("access-token-123");
      expect(result.refreshToken).toBe("refresh-token-456");
      expect(result.familyId).toBeDefined();
    });

    it("should persist the refresh token hash", async () => {
      const { storeRefreshToken } = require("../refreshToken.utils");
      const res = createMockRes();
      await generateUserTokens(userData, res);

      expect(storeRefreshToken).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 1,
          organizationId: 10,
          token: "refresh-token-456",
        }),
      );
    });

    it("should reuse the provided rotation family", async () => {
      const { storeRefreshToken } = require("../refreshToken.utils");
      const res = createMockRes();
      const result = await generateUserTokens(userData, res, "family-abc");

      expect(result.familyId).toBe("family-abc");
      expect(storeRefreshToken).toHaveBeenCalledWith(
        expect.objectContaining({ familyId: "family-abc" }),
      );
    });

    it("should include organizationId in token payload", async () => {
      const res = createMockRes();
      await generateUserTokens(userData, res);

      expect(mockGenerateToken).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 1,
          email: "user@test.com",
          roleName: "Admin",
          organizationId: 10,
        }),
      );
    });

    it("should include the organization's tenant hash in token payload", async () => {
      const res = createMockRes();
      await generateUserTokens(userData, res);

      // The trust center's public URL and logo route are keyed by this hash.
      expect(mockGenerateToken).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: getTenantHash(10) }),
      );
      expect(getTenantHash(10)).toMatch(/^[a-zA-Z0-9]{10}$/);
    });

    it("should leave tenantId null for a user without an organization", async () => {
      const res = createMockRes();
      await generateUserTokens({ ...userData, organizationId: null }, res);

      expect(mockGenerateToken).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null }));
    });

    it("should set refresh token as httpOnly cookie", async () => {
      const res = createMockRes();
      await generateUserTokens(userData, res);

      expect(res.cookie).toHaveBeenCalledWith(
        "refresh_token",
        "refresh-token-456",
        expect.objectContaining({
          httpOnly: true,
          path: "/api/users",
        }),
      );
    });

    it("should set sameSite to lax in development", async () => {
      process.env.NODE_ENV = "development";
      const res = createMockRes();
      await generateUserTokens(userData, res);

      expect(res.cookie).toHaveBeenCalledWith(
        "refresh_token",
        "refresh-token-456",
        expect.objectContaining({
          sameSite: "lax",
          secure: false,
        }),
      );
    });

    it("should set cookie expiration ~30 days in the future", async () => {
      const res = createMockRes();
      const before = Date.now();
      await generateUserTokens(userData, res);

      const cookieCall = res.cookie.mock.calls.find((args: any[]) => args[0] === "refresh_token")!;
      const cookieOptions = cookieCall[2];
      const thirtyDaysMs = 30 * 24 * 3600 * 1000;

      expect(cookieOptions.expires.getTime()).toBeGreaterThanOrEqual(before + thirtyDaysMs - 1000);
    });

    it("should set the access token as an httpOnly root-scoped cookie that outlives its 1h JWT", async () => {
      process.env.NODE_ENV = "development";
      const res = createMockRes();
      const before = Date.now();
      await generateUserTokens(userData, res);

      const call = res.cookie.mock.calls.find((args: any[]) => args[0] === "access_token");
      expect(call).toBeDefined();
      expect(call![1]).toBe("access-token-123");
      expect(call![2]).toEqual(
        expect.objectContaining({ httpOnly: true, path: "/", sameSite: "lax", secure: false }),
      );
      // Dropped with the JWT, the browser would send nothing and get a 400
      // instead of the 406 that makes the client refresh.
      const refresh = res.cookie.mock.calls.find((args: any[]) => args[0] === "refresh_token");
      expect(call![2].expires).toEqual(refresh![2].expires);
      expect(call![2].expires.getTime()).toBeGreaterThan(before + 3600 * 1000);
    });

    it("should mark the access_token cookie Secure and SameSite=None in production", async () => {
      process.env.NODE_ENV = "production";
      const res = createMockRes();
      await generateUserTokens(userData, res);
      process.env.NODE_ENV = "development";

      const call = res.cookie.mock.calls.find((args: any[]) => args[0] === "access_token");
      expect(call![2]).toEqual(expect.objectContaining({ sameSite: "none", secure: true }));
    });
  });
});
