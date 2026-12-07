/**
 * OpenID Connect sign-in end to end: a real provider (oidc-provider on
 * loopback), the OIDC client service and the account step against the
 * database. Covers the account a first sign-in creates, a returning sign-in,
 * two sign-ins of a new person racing (two tabs) and a reused code (back
 * button).
 */
jest.setTimeout(60000);
process.env.OUTBOUND_ALLOW_LOOPBACK = "true";

import { randomBytes, randomUUID } from "node:crypto";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization } from "./helpers";
import { encryptSecret } from "../../utils/secretEncryption.utils";
import { storeRefreshToken } from "../../utils/refreshToken.utils";
import { loginWithOidc, type OidcLoginResult } from "../../services/userAuth.service";
import {
  TEST_ACCOUNT_ID,
  TEST_CLIENT_ID,
  TEST_CLIENT_SECRET,
  TEST_REDIRECT_URI,
  pkcePair,
  startOidcTestProvider,
  type OidcTestProvider,
} from "../helpers/oidcTestProvider";

const EMAIL = "ada@example.com";

let provider: OidcTestProvider;
let organizationId: number;

const random = () => randomBytes(32).toString("base64url");
const issueTokens = jest.fn(async () => "access-token");

beforeAll(async () => {
  provider = await startOidcTestProvider();
  provider.setClaims({
    email: EMAIL,
    email_verified: true,
    given_name: "Ada",
    family_name: "Lovelace",
    name: "Ada Lovelace",
    groups: ["staff"],
  });
});

afterAll(async () => {
  await provider.close();
});

beforeEach(async () => {
  await cleanupDatabase();
  organizationId = await createTestOrganization("OIDC org");
  await sequelize.query(
    `INSERT INTO sso_configurations (organization_id, provider, config_data, is_enabled, created_at, updated_at)
     VALUES (:organizationId, 'OIDC', :config, TRUE, NOW(), NOW())`,
    {
      replacements: {
        organizationId,
        config: JSON.stringify({
          issuer_url: provider.issuer,
          client_id: TEST_CLIENT_ID,
          client_secret: encryptSecret(TEST_CLIENT_SECRET),
          default_role: "Editor",
          role_mappings: [{ group: "vw-admins", role: "Admin" }],
        }),
      },
    },
  );
});

afterAll(async () => {
  await cleanupDatabase();
});

/** Runs the browser half of a sign-in: returns what the callback page would send. */
async function startSignIn() {
  const { verifier, challenge } = pkcePair();
  const state = random();
  const nonce = random();
  const code = await provider.authorize({ state, nonce, codeChallenge: challenge });
  return {
    code,
    state,
    nonce,
    codeVerifier: verifier,
    organizationId,
    redirectUri: TEST_REDIRECT_URI,
    iss: provider.issuer,
  };
}

const usersWithEmail = async () =>
  (await sequelize.query(
    `SELECT id, email, password_hash, sso_provider, sso_issuer, sso_user_id
       FROM users WHERE LOWER(email) = LOWER(:email)`,
    { replacements: { email: EMAIL }, type: QueryTypes.SELECT },
  )) as Array<Record<string, unknown>>;

const roleOf = async (userId: unknown) =>
  (
    (await sequelize.query(
      `SELECT role_id FROM organization_members WHERE user_id = :userId AND organization_id = :organizationId`,
      { replacements: { userId, organizationId }, type: QueryTypes.SELECT },
    )) as Array<{ role_id: number }>
  )[0]?.role_id;

describe("loginWithOidc against a provider and the database", () => {
  it("creates an SSO-only account with the provider identity on the first sign-in", async () => {
    const result = await loginWithOidc(await startSignIn(), issueTokens);

    expect(result).toMatchObject({ status: "logged_in", email: EMAIL });
    const users = await usersWithEmail();
    expect(users).toEqual([
      expect.objectContaining({
        password_hash: null,
        sso_provider: "OIDC",
        sso_issuer: provider.issuer,
        sso_user_id: TEST_ACCOUNT_ID,
      }),
    ]);
    expect(await roleOf(users[0].id)).toBe(3);
  });

  it("stores the refresh token of a new account inside the sign-in transaction", async () => {
    // The user row is not committed when the tokens are issued, so a refresh
    // token written outside the transaction would break its foreign key.
    const result = await loginWithOidc(await startSignIn(), async (session, transaction) => {
      await storeRefreshToken({
        userId: session.id,
        organizationId: session.organizationId,
        token: random(),
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
        transaction,
      });
      return "access-token";
    });

    expect(result).toMatchObject({ status: "logged_in", email: EMAIL });
    const [user] = await usersWithEmail();
    const tokens = (await sequelize.query(
      `SELECT user_id FROM refresh_tokens WHERE user_id = :userId`,
      { replacements: { userId: user.id }, type: QueryTypes.SELECT },
    )) as Array<{ user_id: number }>;
    expect(tokens).toHaveLength(1);
  });

  it("signs the same account in again on a second sign-in", async () => {
    const first = await loginWithOidc(await startSignIn(), issueTokens);
    const second = await loginWithOidc(await startSignIn(), issueTokens);

    expect(first).toMatchObject({ status: "logged_in" });
    expect(second).toMatchObject({ status: "logged_in", email: EMAIL });
    expect(await usersWithEmail()).toHaveLength(1);
  });

  it("creates exactly one account when two sign-ins of a new person race", async () => {
    const [a, b] = [await startSignIn(), await startSignIn()];

    const results: OidcLoginResult[] = await Promise.all([
      loginWithOidc(a, issueTokens),
      loginWithOidc(b, issueTokens),
    ]);

    expect(results.map((r) => r.status)).toEqual(["logged_in", "logged_in"]);
    const users = await usersWithEmail();
    expect(users).toHaveLength(1);
    expect(await roleOf(users[0].id)).toBe(3);
  });

  it("refuses a reused authorization code", async () => {
    const signIn = await startSignIn();
    expect(await loginWithOidc(signIn, issueTokens)).toMatchObject({ status: "logged_in" });

    const reused = await loginWithOidc(signIn, issueTokens);

    expect(reused).toEqual({ status: "token_acquisition_failed" });
    expect(await usersWithEmail()).toHaveLength(1);
  });

  it("refuses the email of a password account", async () => {
    await sequelize.query(
      `WITH created AS (
         INSERT INTO users (name, surname, email, password_hash, created_at, updated_at)
         VALUES ('Ada', 'Lovelace', :email, 'hash', NOW(), NOW()) RETURNING id
       )
       INSERT INTO organization_members (organization_id, user_id, role_id)
       SELECT :organizationId, id, 3 FROM created`,
      { replacements: { email: EMAIL, organizationId } },
    );

    const result = await loginWithOidc(await startSignIn(), issueTokens);

    expect(result).toEqual({ status: "account_not_linked" });
    expect(await usersWithEmail()).toEqual([expect.objectContaining({ sso_provider: null })]);
  });
});
