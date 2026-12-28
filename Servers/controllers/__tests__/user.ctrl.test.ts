import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { sendSlackNotification } from "../../services/slack/slackNotificationService";
import { Request, Response } from "express";

jest.mock("../../utils/user.utils", () => ({
  checkUserExistsQuery: jest.fn(),
  createNewUserQuery: jest.fn(),
  removeUserFromOrganizationQuery: jest.fn(),
  deleteUserProfilePhotoQuery: jest.fn(),
  getAllUsersQuery: jest.fn(),
  getUserByEmailQuery: jest.fn(),
  getUserByIdQuery: jest.fn(),
  getUserProfilePhotoQuery: jest.fn(),
  resetPasswordQuery: jest.fn(),
  updateUserByIdQuery: jest.fn(),
  isLastAdminQuery: jest.fn(async () => false),
}));
jest.mock("bcrypt", () => ({
  compare: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../utils/jwt.utils", () => ({
  generateToken: jest.fn().mockReturnValue("token"),
  generateOrganizationSelectionToken: jest.fn().mockReturnValue("selection-token"),
  generateMfaToken: jest.fn().mockReturnValue("mfa-token"),
  getTokenPayload: jest.fn(),
  getRefreshTokenPayload: jest.fn().mockReturnValue({
    id: 1,
    email: "a@b.com",
    roleName: "Admin",
    organizationId: 1,
    expire: Date.now() + 10000,
  }),
}));
jest.mock("../../utils/auth.utils", () => ({
  generateUserTokens: jest.fn().mockReturnValue({ accessToken: "token" }),
}));
jest.mock("../../utils/refreshToken.utils", () => ({
  findRefreshToken: jest.fn().mockResolvedValue({
    id: 1,
    user_id: 1,
    organization_id: 1,
    token_hash: "hash",
    family_id: "family-1",
    expires_at: new Date(Date.now() + 10000),
    revoked_at: null,
  }),
  revokeRefreshTokenByHash: jest.fn().mockResolvedValue(undefined),
  revokeTokenFamily: jest.fn().mockResolvedValue(undefined),
  revokeAllUserTokens: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/oneTimeToken.utils", () => ({
  consumeOneTimeToken: jest.fn().mockResolvedValue({ id: 1 }),
  revokeUnconsumedOneTimeTokens: jest.fn().mockResolvedValue(0),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({
  logEvent: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    202: (d: any) => ({ message: "Accepted", data: d }),
    204: (d: any) => ({ message: "No Content", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    401: (d: any) => ({ message: "Unauthorized", data: d }),
    403: (d: any) => ({ message: "Forbidden", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    406: (d: any) => ({ message: "Not Acceptable", data: d }),
    409: (d: any) => ({ message: "Conflict", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
  },
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_, err) => (err as Error).message),
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
    query: jest.fn().mockResolvedValue([{ onboarding_status: "completed" }]),
  },
}));
jest.mock("../../domain.layer/models/user/user.model", () => ({
  UserModel: Object.assign(
    jest.fn().mockImplementation(function () {
      Object.assign(this, {
        updateLastLogin: jest.fn(),
        comparePassword: jest.fn().mockResolvedValue(true),
        updatePassword: jest.fn().mockResolvedValue(undefined),
        updateCurrentUser: jest.fn().mockResolvedValue(undefined),
        validateUserData: jest.fn().mockResolvedValue(undefined),
        updateRole: jest.fn().mockResolvedValue(undefined),
        isDemoUser: jest.fn().mockReturnValue(false),
        toSafeJSON: jest.fn().mockReturnValue({ id: 1, email: "a@b.com" }),
      });
    }),
    {
      createNewUser: jest.fn().mockResolvedValue({
        validateUserData: jest.fn().mockResolvedValue(undefined),
        password_hash: "hash",
      }),
      validateEmailUniqueness: jest.fn().mockResolvedValue(true),
    },
  ),
}));
jest.mock("../../services/slack/slackNotificationService", () => ({
  sendSlackNotification: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../services/userNotification/projectNotifications", () => ({
  sendMemberRoleChangedEditorToAdminNotification: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/role.utils", () => ({
  getRoleByIdQuery: jest.fn().mockResolvedValue({ name: "Admin" }),
}));
jest.mock("../../utils/invitation.utils", () => ({
  getPendingInvitationQuery: jest.fn(),
  markInvitationAcceptedQuery: jest.fn().mockResolvedValue(1),
}));
// loginWithOidc is stubbed so the controller's status mapping is tested alone;
// the service itself is covered by its own tests.
const mockLoginWithOidc = jest.fn<(...args: any[]) => Promise<any>>();
jest.mock("../../services/userAuth.service", () => ({
  ...(jest.requireActual("../../services/userAuth.service") as object),
  loginWithOidc: (...args: any[]) => mockLoginWithOidc(...args),
}));
jest.mock("../../utils/ssoConfig.utils", () => ({
  isSSOFeatureEnabled: jest.fn(() => true),
  getSSOConfigQuery: jest.fn(async () => ({ is_enabled: true })),
  getAzureADConfigForLoginQuery: jest
    .fn()
    .mockResolvedValue({ client_id: "c", tenant_id: "t", client_secret: "s" }),
}));
// One redemption mock for every client the controller creates; the real
// error classes stay, since the controller tells them apart.
const mockAcquireTokenByCode = jest.fn<(request: Record<string, unknown>) => Promise<unknown>>();
jest.mock("@azure/msal-node", () => ({
  ...(jest.requireActual("@azure/msal-node") as object),
  ConfidentialClientApplication: jest.fn().mockImplementation(() => ({
    acquireTokenByCode: (request: Record<string, unknown>) => mockAcquireTokenByCode(request),
  })),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  addOrganizationMemberQuery: jest.fn(),
  getUserOrganizationsQuery: jest.fn(),
  updateOrganizationMemberRoleQuery: jest.fn(),
}));
jest.mock("../../utils/superAdmin.utils", () => ({
  isUserSuperAdmin: jest.fn().mockResolvedValue(false),
}));
jest.mock("../../services/mfa.service", () => ({
  evaluateLoginMfa: jest.fn().mockResolvedValue({ action: "continue" }),
  verifyMfaLogin: jest.fn(),
  startForcedMfaSetup: jest.fn(),
  confirmForcedMfaSetup: jest.fn(),
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleNameById: jest.fn().mockResolvedValue("Admin"),
}));
jest.mock("../../utils/userPreference.utils", () => ({
  getPreferencesByUserQuery: jest.fn(),
  createNewUserPreferencesQuery: jest.fn(),
  updateUserPreferencesByIdQuery: jest.fn(),
}));
jest.mock("../../domain.layer/exceptions/custom.exception", () => ({
  ValidationException: class ValidationException extends Error {},
  BusinessLogicException: class BusinessLogicException extends Error {},
  ConflictException: class ConflictException extends Error {},
}));
jest.mock("../../domain.layer/models/userPreferences/userPreferences.model", () => {
  const { ValidationException } = require("../../domain.layer/exceptions/custom.exception");
  const validDateFormats = ["DD-MM-YYYY", "MM-DD-YYYY", "DD/MM/YY", "MM/DD/YY"];
  const validLanguages = ["en", "de", "fr", "es"];

  function assertValid(dateFormat?: string, language?: string, parallelAgents?: unknown) {
    if (dateFormat !== undefined && dateFormat !== null && !validDateFormats.includes(dateFormat)) {
      throw new ValidationException(
        `Invalid date format. Must be one of: ${validDateFormats.join(", ")}`,
      );
    }
    if (language !== undefined && !validLanguages.includes(language)) {
      throw new ValidationException(
        `Invalid language. Must be one of: ${validLanguages.join(", ")}`,
      );
    }
    if (parallelAgents !== undefined && typeof parallelAgents !== "boolean") {
      throw new ValidationException("Invalid parallel_agents. Must be a boolean");
    }
  }

  class UserPreferencesModel {
    id?: number;
    user_id!: number;
    date_format!: string;
    language?: string;
    parallel_agents?: boolean;

    constructor(data: Record<string, unknown> = {}) {
      Object.assign(this, data);
    }

    async updateUserPreferences(updates: {
      date_format?: string;
      language?: string;
      parallel_agents?: boolean;
    }) {
      assertValid(updates.date_format, updates.language, updates.parallel_agents);
      if (updates.date_format !== undefined) this.date_format = updates.date_format;
      if (updates.language !== undefined) this.language = updates.language;
      if (updates.parallel_agents !== undefined) this.parallel_agents = updates.parallel_agents;
    }

    toJSON() {
      return {
        id: this.id,
        user_id: this.user_id,
        date_format: this.date_format,
        language: this.language,
        parallel_agents: this.parallel_agents ?? false,
      };
    }

    static async createNewUserPreferences(
      userId: number,
      dateFormat: string,
      language?: string,
      parallelAgents?: boolean,
    ) {
      assertValid(dateFormat, language, parallelAgents);
      return new UserPreferencesModel({
        user_id: userId,
        date_format: dateFormat,
        language: language ?? "en",
        parallel_agents: parallelAgents,
      });
    }
  }

  return { UserPreferencesModel };
});

import { ForeignKeyConstraintError } from "sequelize";
import { buildUser } from "../../tests/factories/user.factory";
import { getRoleByIdQuery } from "../../utils/role.utils";
import {
  getAllUsers,
  getUserByEmail,
  getUserById,
  getPreferencesForCurrentUser,
  patchPreferencesForCurrentUser,
  createNewUser,
  loginUser,
  resetPassword,
  updateUserById,
  deleteUserById,
  checkUserExists,
  refreshAccessToken,
  logoutUser,
  ChangePassword,
  confirmMfaSetup,
  updateUserRole,
  getUserProfilePhoto,
  deleteUserProfilePhoto,
  selectLoginOrganization,
  acceptInvitationAsExistingUser,
  verifyLoginMfa,
  loginUserWithMicrosoft,
  loginUserWithOidc,
} from "../user.ctrl";
import resetPasswordMiddleware from "../../middleware/resetPassword.middleware";
import {
  getAllUsersQuery,
  getUserByEmailQuery,
  getUserByIdQuery,
  createNewUserQuery,
  updateUserByIdQuery,
  removeUserFromOrganizationQuery,
  resetPasswordQuery,
  checkUserExistsQuery,
  getUserProfilePhotoQuery,
  deleteUserProfilePhotoQuery,
  isLastAdminQuery,
} from "../../utils/user.utils";
import {
  getPendingInvitationQuery,
  markInvitationAcceptedQuery,
} from "../../utils/invitation.utils";
import { getSSOConfigQuery } from "../../utils/ssoConfig.utils";
import { UniqueConstraintError } from "sequelize";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  updateOrganizationMemberRoleQuery,
} from "../../utils/organizationMember.utils";
import { isUserSuperAdmin } from "../../utils/superAdmin.utils";
import {
  confirmForcedMfaSetup,
  evaluateLoginMfa,
  verifyMfaLogin,
} from "../../services/mfa.service";
import { getRoleNameById } from "../../utils/roleMap";
import { generateUserTokens } from "../../utils/auth.utils";
import { isSSOFeatureEnabled } from "../../utils/ssoConfig.utils";
import { getTokenPayload } from "../../utils/jwt.utils";
import { revokeAllUserTokens, revokeTokenFamily } from "../../utils/refreshToken.utils";
import { consumeOneTimeToken, revokeUnconsumedOneTimeTokens } from "../../utils/oneTimeToken.utils";
import bcrypt from "bcrypt";
import { sequelize } from "../../database/db";
import logger, { logStructured } from "../../utils/logger/fileLogger";
import {
  getPreferencesByUserQuery,
  createNewUserPreferencesQuery,
  updateUserPreferencesByIdQuery,
} from "../../utils/userPreference.utils";

const mockGetAll = getAllUsersQuery as jest.MockedFunction<typeof getAllUsersQuery>;
const mockGetByEmail = getUserByEmailQuery as jest.MockedFunction<typeof getUserByEmailQuery>;
const mockGetById = getUserByIdQuery as jest.MockedFunction<typeof getUserByIdQuery>;
const mockCreate = createNewUserQuery as jest.MockedFunction<typeof createNewUserQuery>;
const mockUpdate = updateUserByIdQuery as jest.MockedFunction<typeof updateUserByIdQuery>;
const mockRemove = removeUserFromOrganizationQuery as jest.MockedFunction<
  typeof removeUserFromOrganizationQuery
>;
const mockOrganizations = getUserOrganizationsQuery as jest.MockedFunction<
  typeof getUserOrganizationsQuery
>;
const mockUpdateRole = updateOrganizationMemberRoleQuery as jest.MockedFunction<
  typeof updateOrganizationMemberRoleQuery
>;
const mockAddMember = addOrganizationMemberQuery as jest.MockedFunction<
  typeof addOrganizationMemberQuery
>;
const mockIsSuperAdmin = isUserSuperAdmin as jest.MockedFunction<typeof isUserSuperAdmin>;
const mockEvaluateLoginMfa = evaluateLoginMfa as jest.MockedFunction<typeof evaluateLoginMfa>;
const mockVerifyMfaLogin = verifyMfaLogin as jest.MockedFunction<typeof verifyMfaLogin>;
const mockTokenPayload = getTokenPayload as jest.MockedFunction<typeof getTokenPayload>;
const mockConsumeOneTimeToken = consumeOneTimeToken as jest.MockedFunction<
  typeof consumeOneTimeToken
>;
const mockRevokeUnconsumedOneTimeTokens = revokeUnconsumedOneTimeTokens as jest.MockedFunction<
  typeof revokeUnconsumedOneTimeTokens
>;
const mockRevokeAllUserTokens = revokeAllUserTokens as jest.MockedFunction<
  typeof revokeAllUserTokens
>;

const ACME = { organization_id: 1, organization_name: "Acme", role_id: 1, role_name: "Admin" };
const GLOBEX = { organization_id: 2, organization_name: "Globex", role_id: 3, role_name: "Editor" };

/**
 * getUserByIdQuery as the organization filter in its SQL answers: the user is
 * returned only for the organization they belong to (and with no
 * organization, as identity).
 */
const memberOf =
  (organizationId: number, user: unknown) =>
  async (_id: number, _tx?: unknown, orgId?: number): Promise<any> =>
    orgId === undefined || orgId === organizationId ? user : undefined;
const mockIsLastAdmin = isLastAdminQuery as jest.MockedFunction<typeof isLastAdminQuery>;
const mockGetPreferences = getPreferencesByUserQuery as jest.MockedFunction<
  typeof getPreferencesByUserQuery
>;
const mockCreatePreferences = createNewUserPreferencesQuery as jest.MockedFunction<
  typeof createNewUserPreferencesQuery
>;
const mockUpdatePreferences = updateUserPreferencesByIdQuery as jest.MockedFunction<
  typeof updateUserPreferencesByIdQuery
>;

function createReq(overrides?: Partial<Request>): any {
  return {
    userId: 1,
    organizationId: 1,
    role: "Admin",
    t: (k: string) => k,
    body: {},
    params: {},
    query: {},
    cookies: {},
    isSuperAdmin: false,
    ...overrides,
  };
}
function createRes(): any {
  const res: any = { locals: {} };
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  res.send = jest.fn<any>().mockReturnValue(res);
  res.cookie = jest.fn<any>().mockReturnValue(res);
  res.clearCookie = jest.fn<any>().mockReturnValue(res);
  return res;
}

function mockUser(data: any) {
  return {
    ...data,
    toSafeJSON: () => data,
    updateLastLogin: jest.fn(),
    comparePassword: jest.fn().mockResolvedValue(true),
    updatePassword: jest.fn().mockResolvedValue(undefined),
    updateCurrentUser: jest.fn().mockResolvedValue(undefined),
    validateUserData: jest.fn().mockResolvedValue(undefined),
    updateRole: jest.fn().mockResolvedValue(undefined),
    isDemoUser: jest.fn().mockReturnValue(false),
  };
}

/** The invitation as register.middleware checked it. */
const CHECKED_INVITATION = { id: 41, roleId: 1, expiresAtMs: 1793448000000 };

describe("user.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getAllUsers", () => {
    it("should return 200 with users", async () => {
      mockGetAll.mockResolvedValue([mockUser(buildUser())] as any);
      const req = createReq();
      const res = createRes();
      await getAllUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 204 when no users exist", async () => {
      mockGetAll.mockResolvedValue([] as any);
      const req = createReq();
      const res = createRes();
      await getAllUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("should return 500 on error", async () => {
      mockGetAll.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getAllUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUserByEmail", () => {
    it("should return 200 when user is found", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ params: { email: "a@b.com" } });
      const res = createRes();
      await getUserByEmail(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 404 when user is not found", async () => {
      mockGetByEmail.mockResolvedValue(null as any);
      const req = createReq({ params: { email: "x@y.com" } });
      const res = createRes();
      await getUserByEmail(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 500 on error", async () => {
      mockGetByEmail.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { email: "a@b.com" } });
      const res = createRes();
      await getUserByEmail(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUserById", () => {
    it("should answer 404, like a missing user, for a user in another organization", async () => {
      mockGetById.mockImplementation(memberOf(99, mockUser(buildUser({ id: 2 }))));
      const req = createReq({ params: { id: "2" }, userId: 1, isSuperAdmin: false });
      const res = createRes();
      await getUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 200 when user is found", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 404 when user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "99" } });
      const res = createRes();
      await getUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("createNewUser", () => {
    it("should return 201 when user is created", async () => {
      mockGetByEmail.mockResolvedValue(null as any);
      mockCreate.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);
      expect(res.status).toHaveBeenCalledWith(201);
    });
    it("marks the invitation accepted inside the user's transaction, before commit", async () => {
      // A link works once: the user and the accepted invitation commit together.
      mockGetByEmail.mockResolvedValue(null as any);
      mockCreate.mockResolvedValue(mockUser(buildUser()) as any);
      const tx: any = await (sequelize.transaction as any)();
      const mockMark = markInvitationAcceptedQuery as jest.Mock;
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockMark).toHaveBeenCalledWith(1, CHECKED_INVITATION, tx);
      expect(mockMark.mock.invocationCallOrder[0]).toBeLessThan(
        tx.commit.mock.invocationCallOrder.at(-1),
      );
    });
    it("rolls back the user when the invitation cannot be marked accepted", async () => {
      mockGetByEmail.mockResolvedValue(null as any);
      mockCreate.mockResolvedValue(mockUser(buildUser()) as any);
      const tx: any = await (sequelize.transaction as any)();
      tx.commit.mockClear();
      (markInvitationAcceptedQuery as jest.Mock).mockRejectedValueOnce(
        new Error("db down") as never,
      );
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);

      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalledWith(201);
    });
    it("refuses and rolls back when the invitation was revoked before acceptance", async () => {
      // The middleware saw a pending invitation, then an admin revoked it:
      // marking it accepted matches no row, so the link no longer counts.
      mockGetByEmail.mockResolvedValue(null as any);
      mockCreate.mockResolvedValue(mockUser(buildUser()) as any);
      const tx: any = await (sequelize.transaction as any)();
      tx.commit.mockClear();
      (markInvitationAcceptedQuery as jest.Mock).mockResolvedValueOnce(0 as never);
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
    });
    it("should return 409 when user already exists", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);
      expect(res.status).toHaveBeenCalledWith(409);
    });
    it("should return 500 on error", async () => {
      mockGetByEmail.mockRejectedValue(new Error("DB error"));
      const req = createReq({
        body: {
          name: "A",
          surname: "B",
          email: "a@b.com",
          password: "pass",
          roleId: 1,
          organizationId: 1,
        },
      });
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      await createNewUser(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("loginUser", () => {
    it("should log a user with one organization straight in to it", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([ACME]);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, roleName: "Admin", organizationId: 1 }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ token: "token" }) }),
      );
    });
    it("persists the last login timestamp", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([ACME]);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(mockUpdate).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ last_login: expect.any(Date) }),
      );
    });
    it("should ask a user with several organizations to choose, without a session", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([ACME, GLOBEX]);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({
        message: "Accepted",
        data: {
          requiresOrganizationSelection: true,
          organizations: [
            { id: 1, name: "Acme", role_name: "Admin" },
            { id: 2, name: "Globex", role_name: "Editor" },
          ],
          selectionToken: "selection-token",
        },
      });
    });
    it("should log a pure super admin in without an organization", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([]);
      mockIsSuperAdmin.mockResolvedValueOnce(true);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "SuperAdmin", organizationId: null }),
        res,
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { token: "token", isSuperAdmin: true } }),
      );
    });
    it("should ask a pure super admin with MFA for a code before any session", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([]);
      mockIsSuperAdmin.mockResolvedValueOnce(true);
      mockEvaluateLoginMfa.mockResolvedValueOnce({ action: "challenge" });
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ requiresMfa: true }) }),
      );
    });
    it("should refuse a user with no organization and no super_admins row", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([]);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should return 401 when password is invalid", async () => {
      const u = mockUser(buildUser());
      u.comparePassword = jest.fn().mockResolvedValue(false);
      mockGetByEmail.mockResolvedValue(u as any);
      const req = createReq({ body: { email: "a@b.com", password: "wrong" } });
      const res = createRes();
      await loginUser(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should return 401 when user is not found", async () => {
      mockGetByEmail.mockResolvedValue(null as any);
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should return 500 on error", async () => {
      mockGetByEmail.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: { email: "a@b.com", password: "pass" } });
      const res = createRes();
      await loginUser(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
    it.each([
      ["an empty body", {}],
      ["no email", { password: "pass" }],
      ["a blank email", { email: "  ", password: "pass" }],
      ["a non-string email", { email: ["a@b.com"], password: "pass" }],
      ["no password", { email: "a@b.com" }],
      ["an empty password", { email: "a@b.com", password: "" }],
      ["a non-string password", { email: "a@b.com", password: { $ne: "" } }],
    ])("should return 400 without a lookup for %s", async (_label, body) => {
      const req = createReq({ body });
      const res = createRes();
      await loginUser(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Email and password are required",
      });
      expect(mockGetByEmail).not.toHaveBeenCalled();
    });
    it("should return 400 when the body is missing", async () => {
      const req = createReq({ body: undefined });
      const res = createRes();
      await loginUser(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Email and password are required",
      });
      expect(mockGetByEmail).not.toHaveBeenCalled();
    });
  });

  describe("resetPassword", () => {
    function createResetRes(): any {
      const res = createRes();
      res.locals.oneTimeToken = "reset-token";
      return res;
    }

    function mockResetUser(userMock: any, updatePassword = jest.fn().mockResolvedValue(undefined)) {
      const UserModel = require("../../domain.layer/models/user/user.model").UserModel;
      UserModel.createNewUser.mockResolvedValueOnce({
        ...userMock,
        updatePassword,
        password_hash: "newhash",
      });
    }

    it("consumes the token, updates the password, and revokes sessions in one transaction", async () => {
      const userMock = mockUser(buildUser({ name: "A", surname: "B", password_hash: "old" }));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      const transaction = await (sequelize.transaction as jest.Mock).mock.results[0].value;
      expect(res.status).toHaveBeenCalledWith(202);
      expect(mockConsumeOneTimeToken).toHaveBeenCalledWith(
        "reset-token",
        "password_reset",
        transaction,
      );
      expect(resetMock).toHaveBeenCalledWith("a@b.com", "newhash", transaction);
      expect(mockRevokeAllUserTokens).toHaveBeenCalledWith(userMock.id, transaction);
      expect(transaction.commit).toHaveBeenCalled();
      expect(transaction.rollback).not.toHaveBeenCalled();
    });

    it("cancels every other outstanding reset link for the account, after consuming the used one", async () => {
      const userMock = mockUser(buildUser({ email: "a@b.com", password_hash: "old" }));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      const transaction = await (sequelize.transaction as jest.Mock).mock.results[0].value;
      expect(res.status).toHaveBeenCalledWith(202);
      expect(mockRevokeUnconsumedOneTimeTokens).toHaveBeenCalledWith(
        "a@b.com",
        "password_reset",
        transaction,
      );
      // The used link is consumed first, so the cancel cannot take it out
      // from under the reset.
      expect(mockConsumeOneTimeToken.mock.invocationCallOrder[0]).toBeLessThan(
        mockRevokeUnconsumedOneTimeTokens.mock.invocationCallOrder[0],
      );
    });

    it("updates by the stored email, not the raw request email", async () => {
      const userMock = mockUser(buildUser({ email: "a@b.com", password_hash: "old" }));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ body: { email: "  A@B.COM  ", newPassword: "Password1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      expect(resetMock).toHaveBeenCalledWith("a@b.com", expect.anything(), expect.anything());
    });

    it("does not consume the token when password validation fails", async () => {
      const { ValidationException } = require("../../domain.layer/exceptions/custom.exception");
      const userMock = mockUser(buildUser({ password_hash: "old" }));
      const updatePassword = jest
        .fn()
        .mockRejectedValue(new ValidationException("Password requirements not met"));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock, updatePassword);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      const req = createReq({ body: { email: "a@b.com", newPassword: "PASSWORD1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      const transaction = await (sequelize.transaction as jest.Mock).mock.results[0].value;
      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockConsumeOneTimeToken).not.toHaveBeenCalled();
      expect(resetMock).not.toHaveBeenCalled();
      expect(mockRevokeUnconsumedOneTimeTokens).not.toHaveBeenCalled();
      expect(mockRevokeAllUserTokens).not.toHaveBeenCalled();
      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
    });

    it("rejects a used token without updating the password", async () => {
      const userMock = mockUser(buildUser({ password_hash: "old" }));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock);
      mockConsumeOneTimeToken.mockResolvedValueOnce(null);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      const transaction = await (sequelize.transaction as jest.Mock).mock.results[0].value;
      expect(res.status).toHaveBeenCalledWith(401);
      expect(resetMock).not.toHaveBeenCalled();
      expect(mockRevokeAllUserTokens).not.toHaveBeenCalled();
      // A used or invalid link cancels nothing.
      expect(mockRevokeUnconsumedOneTimeTokens).not.toHaveBeenCalled();
      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
    });

    it("rolls back token consumption when the password update fails", async () => {
      const userMock = mockUser(buildUser({ password_hash: "old" }));
      mockGetByEmail.mockResolvedValue(userMock as any);
      mockResetUser(userMock);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockRejectedValueOnce(new Error("DB update failed"));
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();

      await resetPassword(req, res);

      const transaction = await (sequelize.transaction as jest.Mock).mock.results[0].value;
      expect(res.status).toHaveBeenCalledWith(500);
      expect(mockConsumeOneTimeToken).toHaveBeenCalledWith(
        "reset-token",
        "password_reset",
        transaction,
      );
      expect(mockRevokeAllUserTokens).not.toHaveBeenCalled();
      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
    });

    it("should return 500 when user is not found (null access before check)", async () => {
      mockGetByEmail.mockResolvedValue(null as any);
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();
      await resetPassword(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(mockConsumeOneTimeToken).not.toHaveBeenCalled();
    });

    it("should return 500 on error", async () => {
      mockGetByEmail.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: { email: "a@b.com", newPassword: "Password1!" } });
      const res = createResetRes();
      await resetPassword(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(mockConsumeOneTimeToken).not.toHaveBeenCalled();
    });

    it("allows a corrected retry with the same token and rejects replay after success", async () => {
      const { ValidationException } = require("../../domain.layer/exceptions/custom.exception");
      const userMock = mockUser(buildUser({ password_hash: "old" }));
      const updatePassword = jest
        .fn()
        .mockRejectedValueOnce(new ValidationException("Password requirements not met"))
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);
      const resettableUser = { ...userMock, updatePassword, password_hash: "newhash" };
      const UserModel = require("../../domain.layer/models/user/user.model").UserModel;
      UserModel.createNewUser
        .mockResolvedValueOnce(resettableUser)
        .mockResolvedValueOnce(resettableUser)
        .mockResolvedValueOnce(resettableUser);
      mockGetByEmail
        .mockResolvedValueOnce(userMock as any)
        .mockResolvedValueOnce(userMock as any)
        .mockResolvedValueOnce(userMock as any);
      mockTokenPayload
        .mockReturnValueOnce({ expire: Date.now() + 3600000, email: "a@b.com" } as any)
        .mockReturnValueOnce({ expire: Date.now() + 3600000, email: "a@b.com" } as any)
        .mockReturnValueOnce({ expire: Date.now() + 3600000, email: "a@b.com" } as any);

      let consumed = false;
      mockConsumeOneTimeToken
        .mockImplementationOnce(async () => {
          consumed = true;
          return { id: 1 } as any;
        })
        .mockImplementationOnce(async () => (consumed ? null : ({ id: 1 } as any)));
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockResolvedValueOnce(mockUser(buildUser()) as any);

      const attempt = async (newPassword: string) => {
        const req = createReq({
          headers: { authorization: "Bearer reset-token" },
          body: { email: "a@b.com", newPassword },
        });
        const res = createRes();
        const next = jest.fn();
        await resetPasswordMiddleware(req, res, next);
        expect(next).toHaveBeenCalledTimes(1);
        await resetPassword(req, res);
        return res;
      };

      const invalidResponse = await attempt("PASSWORD1!");
      expect(invalidResponse.status).toHaveBeenCalledWith(400);
      expect(consumed).toBe(false);

      const retryResponse = await attempt("Password1!");
      expect(retryResponse.status).toHaveBeenCalledWith(202);
      expect(consumed).toBe(true);

      const replayResponse = await attempt("Password2!");
      expect(replayResponse.status).toHaveBeenCalledWith(401);
      expect(resetMock).toHaveBeenCalledTimes(1);
      expect(mockRevokeAllUserTokens).toHaveBeenCalledTimes(1);
    });
  });

  describe("updateUserById", () => {
    it("should answer 404, like a missing user, for a user in another organization", async () => {
      mockGetById.mockImplementation(memberOf(99, mockUser(buildUser({ id: 2 }))));
      const req = createReq({ params: { id: "2" }, body: { name: "X" } });
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockUpdate).not.toHaveBeenCalled();
    });
    it("should return 202 when user is updated", async () => {
      const u = mockUser(buildUser({ name: "A", surname: "B" }));
      mockGetById.mockResolvedValue(u as any);
      mockUpdate.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ params: { id: "1" }, body: { name: "X" } });
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("sends the Slack notice for the request's organization", async () => {
      const u = mockUser(buildUser({ name: "A", surname: "B" }));
      mockGetById.mockResolvedValue(u as any);
      mockUpdate.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ params: { id: "1" }, body: { name: "X" } });
      await updateUserById(req, createRes());
      expect(sendSlackNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: req.organizationId,
          routingType: "Membership and roles",
        }),
        expect.objectContaining({ title: "Membership update" }),
      );
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" }, body: { name: "X" } });
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
    // SuperAdmin is no longer a role (role_id=5 removed); it's a mapping-
    // table overlay. The old "cannot assign role 5" / "cannot change role
    // 5" guards are gone. Assigning a non-existent role (e.g. 5) falls
    // through to the role lookup → 400 (see "role does not exist" test
    // below). Editing a pure SuperAdmin (NULL role + NULL org) through this
    // endpoint is prevented separately.
    describe("role assignment scope", () => {
      // Read from the database (not the role cache), so a role created or
      // deleted a moment ago is judged correctly.
      const mockRoleById = getRoleByIdQuery as jest.MockedFunction<typeof getRoleByIdQuery>;

      // Caller is an Admin of org 1 (createReq defaults); target user 2 is in
      // org 1 with the built-in Admin role (id 1).
      async function assignRole(roleId: number) {
        mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2, role_id: 1 })) as any);
        mockUpdate.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
        const req = createReq({ params: { id: "2" }, body: { roleId } });
        const res = createRes();
        await updateUserById(req, res);
        return res;
      }

      it("should refuse to demote the organization's last Admin", async () => {
        mockRoleById.mockResolvedValueOnce({ id: 3, name: "Editor", organization_id: null } as any);
        mockIsLastAdmin.mockResolvedValueOnce(true);
        const res = await assignRole(3);
        expect(mockIsLastAdmin).toHaveBeenCalledWith(1, 2, expect.anything());
        expect(res.status).toHaveBeenCalledWith(409);
        expect(mockUpdate).not.toHaveBeenCalled();
        expect(mockUpdateRole).not.toHaveBeenCalled();
      });

      it("should answer 400 when the role is deleted before the update lands", async () => {
        mockRoleById.mockResolvedValueOnce({ id: 3, name: "Editor", organization_id: null } as any);
        mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2, role_id: 1 })) as any);
        mockUpdate.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
        mockUpdateRole.mockRejectedValueOnce(
          new ForeignKeyConstraintError({ message: "violates foreign key constraint" } as any),
        );
        const req = createReq({ params: { id: "2" }, body: { roleId: 3 } });
        const res = createRes();
        await updateUserById(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: "Unknown role" }));
      });

      it("should return 400 when the requested role does not exist", async () => {
        mockRoleById.mockResolvedValueOnce(null);
        const res = await assignRole(99);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: "Unknown role" }));
        expect(mockUpdate).not.toHaveBeenCalled();
      });

      it("should return 400 and not update when assigning another organization's custom role", async () => {
        mockRoleById.mockResolvedValueOnce({
          id: 40,
          name: "Auditor Plus",
          organization_id: 2,
        } as any);
        const res = await assignRole(40);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: "Unknown role" }));
        expect(mockUpdate).not.toHaveBeenCalled();
      });

      it("should return 400 and not update when assigning a role named SuperAdmin", async () => {
        mockRoleById.mockResolvedValueOnce({
          id: 5,
          name: "SuperAdmin",
          organization_id: null,
        } as any);
        const res = await assignRole(5);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: "Unknown role" }));
        expect(mockUpdate).not.toHaveBeenCalled();
      });

      it("should return 400 for a role id that is not a positive integer", async () => {
        // true would become 1 (Admin) with Number(); only digits count.
        for (const roleId of ["abc", "5abc", -1, 1.5, true, [3], "0x2", " 2 ", "2e0"] as any[]) {
          mockRoleById.mockClear();
          mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2, role_id: 1 })) as any);
          const req = createReq({ params: { id: "2" }, body: { roleId } });
          const res = createRes();
          await updateUserById(req, res);
          expect(res.status).toHaveBeenCalledWith(400);
          expect(mockRoleById).not.toHaveBeenCalled();
        }
        expect(mockUpdate).not.toHaveBeenCalled();
      });

      it("should refuse a role row without an organization field instead of reading it as built-in", async () => {
        mockRoleById.mockResolvedValueOnce({ id: 40, name: "Partial" } as any);
        const res = await assignRole(40);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(mockUpdate).not.toHaveBeenCalled();
      });

      it("should allow assigning the caller's own organization's custom role", async () => {
        mockRoleById.mockResolvedValueOnce({
          id: 41,
          name: "Risk Lead",
          organization_id: 1,
        } as any);
        const res = await assignRole(41);
        expect(res.status).toHaveBeenCalledWith(202);
        // The role is the membership's, in the caller's organization.
        expect(mockUpdateRole).toHaveBeenCalledWith(1, 2, 41, expect.anything());
      });

      it("should allow assigning a built-in role", async () => {
        mockRoleById.mockResolvedValueOnce({
          id: 2,
          name: "Reviewer",
          organization_id: null,
        } as any);
        const res = await assignRole(2);
        expect(res.status).toHaveBeenCalledWith(202);
        // The role is the membership's, in the caller's organization.
        expect(mockUpdateRole).toHaveBeenCalledWith(1, 2, 2, expect.anything());
      });
    });
    it("should return 404 for a user that does not exist", async () => {
      mockGetById.mockResolvedValue(undefined as any);
      const req = createReq({ params: { id: "999999" }, body: { name: "X" } });
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockUpdate).not.toHaveBeenCalled();
    });
    it("should return 403 when a non-admin updates another user", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
      const req = createReq({ params: { id: "2" }, body: { name: "X" }, role: "Reviewer" } as any);
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should return 403 when an Admin changes another user's name or email", async () => {
      for (const body of [{ name: "X" }, { surname: "Y" }, { email: "new@b.com" }]) {
        jest.clearAllMocks();
        mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
        const req = createReq({ params: { id: "2" }, body });
        const res = createRes();
        await updateUserById(req, res);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(mockUpdate).not.toHaveBeenCalled();
      }
    });
    it("should let an Admin send another user's unchanged name and email with a role", async () => {
      (getRoleByIdQuery as jest.Mock).mockResolvedValueOnce({
        id: 3,
        name: "Editor",
        organization_id: null,
      } as never);
      mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2, role_id: 1 })) as any);
      mockUpdate.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
      const req = createReq({
        params: { id: "2" },
        body: { name: "Test", surname: "User", email: "a@b.com", roleId: 3 },
      });
      const res = createRes();
      await updateUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(202);
      expect(mockUpdateRole).toHaveBeenCalledWith(1, 2, 3, expect.anything());
    });
  });

  describe("deleteUserById", () => {
    it("should answer 404 for a pure super-admin (no membership)", async () => {
      mockGetById.mockImplementation(memberOf(-1, mockUser(buildUser())));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(mockGetById).toHaveBeenCalledWith(1, expect.anything(), 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockRemove).not.toHaveBeenCalled();
    });
    it("should answer 404, like a missing user, for a user in another organization", async () => {
      mockGetById.mockImplementation(memberOf(99, mockUser(buildUser({ id: 2 }))));
      const req = createReq({ params: { id: "2" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockRemove).not.toHaveBeenCalled();
    });
    it("should refuse to delete the organization's last Admin", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockIsLastAdmin.mockResolvedValueOnce(true);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(mockRemove).not.toHaveBeenCalled();
    });
    it("should return 403 for demo user", async () => {
      const u = mockUser(buildUser());
      u.isDemoUser = jest.fn().mockReturnValue(true);
      mockGetById.mockResolvedValue(u as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should remove the user from the caller's organization only", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ id: 2 })) as any);
      mockRemove.mockResolvedValue({ removed: true, accountDeleted: false });
      const req = createReq({ params: { id: "2" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(mockRemove).toHaveBeenCalledWith(2, 1, expect.anything());
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("should return 404 when user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "99" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("checkUserExists", () => {
    it("should return 200 with result", async () => {
      const mockCheck = checkUserExistsQuery as jest.MockedFunction<typeof checkUserExistsQuery>;
      mockCheck.mockResolvedValue(true as any);
      const req = createReq();
      const res = createRes();
      await checkUserExists(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 500 on error", async () => {
      const mockCheck = checkUserExistsQuery as jest.MockedFunction<typeof checkUserExistsQuery>;
      mockCheck.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await checkUserExists(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("selectLoginOrganization", () => {
    const selection = {
      id: 1,
      email: "a@b.com",
      type: "organization_selection",
      expire: Date.now() + 60000,
    };

    it("should log in to the chosen organization", async () => {
      mockTokenPayload.mockReturnValue(selection);
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([ACME, GLOBEX]);
      const req = createReq({ body: { selectionToken: "selection-token", organizationId: 2 } });
      const res = createRes();
      await selectLoginOrganization(req, res);
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Editor", organizationId: 2 }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("should refuse an organization the user does not belong to", async () => {
      mockTokenPayload.mockReturnValue(selection);
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValue([ACME, GLOBEX]);
      const req = createReq({ body: { selectionToken: "selection-token", organizationId: 9 } });
      const res = createRes();
      await selectLoginOrganization(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should refuse any token that is not a selection token", async () => {
      mockTokenPayload.mockReturnValue({ ...selection, type: undefined });
      const req = createReq({ body: { selectionToken: "access-token", organizationId: 1 } });
      const res = createRes();
      await selectLoginOrganization(req, res);
      expect(mockGetById).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should refuse an expired selection token", async () => {
      mockTokenPayload.mockReturnValue({ ...selection, expire: Date.now() - 1 });
      const req = createReq({ body: { selectionToken: "selection-token", organizationId: 1 } });
      const res = createRes();
      await selectLoginOrganization(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(406);
    });
  });

  describe("acceptInvitationAsExistingUser", () => {
    const acceptReq = (password = "pass") =>
      createReq({
        body: { email: "a@b.com", password, roleId: 3, organizationId: 2 },
      });
    const acceptRes = () => {
      const res = createRes();
      res.locals = { invitation: CHECKED_INVITATION };
      return res;
    };

    it("should add the membership, accept the invitation and log in to the organization", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValueOnce([ACME, GLOBEX]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(mockAddMember).toHaveBeenCalledWith(2, 1, 3, expect.anything());
      expect(markInvitationAcceptedQuery).toHaveBeenCalledWith(
        2,
        CHECKED_INVITATION,
        expect.anything(),
      );
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 2, roleName: "Editor" }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("should join but issue no session when the account has MFA", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValue([ACME, GLOBEX]);
      mockEvaluateLoginMfa.mockResolvedValueOnce({ action: "challenge" });
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(mockAddMember).toHaveBeenCalledWith(2, 1, 3, expect.anything());
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { requiresSignIn: true } }),
      );
    });
    it("should refuse a wrong password without joining", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false as never);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq("wrong"), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should refuse a pure super admin", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
    });
    it("should refuse a user who is already a member", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([ACME, GLOBEX]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
    });
    it("should send an account without a password (SSO only) to Microsoft sign-in", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser({ password_hash: null })) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.stringContaining("Sign in with Microsoft") }),
      );
    });
    it("should tell an SSO-only account when the organization has no Microsoft sign-in", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser({ password_hash: null })) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]);
      (getSSOConfigQuery as jest.Mock).mockResolvedValueOnce(undefined as never);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.stringContaining("no Microsoft sign-in") }),
      );
    });
    it("should refuse a passwordless pure super admin, not send them to Microsoft sign-in", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser({ password_hash: null })) as any);
      mockOrganizations.mockResolvedValueOnce([]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: "A super admin cannot join an organization" }),
      );
    });
    it("should tell a passwordless member they are already a member", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser({ password_hash: null })) as any);
      mockOrganizations.mockResolvedValueOnce([ACME, GLOBEX]);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: "User is already a member of this organization" }),
      );
    });
    it("should answer a second submit at once (a double click) with 409, not 500", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]);
      mockAddMember.mockRejectedValueOnce(new UniqueConstraintError({}) as never);
      const transaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as jest.Mock).mockResolvedValueOnce(transaction as never);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(transaction.rollback).toHaveBeenCalled();
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
    });
    it("should roll back the membership when the invitation cannot be marked accepted", async () => {
      mockGetByEmail.mockResolvedValue(mockUser(buildUser()) as any);
      mockOrganizations.mockResolvedValueOnce([ACME]);
      (markInvitationAcceptedQuery as jest.Mock).mockResolvedValueOnce(0 as never);
      const transaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as jest.Mock).mockResolvedValueOnce(transaction as never);
      const res = acceptRes();
      await acceptInvitationAsExistingUser(acceptReq(), res);
      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe("loginUserWithMicrosoft", () => {
    const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const NONCE = "n0nce-0f-th1s-s1gn-1n-attempt_abcdefghijklm";
    const ssoBody = (overrides: Record<string, unknown> = {}) => ({
      code: "code",
      organizationId: 2,
      redirectUri: "http://localhost",
      codeVerifier: VERIFIER,
      nonce: NONCE,
      ...overrides,
    });
    const ssoReq = (overrides: Record<string, unknown> = {}) =>
      createReq({ body: ssoBody(overrides) });
    const pending = (expiresInMs: number) => ({
      id: 41,
      role_id: 3,
      expires_at_ms: Date.now() + expiresInMs,
    });
    let fetchSpy: jest.SpiedFunction<typeof fetch>;

    beforeEach(() => {
      mockAcquireTokenByCode.mockReset();
      mockAcquireTokenByCode.mockResolvedValue({
        accessToken: "graph-token",
        idTokenClaims: { roles: ["Reviewer"], nonce: NONCE },
      });
      fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({ id: "ms-1", mail: "a@b.com" }),
      } as Response);
    });
    afterEach(() => {
      fetchSpy.mockRestore();
      // Drop queued answers a refused sign-in did not reach.
      mockOrganizations.mockReset();
      (getPendingInvitationQuery as jest.Mock).mockReset();
    });

    const ssoUser = (overrides = {}) =>
      mockUser(
        buildUser({
          password_hash: null,
          sso_provider: "AzureAD",
          sso_user_id: "ms-1",
          ...overrides,
        }),
      ) as any;

    it("should let an SSO-only account join through a pending invitation, with the invited role", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValueOnce([ACME, GLOBEX]);
      (getPendingInvitationQuery as jest.Mock).mockResolvedValueOnce(pending(60_000) as never);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(markInvitationAcceptedQuery).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ id: 41, roleId: 3 }),
        expect.anything(),
      );
      // The invited role (Editor, 3), not the IdP claim (Reviewer).
      expect(mockAddMember).toHaveBeenCalledWith(2, 1, 3, expect.anything());
      // Issued inside the sign-in transaction, which created the membership.
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 2, roleName: "Editor" }),
        res,
        undefined,
        expect.objectContaining({ commit: expect.any(Function) }),
      );
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("persists the last login timestamp", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      // Existing member of the SSO organization: first membership lookup finds it.
      mockOrganizations.mockResolvedValueOnce([GLOBEX]);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(res.status).toHaveBeenCalledWith(202);
      expect(mockUpdate).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ last_login: expect.any(Date) }),
      );
    });
    it("should not join an account linked to another Microsoft identity, or none", async () => {
      for (const user of [ssoUser({ sso_user_id: "someone-else" }), mockUser(buildUser()) as any]) {
        mockGetByEmail.mockResolvedValue(user);
        mockOrganizations.mockResolvedValueOnce([ACME]);
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(markInvitationAcceptedQuery).not.toHaveBeenCalled();
        expect(mockAddMember).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(403);
      }
    });
    it("should never join a pure super admin", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      mockOrganizations.mockResolvedValueOnce([]);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should refuse a non-member without a pending invitation", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValueOnce([ACME]);
      (getPendingInvitationQuery as jest.Mock).mockResolvedValueOnce(null as never);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should refuse a non-member whose invitation has expired", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValueOnce([ACME]);
      (getPendingInvitationQuery as jest.Mock).mockResolvedValueOnce(pending(-1) as never);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(markInvitationAcceptedQuery).not.toHaveBeenCalled();
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should sign in a second callback for the same join, which finds the membership", async () => {
      mockGetByEmail.mockResolvedValue(ssoUser());
      // The first callback took the invitation and added the membership.
      mockOrganizations.mockResolvedValueOnce([ACME]).mockResolvedValueOnce([ACME, GLOBEX]);
      (getPendingInvitationQuery as jest.Mock).mockResolvedValueOnce(null as never);
      const res = createRes();
      await loginUserWithMicrosoft(ssoReq(), res);
      expect(mockAddMember).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(202);
    });

    describe("binding the code to the sign-in attempt", () => {
      const { ClientAuthError, ServerError } =
        jest.requireActual<typeof import("@azure/msal-node")>("@azure/msal-node");
      let transaction: { commit: jest.Mock; rollback: jest.Mock };

      beforeEach(() => {
        transaction = { commit: jest.fn(), rollback: jest.fn() };
        (sequelize.transaction as jest.Mock).mockResolvedValueOnce(transaction as never);
      });

      it("redeems the code with the PKCE verifier and the nonce", async () => {
        mockGetByEmail.mockResolvedValue(ssoUser());
        mockOrganizations.mockResolvedValueOnce([GLOBEX]);
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(mockAcquireTokenByCode).toHaveBeenCalledWith({
          code: "code",
          scopes: ["openid", "profile", "email", "User.Read"],
          redirectUri: "http://localhost",
          codeVerifier: VERIFIER,
          nonce: NONCE,
        });
        expect(res.status).toHaveBeenCalledWith(202);
      });

      it.each([
        ["missing", undefined],
        ["not a string", 12345],
        ["too short", "a".repeat(42)],
        ["too long", "a".repeat(129)],
        ["outside the PKCE alphabet", `${"a".repeat(42)}+`],
      ])("returns 400 when the code verifier is %s", async (_label, codeVerifier) => {
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq({ codeVerifier }), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({ data: "A valid PKCE code verifier is required" }),
        );
        expect(mockAcquireTokenByCode).not.toHaveBeenCalled();
        expect(transaction.rollback).toHaveBeenCalled();
      });

      it.each([
        ["missing", undefined],
        ["not a string", { $ne: "" }],
        ["empty", ""],
        ["outside the allowed characters", "nonce with spaces in it!"],
      ])("returns 400 when the nonce is %s", async (_label, nonce) => {
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq({ nonce }), res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({ data: "A valid sign-in nonce is required" }),
        );
        expect(mockAcquireTokenByCode).not.toHaveBeenCalled();
      });

      it("returns 401 when msal reports a nonce mismatch", async () => {
        mockAcquireTokenByCode.mockRejectedValueOnce(new ClientAuthError("nonce_mismatch"));
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({
            data: "The Microsoft sign-in response does not match this sign-in attempt",
          }),
        );
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(generateUserTokens).not.toHaveBeenCalled();
        expect(transaction.rollback).toHaveBeenCalled();
      });

      it.each([
        [
          "another value",
          { roles: ["Reviewer"], nonce: "someone-elses-nonce-value-0123456789abcdefg" },
        ],
        ["no nonce", { roles: ["Reviewer"] }],
      ])("returns 401 when the id token carries %s", async (_label, idTokenClaims) => {
        mockAcquireTokenByCode.mockResolvedValueOnce({ accessToken: "graph-token", idTokenClaims });
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(generateUserTokens).not.toHaveBeenCalled();
      });

      it("returns 401 when Microsoft rejects the code (wrong verifier), logging the diagnosis only", async () => {
        mockAcquireTokenByCode.mockRejectedValueOnce(
          new ServerError(
            "invalid_grant",
            "corr-123",
            "AADSTS501481: The Code_Verifier does not match the code_challenge.",
            "bad_verifier",
            "501481",
            400,
          ),
        );
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({ data: "Failed to acquire token from Microsoft" }),
        );
        expect(generateUserTokens).not.toHaveBeenCalled();

        const structured = (logStructured as jest.Mock).mock.calls
          .map(([, description]) => String(description))
          .find((description) => description.includes("refused the authorization code"));
        expect(structured).toBeDefined();
        const logged = [
          structured!,
          JSON.stringify((logger.error as jest.Mock).mock.calls.map((call) => call.slice(1))),
        ];
        for (const text of logged) {
          for (const expected of ["invalid_grant", "corr-123", "AADSTS501481", "bad_verifier"]) {
            expect(text).toContain(expected);
          }
          // The request's own values never reach the log.
          for (const forbidden of [VERIFIER, NONCE, '"code"', "graph-token", '"s"']) {
            expect(text).not.toContain(forbidden);
          }
        }
      });

      it("still returns 500 for an unexpected redemption error", async () => {
        mockAcquireTokenByCode.mockRejectedValueOnce(new Error("boom"));
        const res = createRes();
        await loginUserWithMicrosoft(ssoReq(), res);
        expect(res.status).toHaveBeenCalledWith(500);
      });
    });
  });

  describe("refreshAccessToken", () => {
    it("should return 400 when refresh token is missing", async () => {
      const req = createReq({ cookies: {} });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 200 with new token and the session's organization", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ role_id: 1 })) as any);
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(mockGetById).toHaveBeenCalledWith(1, null, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { token: "token", organizationId: 1 } }),
      );
    });
    it("should answer organizationId null for a legacy token without the claim", async () => {
      const { getRefreshTokenPayload } = require("../../utils/jwt.utils");
      (getRefreshTokenPayload as jest.Mock).mockReturnValueOnce({
        id: 1,
        email: "a@b.com",
        roleName: "SuperAdmin",
        expire: Date.now() + 10000,
      });
      mockIsSuperAdmin.mockResolvedValueOnce(true);
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { token: "token", organizationId: null } }),
      );
    });
    it("should mint the current role, not the one in the old token", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ role_id: 3 })) as any);
      (getRoleNameById as jest.Mock).mockResolvedValueOnce("Editor" as never);
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Editor", organizationId: 1 }),
        res,
        "family-1",
      );
    });
    it("should revoke the family and return 401 once the user is removed from the organization", async () => {
      mockGetById.mockResolvedValue(undefined as any);
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(revokeTokenFamily).toHaveBeenCalledWith("family-1");
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should return 500 on error", async () => {
      const { getRefreshTokenPayload } = require("../../utils/jwt.utils");
      (getRefreshTokenPayload as jest.Mock).mockImplementationOnce(() => {
        throw new Error("boom");
      });
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
    it("should return 401 when the refresh token is unknown", async () => {
      const { findRefreshToken } = require("../../utils/refreshToken.utils");
      (findRefreshToken as jest.Mock).mockResolvedValueOnce(null);
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
    });
    it("should revoke the family and return 401 on token reuse", async () => {
      const { findRefreshToken, revokeTokenFamily } = require("../../utils/refreshToken.utils");
      (findRefreshToken as jest.Mock).mockResolvedValueOnce({
        id: 1,
        user_id: 1,
        organization_id: 1,
        token_hash: "hash",
        family_id: "family-1",
        expires_at: new Date(Date.now() + 10000),
        revoked_at: new Date(),
      });
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await refreshAccessToken(req, res);
      expect(revokeTokenFamily).toHaveBeenCalledWith("family-1");
      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  describe("logoutUser", () => {
    it("should revoke the token, clear the cookie and return 200", async () => {
      const { revokeRefreshTokenByHash } = require("../../utils/refreshToken.utils");
      const req = createReq({ cookies: { refresh_token: "valid" } });
      const res = createRes();
      await logoutUser(req, res);
      expect(revokeRefreshTokenByHash).toHaveBeenCalledWith("hash");
      expect(res.clearCookie).toHaveBeenCalledWith(
        "refresh_token",
        expect.objectContaining({ path: "/api/users" }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 200 even without a refresh cookie", async () => {
      const req = createReq({ cookies: {} });
      const res = createRes();
      await logoutUser(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("ChangePassword", () => {
    it("should return 404 when user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ body: { id: 1, currentPassword: "old", newPassword: "new" } });
      const res = createRes();
      await ChangePassword(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 202 on success", async () => {
      const u = mockUser(buildUser({ password_hash: "old" }));
      mockGetById.mockResolvedValue(u as any);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ body: { id: 1, currentPassword: "old", newPassword: "new" } });
      const res = createRes();
      await ChangePassword(req, res);
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it.each([
      ["no current password", "old", undefined],
      ["an empty current password", "old", ""],
      ["a current password that is not a string", "old", 12345678],
      ["an account without a password", null, "old"],
    ])("should return 400 and write nothing with %s", async (_name, hash, currentPassword) => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ password_hash: hash as string })) as any);
      const resetMock = resetPasswordQuery as jest.MockedFunction<typeof resetPasswordQuery>;
      resetMock.mockClear();
      resetMock.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ body: { id: 1, currentPassword, newPassword: "new" } });
      const res = createRes();
      await ChangePassword(req, res);
      expect(resetMock).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: { id: 1, currentPassword: "old", newPassword: "new" } });
      const res = createRes();
      await ChangePassword(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("confirmMfaSetup", () => {
    it("should refuse, without a session, when MFA is already enabled", async () => {
      (confirmForcedMfaSetup as jest.Mock).mockResolvedValue({
        status: "already_enabled",
      } as never);
      (generateUserTokens as jest.Mock).mockClear();
      const req = createReq({ body: { mfaSetupToken: "t", code: "123456" } });
      const res = createRes();
      await confirmMfaSetup(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(generateUserTokens).not.toHaveBeenCalled();
    });
  });

  describe("updateUserRole", () => {
    it("should return 403 when assigning SuperAdmin", async () => {
      const req = createReq({ params: { id: "1" }, body: { newRoleId: 5 } });
      const res = createRes();
      await updateUserRole(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should return 404 when user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "99" }, body: { newRoleId: 2 } });
      const res = createRes();
      await updateUserRole(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 202 on success", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser({ role_id: 2 })) as any);
      mockUpdate.mockResolvedValue(mockUser(buildUser()) as any);
      const req = createReq({ params: { id: "1" }, body: { newRoleId: 3 } });
      const res = createRes();
      await updateUserRole(req, res);
      expect(res.status).toHaveBeenCalledWith(202);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" }, body: { newRoleId: 2 } });
      const res = createRes();
      await updateUserRole(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUserProfilePhoto", () => {
    // Another organization's user and a missing one answer alike (no id oracle).
    it.each([
      ["another organization's user", mockUser(buildUser({ id: 2 }))],
      ["a missing user", null],
    ])("should return 404 for %s", async (_label, user) => {
      mockGetById.mockImplementation(memberOf(99, user));
      const req = createReq({ params: { id: "2" } });
      const res = createRes();
      await getUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 200 when photo exists", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      const mockPhoto = getUserProfilePhotoQuery as jest.MockedFunction<
        typeof getUserProfilePhotoQuery
      >;
      mockPhoto.mockResolvedValue("photo-data" as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 200 when no photo exists", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      const mockPhoto = getUserProfilePhotoQuery as jest.MockedFunction<
        typeof getUserProfilePhotoQuery
      >;
      mockPhoto.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("deleteUserProfilePhoto", () => {
    // Another organization's user and a missing one answer alike (no id oracle).
    it.each([
      ["another organization's user", mockUser(buildUser({ id: 2 }))],
      ["a missing user", null],
    ])("should return 404 for %s", async (_label, user) => {
      mockGetById.mockImplementation(memberOf(99, user));
      const req = createReq({ params: { id: "2" } });
      const res = createRes();
      await deleteUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 200 when photo is deleted", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      const mockDelPhoto = deleteUserProfilePhotoQuery as jest.MockedFunction<
        typeof deleteUserProfilePhotoQuery
      >;
      mockDelPhoto.mockResolvedValue(true as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 500 when deletion fails", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      const mockDelPhoto = deleteUserProfilePhotoQuery as jest.MockedFunction<
        typeof deleteUserProfilePhotoQuery
      >;
      mockDelPhoto.mockResolvedValue(false as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteUserProfilePhoto(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getPreferencesForCurrentUser", () => {
    const mockPreferences = {
      toJSON: () => ({
        id: 1,
        user_id: 1,
        date_format: "MM-DD-YYYY",
        language: "de",
        parallel_agents: true,
      }),
    };

    it("should return stored preferences for the current user", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(mockPreferences as any);
      const req = createReq();
      const res = createRes();
      await getPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date_format: "MM-DD-YYYY",
            language: "de",
            parallel_agents: true,
          }),
        }),
      );
    });

    it("should return defaults when no preferences row exists", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);
      const req = createReq();
      const res = createRes();
      await getPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date_format: "DD-MM-YYYY",
            language: "en",
            theme: "light",
            parallel_agents: false,
          }),
        }),
      );
    });

    it("should return 404 when the user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq();
      const res = createRes();
      await getPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 500 on query error", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("patchPreferencesForCurrentUser", () => {
    const savedPreferences = {
      toJSON: () => ({
        id: 1,
        user_id: 1,
        date_format: "MM-DD-YYYY",
        language: "de",
      }),
    };

    it("should persist valid date_format and language on an existing row", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue({
        user_id: 1,
        date_format: "DD-MM-YYYY",
        language: "en",
      } as any);
      mockUpdatePreferences.mockResolvedValue(savedPreferences as any);

      const req = createReq({ body: { date_format: "MM-DD-YYYY", language: "de" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(mockUpdatePreferences).toHaveBeenCalledTimes(1);
      expect(mockCreatePreferences).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date_format: "MM-DD-YYYY",
            language: "de",
          }),
        }),
      );
    });

    it("should upsert when no preferences row exists", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);
      mockCreatePreferences.mockResolvedValue(savedPreferences as any);

      const req = createReq({ body: { date_format: "MM-DD-YYYY", language: "de" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(mockCreatePreferences).toHaveBeenCalledTimes(1);
      expect(mockUpdatePreferences).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date_format: "MM-DD-YYYY",
            language: "de",
            user_id: 1,
          }),
        }),
      );
    });

    it("should ignore body user_id and write the authenticated user", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);
      mockCreatePreferences.mockResolvedValue(savedPreferences as any);

      const req = createReq({
        userId: 1,
        body: { user_id: 999, date_format: "DD-MM-YYYY", language: "en" },
      });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(mockCreatePreferences).toHaveBeenCalledTimes(1);
      const createdArg = mockCreatePreferences.mock.calls[0][0] as { user_id: number };
      expect(createdArg.user_id).toBe(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 400 for an unknown date_format", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);

      const req = createReq({ body: { date_format: "YYYY-MM-DD" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockCreatePreferences).not.toHaveBeenCalled();
    });

    it("should return 400 for an unknown language", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);

      const req = createReq({ body: { language: "en-US" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockCreatePreferences).not.toHaveBeenCalled();
    });

    it("should return 400 when the body has neither date_format, language, nor parallel_agents", async () => {
      const req = createReq({ body: {} });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockGetById).not.toHaveBeenCalled();
    });

    it("should persist parallel_agents on an existing row when it is the only field", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue({
        user_id: 1,
        date_format: "DD-MM-YYYY",
        language: "en",
        parallel_agents: false,
      } as any);
      mockUpdatePreferences.mockResolvedValue({} as any);

      const req = createReq({ body: { parallel_agents: true } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(mockUpdatePreferences).toHaveBeenCalledTimes(1);
      const updated = mockUpdatePreferences.mock.calls[0][1] as { parallel_agents?: boolean };
      expect(updated.parallel_agents).toBe(true);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ parallel_agents: true }),
        }),
      );
    });

    it("should persist parallel_agents when creating a preferences row", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);
      mockCreatePreferences.mockResolvedValue({} as any);

      const req = createReq({ body: { parallel_agents: false } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(mockCreatePreferences).toHaveBeenCalledTimes(1);
      const created = mockCreatePreferences.mock.calls[0][0] as { parallel_agents?: boolean };
      expect(created.parallel_agents).toBe(false);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ parallel_agents: false }),
        }),
      );
    });

    it("should return 400 when parallel_agents is not a boolean", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockResolvedValue(null as any);

      const req = createReq({ body: { parallel_agents: "yes" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockCreatePreferences).not.toHaveBeenCalled();
    });

    it("should return 404 when the user is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ body: { date_format: "DD-MM-YYYY" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 500 on query error", async () => {
      mockGetById.mockResolvedValue(mockUser(buildUser()) as any);
      mockGetPreferences.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: { date_format: "DD-MM-YYYY" } });
      const res = createRes();
      await patchPreferencesForCurrentUser(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("loginUserWithOidc", () => {
    const oidcBody = {
      code: "auth-code",
      state: "s".repeat(43),
      iss: "https://acme.okta.com/oauth2/default",
      organizationId: 2,
      redirectUri: "http://localhost/auth/oidc/callback",
      codeVerifier: "v".repeat(43),
      nonce: "n".repeat(43),
    };
    beforeEach(() => {
      mockLoginWithOidc.mockReset();
    });

    it("signs in with 202, passing every field and iss through", async () => {
      mockLoginWithOidc.mockImplementation(async (_p: any, issue: any) => {
        const accessToken = await issue({ userId: 1 }, "sign-in-transaction");
        return { status: "logged_in", email: "a@b.com", accessToken, electedSuperAdmin: false };
      });
      const res = createRes();
      await loginUserWithOidc(createReq({ body: oidcBody }), res);
      expect(mockLoginWithOidc).toHaveBeenCalledWith(oidcBody, expect.any(Function));
      expect(generateUserTokens).toHaveBeenCalledWith(
        { userId: 1 },
        res,
        undefined,
        "sign-in-transaction",
      );
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({
        message: "Accepted",
        data: { token: "token", isSuperAdmin: false },
      });
    });

    it("returns 404 when SSO is off", async () => {
      (isSSOFeatureEnabled as jest.Mock).mockReturnValueOnce(false);
      const res = createRes();
      await loginUserWithOidc(createReq({ body: oidcBody }), res);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockLoginWithOidc).not.toHaveBeenCalled();
    });

    it.each([
      ["missing_code", 400],
      ["missing_organization_id", 400],
      ["missing_redirect_uri", 400],
      ["invalid_code_verifier", 400],
      ["invalid_nonce", 400],
      ["invalid_state", 400],
      ["not_configured", 404],
      ["token_acquisition_failed", 401],
      ["token_validation_failed", 401],
      ["no_email", 401],
      ["email_not_verified", 401],
      ["account_not_linked", 401],
      ["membership_refused", 403],
    ])("maps %s to %i with a message", async (status, code) => {
      mockLoginWithOidc.mockResolvedValue({ status });
      const res = createRes();
      await loginUserWithOidc(createReq({ body: oidcBody }), res);
      expect(res.status).toHaveBeenCalledWith(code);
      const body = res.json.mock.calls[0][0];
      expect(typeof body.data).toBe("string");
      expect(body.data.length).toBeGreaterThan(0);
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it("returns 500 on an unexpected error, without leaking the code", async () => {
      mockLoginWithOidc.mockRejectedValue(new Error("boom-internal-detail"));
      const res = createRes();
      await loginUserWithOidc(createReq({ body: oidcBody }), res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("boom-internal-detail");
    });
  });

  describe("loginUserWithMicrosoft super admin identity", () => {
    it("maps super_admin_identity_mismatch to 401", async () => {
      const spy = jest
        .spyOn(require("../../services/userAuth.service"), "loginWithMicrosoft")
        .mockResolvedValue({ status: "super_admin_identity_mismatch" } as never);
      const res = createRes();
      await loginUserWithMicrosoft(createReq({ body: { code: "c" } }), res);
      expect(res.status).toHaveBeenCalledWith(401);
      spy.mockRestore();
    });
    it("does not leak the error message on a 500", async () => {
      const spy = jest
        .spyOn(require("../../services/userAuth.service"), "loginWithMicrosoft")
        .mockRejectedValue(new Error("ms-internal-detail") as never);
      const res = createRes();
      await loginUserWithMicrosoft(createReq({ body: { code: "c" } }), res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain("ms-internal-detail");
      spy.mockRestore();
    });
  });
  describe("verifyLoginMfa", () => {
    it("should issue a pure super admin's session after a valid code", async () => {
      mockVerifyMfaLogin.mockResolvedValueOnce({
        status: "ok",
        user: mockUser(buildUser()) as any,
      });
      mockOrganizations.mockResolvedValue([]);
      mockIsSuperAdmin.mockResolvedValueOnce(true);
      const req = createReq({ body: { mfaToken: "t", code: "123456" } });
      const res = createRes();
      await verifyLoginMfa(req, res);
      expect(generateUserTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "SuperAdmin", organizationId: null }),
        res,
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { token: "token", isSuperAdmin: true } }),
      );
    });
    it("should refuse a user with no organization and no super_admins row", async () => {
      mockVerifyMfaLogin.mockResolvedValueOnce({
        status: "ok",
        user: mockUser(buildUser()) as any,
      });
      mockOrganizations.mockResolvedValue([]);
      const req = createReq({ body: { mfaToken: "t", code: "123456" } });
      const res = createRes();
      await verifyLoginMfa(req, res);
      expect(generateUserTokens).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });
});
