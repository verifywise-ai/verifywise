/**
 * Account, membership and role rules of the OpenID Connect sign-in, and the
 * super admin identity rule of the Microsoft sign-in. Every query is mocked;
 * the end-to-end flow against a real provider and database is in
 * tests/integration/sso-oidc-login.test.ts.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { UniqueConstraintError } from "sequelize";

jest.mock("../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn(async () => [[], 0]) },
}));
jest.mock("../../utils/user.utils", () => ({
  createNewUserQuery: jest.fn(),
  getUserByEmailQuery: jest.fn(),
  getUserByIdQuery: jest.fn(),
  getUserBySsoIdentityQuery: jest.fn(),
  isLastAdminQuery: jest.fn(),
  resetPasswordQuery: jest.fn(),
  updateUserByIdQuery: jest.fn(),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  addOrganizationMemberQuery: jest.fn(),
  getUserOrganizationsQuery: jest.fn(),
  updateOrganizationMemberRoleQuery: jest.fn(),
}));
jest.mock("../../utils/invitation.utils", () => ({
  getPendingInvitationQuery: jest.fn(),
  markInvitationAcceptedQuery: jest.fn(),
}));
jest.mock("../../utils/ssoConfig.utils", () => ({
  getAzureADConfigForLoginQuery: jest.fn(),
  getOidcConfigForLoginQuery: jest.fn(),
  MASKED_SECRET: "********",
}));
jest.mock("../../utils/superAdmin.utils", () => ({ isUserSuperAdmin: jest.fn() }));
jest.mock("../../utils/roleMap", () => ({ getRoleNameById: jest.fn() }));
jest.mock("../../utils/jwt.utils", () => ({
  getRefreshTokenPayload: jest.fn(),
  getTokenPayload: jest.fn(),
}));
jest.mock("../../utils/refreshToken.utils", () => ({
  findRefreshToken: jest.fn(),
  revokeAllUserTokens: jest.fn(),
  revokeRefreshTokenByHash: jest.fn(),
  revokeTokenFamily: jest.fn(),
}));
jest.mock("../../utils/oneTimeToken.utils", () => ({
  consumeOneTimeToken: jest.fn(),
  revokeUnconsumedOneTimeTokens: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({ logEvent: jest.fn(async () => undefined) }));
jest.mock("../../domain.layer/models/user/user.model", () => ({
  UserModel: Object.assign(jest.fn(), {
    createNewUser: jest.fn(
      async (
        name: string,
        surname: string,
        email: string,
        _password: string | null,
        sso_provider?: string,
        sso_user_id?: string,
        sso_issuer?: string,
      ) => ({
        name,
        surname,
        email,
        sso_provider,
        sso_user_id,
        sso_issuer,
        validateUserData: async () => undefined,
      }),
    ),
  }),
}));
jest.mock("../oidc.service", () => {
  class OidcError extends Error {
    constructor(
      readonly code: string,
      readonly reason?: string,
    ) {
      super(code);
      this.name = "OidcError";
    }
  }
  return { OidcError, redeemOidcCode: jest.fn() };
});
const mockAcquireTokenByCode = jest.fn<(request: Record<string, unknown>) => Promise<unknown>>();
jest.mock("@azure/msal-node", () => ({
  ...(jest.requireActual("@azure/msal-node") as object),
  ConfidentialClientApplication: jest.fn().mockImplementation(() => ({
    acquireTokenByCode: (request: Record<string, unknown>) => mockAcquireTokenByCode(request),
  })),
}));

import { loginWithMicrosoft, loginWithOidc, oidcProfile } from "../userAuth.service";
import { OidcError, redeemOidcCode } from "../oidc.service";
import { sequelize } from "../../database/db";
import {
  createNewUserQuery,
  getUserByEmailQuery,
  getUserBySsoIdentityQuery,
  isLastAdminQuery,
  updateUserByIdQuery,
} from "../../utils/user.utils";
import {
  addOrganizationMemberQuery,
  getUserOrganizationsQuery,
  updateOrganizationMemberRoleQuery,
} from "../../utils/organizationMember.utils";
import {
  getPendingInvitationQuery,
  markInvitationAcceptedQuery,
} from "../../utils/invitation.utils";
import {
  getAzureADConfigForLoginQuery,
  getOidcConfigForLoginQuery,
} from "../../utils/ssoConfig.utils";
import { isUserSuperAdmin } from "../../utils/superAdmin.utils";
import { logStructured } from "../../utils/logger/fileLogger";
import { UserModel } from "../../domain.layer/models/user/user.model";

const m = <T>(fn: T) => fn as unknown as jest.Mock<(...args: any[]) => any>;

const ISSUER = "https://acme.okta.com/oauth2/default";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const NONCE = "n0nce-0f-th1s-s1gn-1n-attempt_abcdefghijklm";
const STATE = "st4te-0f-th1s-s1gn-1n-attempt_abcdefghijklm";
const ORG = 2;

const CONFIG = {
  issuer_url: ISSUER,
  client_id: "client",
  client_secret: "secret",
  default_role: "Editor",
  role_mappings: [
    { group: "vw-admins", role: "Admin" },
    { group: "vw-editors", role: "Editor" },
  ],
};

const identity = (overrides: Record<string, unknown> = {}) => ({
  issuer: ISSUER,
  sub: "okta-sub-1",
  email: "ada@example.com",
  emailVerified: true,
  givenName: "Ada",
  familyName: "Lovelace",
  groups: [] as string[],
  ...overrides,
});

const params = (overrides: Record<string, unknown> = {}) => ({
  code: "code",
  state: STATE,
  organizationId: ORG,
  redirectUri: "http://localhost:5173/auth/oidc/callback",
  codeVerifier: VERIFIER,
  nonce: NONCE,
  ...overrides,
});

const oidcUser = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  email: "ada@example.com",
  password_hash: null,
  sso_provider: "OIDC",
  sso_issuer: ISSUER,
  sso_user_id: "okta-sub-1",
  ...overrides,
});

const membership = (role_id: number, role_name: string, organization_id = ORG) => ({
  organization_id,
  organization_name: `Org ${organization_id}`,
  role_id,
  role_name,
});

const pending = (expiresInMs: number, role_id = 2) => ({
  id: 41,
  role_id,
  expires_at_ms: Date.now() + expiresInMs,
});

let transaction: { commit: jest.Mock; rollback: jest.Mock };
const issueTokens = jest.fn(async (_session: Record<string, unknown>) => "access-token");

beforeEach(() => {
  jest.clearAllMocks();
  transaction = { commit: jest.fn(), rollback: jest.fn() };
  m(sequelize.transaction).mockResolvedValue(transaction);
  m(getOidcConfigForLoginQuery).mockResolvedValue(CONFIG);
  m(redeemOidcCode).mockResolvedValue(identity());
  m(getUserBySsoIdentityQuery).mockResolvedValue(null);
  m(getUserByEmailQuery).mockResolvedValue(null);
  m(getUserOrganizationsQuery).mockResolvedValue([]);
  m(getPendingInvitationQuery).mockResolvedValue(null);
  m(markInvitationAcceptedQuery).mockResolvedValue(1);
  m(isUserSuperAdmin).mockResolvedValue(false);
  m(isLastAdminQuery).mockResolvedValue(false);
  m(createNewUserQuery).mockImplementation(async (user: Record<string, unknown>) => ({
    ...user,
    id: 9,
  }));
});

const warnings = () =>
  m(logStructured)
    .mock.calls.filter(([level]) => level === "warn")
    .map(([, message]) => message);

describe("loginWithOidc", () => {
  describe("input", () => {
    it.each([
      [{ code: undefined }, "missing_code"],
      [{ organizationId: undefined }, "missing_organization_id"],
      [{ redirectUri: undefined }, "missing_redirect_uri"],
      [{ codeVerifier: "short" }, "invalid_code_verifier"],
      [{ nonce: 42 }, "invalid_nonce"],
      [{ state: "bad state!" }, "invalid_state"],
      [{ state: undefined }, "invalid_state"],
    ])("refuses %p with %s before any provider call", async (overrides, status) => {
      const result = await loginWithOidc(params(overrides), issueTokens);
      expect(result).toEqual({ status });
      expect(redeemOidcCode).not.toHaveBeenCalled();
    });

    it("answers not_configured when the organization has no enabled OIDC row", async () => {
      m(getOidcConfigForLoginQuery).mockResolvedValue(null);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status: "not_configured" });
      expect(redeemOidcCode).not.toHaveBeenCalled();
    });

    it("forwards the callback's iss to the redemption", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      await loginWithOidc(params({ iss: ISSUER }), issueTokens);
      expect(redeemOidcCode).toHaveBeenCalledWith(
        CONFIG,
        expect.objectContaining({ iss: ISSUER, state: STATE, nonce: NONCE }),
      );
    });

    it("refuses an iss that is not a URL without redeeming the code", async () => {
      const result = await loginWithOidc(params({ iss: "not a url" }), issueTokens);
      expect(result).toEqual({ status: "token_acquisition_failed" });
      expect(redeemOidcCode).not.toHaveBeenCalled();
    });
  });

  describe("provider errors", () => {
    it.each([
      ["discovery_failed", "token_acquisition_failed"],
      ["issuer_mismatch", "token_acquisition_failed"],
      ["token_acquisition_failed", "token_acquisition_failed"],
      ["token_validation_failed", "token_validation_failed"],
      ["no_email", "no_email"],
      ["email_not_verified", "email_not_verified"],
    ])("maps OidcError %s to %s", async (code, status) => {
      m(redeemOidcCode).mockRejectedValue(new OidcError(code as never));
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status });
      expect(issueTokens).not.toHaveBeenCalled();
    });
  });

  describe("account rules", () => {
    it("signs in the member matched by (issuer, sub)", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({
        status: "logged_in",
        accessToken: "access-token",
        email: "ada@example.com",
        electedSuperAdmin: false,
      });
      expect(getUserBySsoIdentityQuery).toHaveBeenCalledWith(ISSUER, "okta-sub-1", transaction);
      expect(issueTokens).toHaveBeenCalledWith(
        {
          id: 7,
          email: "ada@example.com",
          roleName: "Editor",
          organizationId: ORG,
        },
        transaction,
      );
      expect(transaction.commit).toHaveBeenCalled();
      expect(createNewUserQuery).not.toHaveBeenCalled();
      expect(updateOrganizationMemberRoleQuery).not.toHaveBeenCalled();
      expect(updateUserByIdQuery).toHaveBeenCalledWith(7, { last_login: expect.any(Date) });
    });

    it("keeps the stored email when the provider sends another one, and logs it", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ email: "ada.new@example.com" }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in", email: "ada@example.com" });
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ email: "ada@example.com" }),
        transaction,
      );
      expect(updateUserByIdQuery).not.toHaveBeenCalledWith(
        7,
        expect.objectContaining({ email: expect.anything() }),
      );
      expect(warnings()).toEqual([expect.stringContaining("email")]);
    });

    it("creates an SSO-only account with the default role for a new email", async () => {
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in", email: "ada@example.com" });
      expect(UserModel.createNewUser).toHaveBeenCalledWith(
        "Ada",
        "Lovelace",
        "ada@example.com",
        null,
        "OIDC",
        "okta-sub-1",
        ISSUER,
      );
      expect(createNewUserQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          sso_provider: "OIDC",
          sso_issuer: ISSUER,
          sso_user_id: "okta-sub-1",
        }),
        { organizationId: ORG, roleId: 3 },
        transaction,
      );
      expect(markInvitationAcceptedQuery).not.toHaveBeenCalled();
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Editor" }),
        transaction,
      );
    });

    it("gives a new account its mapped role when a group matches", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-admins"] }));
      m(getUserOrganizationsQuery).mockResolvedValue([membership(1, "Admin")]);
      await loginWithOidc(params(), issueTokens);
      expect(createNewUserQuery).toHaveBeenCalledWith(
        expect.anything(),
        { organizationId: ORG, roleId: 1 },
        transaction,
      );
    });

    it("creates a new account with the invited role and accepts the invitation", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-admins"] }));
      m(getPendingInvitationQuery).mockResolvedValue(pending(60_000, 2));
      m(getUserOrganizationsQuery).mockResolvedValue([membership(2, "Reviewer")]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in" });
      expect(markInvitationAcceptedQuery).toHaveBeenCalledWith(
        ORG,
        expect.objectContaining({ id: 41, roleId: 2 }),
        transaction,
      );
      expect(createNewUserQuery).toHaveBeenCalledWith(
        expect.anything(),
        { organizationId: ORG, roleId: 2 },
        transaction,
      );
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Reviewer" }),
        transaction,
      );
    });

    it.each([
      ["a password account", { password_hash: "hash", sso_provider: null, sso_user_id: null }],
      ["a Microsoft account", { sso_provider: "AzureAD", sso_user_id: "ms-1", sso_issuer: null }],
      ["an OIDC account with another sub", { sso_user_id: "okta-sub-2" }],
      ["an OIDC account of another issuer", { sso_issuer: "https://other.okta.com" }],
    ])("refuses the email of %s with account_not_linked", async (_label, overrides) => {
      m(getUserByEmailQuery).mockResolvedValue(oidcUser(overrides));
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status: "account_not_linked" });
      expect(warnings()).toEqual([expect.stringMatching(/refused for organization 2/)]);
      expect(createNewUserQuery).not.toHaveBeenCalled();
      expect(addOrganizationMemberQuery).not.toHaveBeenCalled();
      expect(issueTokens).not.toHaveBeenCalled();
      expect(transaction.rollback).toHaveBeenCalled();
    });

    it("refuses a matched account that is not a member and has no invitation", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor", 5)]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status: "membership_refused" });
      expect(warnings()).toEqual([
        expect.stringMatching(/refused for user 7: not a member of organization 2/),
      ]);
      expect(addOrganizationMemberQuery).not.toHaveBeenCalled();
      expect(issueTokens).not.toHaveBeenCalled();
      expect(transaction.rollback).toHaveBeenCalled();
    });

    it("refuses a matched non-member whose invitation has expired", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor", 5)]);
      m(getPendingInvitationQuery).mockResolvedValue(pending(-1));
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status: "membership_refused" });
      expect(markInvitationAcceptedQuery).not.toHaveBeenCalled();
    });

    it("joins a matched non-member through a valid invitation, with the invited role", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-admins"] }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery)
        .mockResolvedValueOnce([membership(3, "Editor", 5)])
        .mockResolvedValueOnce([membership(3, "Editor", 5), membership(2, "Reviewer")]);
      m(getPendingInvitationQuery).mockResolvedValue(pending(60_000, 2));
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in" });
      expect(addOrganizationMemberQuery).toHaveBeenCalledWith(ORG, 7, 2, transaction);
      // The invited role on this sign-in, not the mapped Admin.
      expect(updateOrganizationMemberRoleQuery).not.toHaveBeenCalled();
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Reviewer" }),
        transaction,
      );
    });

    it("signs in a matched member who is a super admin, flagged as elected", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(1, "Admin")]);
      m(isUserSuperAdmin).mockResolvedValue(true);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in", electedSuperAdmin: true });
    });

    it("signs in the account a concurrent sign-in created first", async () => {
      // The other sign-in committed the same identity between the lookup
      // and this insert: the insert hits the unique index, and the identity
      // lookup then finds the other one's account and membership.
      m(getUserBySsoIdentityQuery).mockResolvedValueOnce(null).mockResolvedValueOnce(oidcUser());
      m(createNewUserQuery).mockRejectedValue(new UniqueConstraintError({}));
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in", email: "ada@example.com" });
      expect(issueTokens).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), transaction);
      expect(sequelize.query).toHaveBeenCalledWith(
        expect.stringMatching(/^ROLLBACK TO SAVEPOINT /),
        expect.objectContaining({ transaction }),
      );
    });

    it("refuses when a concurrent insert of the email belongs to another identity", async () => {
      m(createNewUserQuery).mockRejectedValue(new UniqueConstraintError({}));
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toEqual({ status: "account_not_linked" });
      expect(warnings()).toEqual([expect.stringMatching(/concurrent sign-in .* another identity/)]);
      expect(issueTokens).not.toHaveBeenCalled();
    });

    it("does not roll back, or mask the error, when something throws after the commit", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      m(isUserSuperAdmin).mockRejectedValue(new Error("read failed after commit"));
      transaction.rollback.mockRejectedValue(new Error("Transaction cannot be rolled back"));
      await expect(loginWithOidc(params(), issueTokens)).rejects.toThrow(
        "read failed after commit",
      );
      expect(transaction.commit).toHaveBeenCalledTimes(1);
      expect(transaction.rollback).not.toHaveBeenCalled();
    });

    it("keeps the original error when the rollback itself fails before the commit", async () => {
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockRejectedValue(new Error("read failed"));
      transaction.rollback.mockRejectedValue(new Error("rollback failed"));
      await expect(loginWithOidc(params(), issueTokens)).rejects.toThrow("read failed");
    });
  });

  describe("roles", () => {
    it("updates the member's role to the mapped role", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-editors", "vw-admins"] }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
      await loginWithOidc(params(), issueTokens);
      expect(updateOrganizationMemberRoleQuery).toHaveBeenCalledWith(ORG, 7, 1, transaction);
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Admin" }),
        transaction,
      );
    });

    it("never demotes the last Admin: keeps the role and logs a warning", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-editors"] }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(1, "Admin")]);
      m(isLastAdminQuery).mockResolvedValue(true);
      const result = await loginWithOidc(params(), issueTokens);
      expect(result).toMatchObject({ status: "logged_in" });
      expect(isLastAdminQuery).toHaveBeenCalledWith(ORG, 7, transaction);
      expect(updateOrganizationMemberRoleQuery).not.toHaveBeenCalled();
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Admin" }),
        transaction,
      );
      expect(warnings()).toEqual([expect.stringContaining("last Admin")]);
    });

    it("demotes an Admin who is not the last one", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["vw-editors"] }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(1, "Admin")]);
      await loginWithOidc(params(), issueTokens);
      expect(updateOrganizationMemberRoleQuery).toHaveBeenCalledWith(ORG, 7, 3, transaction);
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Editor" }),
        transaction,
      );
    });

    it("keeps the member's role when no group is mapped", async () => {
      m(redeemOidcCode).mockResolvedValue(identity({ groups: ["unmapped"] }));
      m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
      m(getUserOrganizationsQuery).mockResolvedValue([membership(2, "Reviewer")]);
      await loginWithOidc(params(), issueTokens);
      expect(updateOrganizationMemberRoleQuery).not.toHaveBeenCalled();
      expect(isLastAdminQuery).not.toHaveBeenCalled();
      expect(issueTokens).toHaveBeenCalledWith(
        expect.objectContaining({ roleName: "Reviewer" }),
        transaction,
      );
    });
  });
});

describe("loginWithMicrosoft super admin identity", () => {
  let fetchSpy: jest.SpiedFunction<typeof fetch>;
  const msParams = {
    code: "code",
    organizationId: ORG,
    redirectUri: "http://localhost",
    codeVerifier: VERIFIER,
    nonce: NONCE,
  };

  beforeEach(() => {
    m(getAzureADConfigForLoginQuery).mockResolvedValue({
      client_id: "c",
      tenant_id: "t",
      client_secret: "s",
    });
    mockAcquireTokenByCode.mockResolvedValue({
      accessToken: "graph-token",
      idTokenClaims: { roles: ["Admin"], nonce: NONCE },
    });
    fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ id: "ms-1", mail: "root@example.com" }),
    } as Response);
    m(getUserOrganizationsQuery).mockResolvedValue([membership(1, "Admin")]);
    m(isUserSuperAdmin).mockResolvedValue(true);
  });
  afterEach(() => fetchSpy.mockRestore());

  it("signs in a super admin member whose stored Microsoft id equals the Graph id", async () => {
    m(getUserByEmailQuery).mockResolvedValue({
      id: 3,
      email: "root@example.com",
      password_hash: null,
      sso_provider: "AzureAD",
      sso_user_id: "ms-1",
    });
    const result = await loginWithMicrosoft(msParams, issueTokens);
    expect(result).toMatchObject({ status: "logged_in", electedSuperAdmin: true });
  });

  it.each([
    ["a password account", { password_hash: "hash", sso_provider: null, sso_user_id: null }],
    ["another Microsoft id", { password_hash: null, sso_provider: "AzureAD", sso_user_id: "ms-2" }],
    [
      "an OIDC account",
      { password_hash: null, sso_provider: "OIDC", sso_user_id: "ms-1", sso_issuer: ISSUER },
    ],
  ])("refuses a super admin member with %s", async (_label, overrides) => {
    m(getUserByEmailQuery).mockResolvedValue({ id: 3, email: "root@example.com", ...overrides });
    const result = await loginWithMicrosoft(msParams, issueTokens);
    expect(result).toEqual({ status: "super_admin_identity_mismatch" });
    expect(issueTokens).not.toHaveBeenCalled();
    expect(updateOrganizationMemberRoleQuery).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalled();
  });

  it("leaves a member who is not a super admin on the email match", async () => {
    m(isUserSuperAdmin).mockResolvedValue(false);
    m(getUserByEmailQuery).mockResolvedValue({
      id: 3,
      email: "root@example.com",
      password_hash: "hash",
    });
    const result = await loginWithMicrosoft(msParams, issueTokens);
    expect(result).toMatchObject({ status: "logged_in", electedSuperAdmin: false });
  });
});

describe("loginWithOidc names of a new account", () => {
  const createdWith = () => {
    const [name, surname, email] = m(UserModel.createNewUser).mock.calls[0];
    return { name, surname, email };
  };
  const { UserModel: RealUserModel } = jest.requireActual<
    typeof import("../../domain.layer/models/user/user.model")
  >("../../domain.layer/models/user/user.model");
  const passesValidation = async (profile: { name: string; surname: string; email: string }) => {
    // The real check, on a plain object: the model needs a Sequelize
    // instance to be constructed, and validateUserData only reads fields.
    await expect(
      RealUserModel.prototype.validateUserData.call(profile as never),
    ).resolves.toBeUndefined();
  };

  beforeEach(() => {
    m(getUserOrganizationsQuery).mockResolvedValue([membership(3, "Editor")]);
  });

  it("skips a one-letter given name for the full name, and takes the surname from it", async () => {
    m(redeemOidcCode).mockResolvedValue(
      identity({ givenName: "J", familyName: undefined, name: "Jo Smith" }),
    );
    await loginWithOidc(params(), issueTokens);
    expect(createdWith()).toEqual({ name: "Jo Smith", surname: "Smith", email: "ada@example.com" });
    await passesValidation(createdWith());
  });

  it("falls through a one-letter family name to the last word of the full name", async () => {
    m(redeemOidcCode).mockResolvedValue(
      identity({ givenName: "Ada", familyName: "O", name: "Ada Obi" }),
    );
    await loginWithOidc(params(), issueTokens);
    expect(createdWith()).toMatchObject({ name: "Ada", surname: "Obi" });
    await passesValidation(createdWith());
  });

  it("replaces placeholder names with the email local part and User", async () => {
    m(redeemOidcCode).mockResolvedValue(
      identity({ givenName: "-", familyName: "-", name: ".", email: "  ada@example.com " }),
    );
    await loginWithOidc(params(), issueTokens);
    expect(createdWith()).toEqual({ name: "ada", surname: "User", email: "ada@example.com" });
    expect(getPendingInvitationQuery).toHaveBeenCalledWith(ORG, "ada@example.com", transaction);
    await passesValidation(createdWith());
  });

  it("trims names and keeps a one-word full name out of the surname", async () => {
    expect(
      oidcProfile(
        identity({ givenName: "  Ada ", familyName: " x ", name: "Ada", email: "ada@example.com" }),
      ),
    ).toEqual({ name: "Ada", surname: "User", email: "ada@example.com" });
  });

  it("produces names the real account validation accepts for every fallback", async () => {
    for (const overrides of [
      { givenName: "J", familyName: "O", name: undefined, email: "j@example.com" },
      { givenName: undefined, familyName: undefined, name: undefined },
      { givenName: " ", familyName: "-", name: "A B" },
    ]) {
      await passesValidation(oidcProfile(identity(overrides)));
    }
  });
});

describe("loginWithOidc matched account with no membership", () => {
  beforeEach(() => {
    m(getUserBySsoIdentityQuery).mockResolvedValue(oidcUser());
  });

  it("joins through a valid invitation with the invited role", async () => {
    m(getUserOrganizationsQuery)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([membership(4, "Auditor")]);
    m(getPendingInvitationQuery).mockResolvedValue(pending(60_000, 4));
    const result = await loginWithOidc(params(), issueTokens);
    expect(result).toMatchObject({ status: "logged_in" });
    expect(addOrganizationMemberQuery).toHaveBeenCalledWith(ORG, 7, 4, transaction);
    expect(issueTokens).toHaveBeenCalledWith(
      expect.objectContaining({ roleName: "Auditor" }),
      transaction,
    );
  });

  it("is refused without an invitation", async () => {
    m(getUserOrganizationsQuery).mockResolvedValue([]);
    const result = await loginWithOidc(params(), issueTokens);
    expect(result).toEqual({ status: "membership_refused" });
    expect(addOrganizationMemberQuery).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalled();
  });
});
