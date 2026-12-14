/**
 * Connecting and disconnecting a Microsoft 365 tenant against a real database. Only
 * Microsoft is faked (the sign-in exchange and the Graph access check): single-use states,
 * the parallel completion race, the unique tenant and the disconnect claim are the
 * database's work. Run with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the
 * row-level security policies too. That a state stays consumed when a request's transaction
 * rolls back is checked over HTTP in tenant-isolation/copilotUsage.isolation.test.ts, which
 * CI runs with row-level security on.
 */

import { createHash } from "crypto";

const mockVerify = jest.fn();
const mockCheckAccess = jest.fn();
const mockSignInUrl = jest.fn();

jest.mock("../../extensions/copilot-usage/microsoftAuth", () => {
  const actual = jest.requireActual("../../extensions/copilot-usage/microsoftAuth");
  return {
    ...actual,
    buildSignInUrl: (p: unknown) => mockSignInUrl(p),
    verifyAdminSignIn: (p: unknown) => mockVerify(p),
    evictAppToken: jest.fn(actual.evictAppToken),
  };
});
jest.mock("../../extensions/copilot-usage/graphClient", () => ({
  ...jest.requireActual("../../extensions/copilot-usage/graphClient"),
  createGraphClient: (tenantId: string) => ({ checkAccess: () => mockCheckAccess(tenantId) }),
}));

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { GraphError } from "../../extensions/copilot-usage/graphClient";
import { MicrosoftAuthError, evictAppToken } from "../../extensions/copilot-usage/microsoftAuth";
import {
  checkConnection,
  completeConsent,
  completeSignIn,
  confirmNotice,
  disconnect,
  getConnection,
  startSignIn,
} from "../../extensions/copilot-usage/connection.service";
import { claimRun } from "../../extensions/sync-engine/claim";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { cleanupDatabase, createTestUser, seedTwoOrgsAndUsers, type TwoOrgsSeed } from "./helpers";

jest.setTimeout(60_000);

const TENANT_1 = "aaaaaaaa-1111-4111-8111-111111111111";
const TENANT_2 = "bbbbbbbb-2222-4222-8222-222222222222";
const GROUP = "cccccccc-3333-4333-8333-333333333333";
const CODE = "sign-in-code-value";
const KEY = "copilot-usage";

type Row = Record<string, any>;

async function rows(sql: string, replacements: Row = {}): Promise<Row[]> {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as Row[];
}
async function exec(sql: string, replacements: Row = {}): Promise<void> {
  await sequelize.query(sql, { replacements });
}
const connectionRow = async (orgId: number) =>
  (
    await rows(`SELECT * FROM copilot_usage_connections WHERE organization_id = :orgId`, { orgId })
  )[0];
const attempts = (orgId: number) =>
  rows(`SELECT * FROM copilot_usage_connect_attempts WHERE organization_id = :orgId ORDER BY id`, {
    orgId,
  });
const teams = (orgId: number) =>
  rows(`SELECT * FROM copilot_usage_teams WHERE organization_id = :orgId`, { orgId });
const ledger = (orgId: number) =>
  rows(
    `SELECT * FROM audit_ledger
      WHERE organization_id = :orgId AND entity_type = 'copilot_usage' ORDER BY id`,
    { orgId },
  );
const addTeam = (orgId: number) =>
  exec(
    `INSERT INTO copilot_usage_teams (organization_id, group_id, name) VALUES (:orgId, :group, 'Team')`,
    { orgId, group: GROUP },
  );

/** A promise settled from outside, for holding a Microsoft call open. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("copilot usage connection", () => {
  let seed: TwoOrgsSeed;

  beforeAll(async () => {
    await cleanupDatabase();
    process.env.COPILOT_USAGE_CLIENT_ID = "client-1";
    process.env.COPILOT_USAGE_CERTIFICATE = "placeholder-certificate";
    process.env.COPILOT_USAGE_PRIVATE_KEY = "placeholder-key";
    process.env.COPILOT_USAGE_HASH_KEY = "placeholder-hash-key";
    process.env.FRONTEND_URL = "https://app.example.test/";
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    // New organizations per test; truncating every table each time is slow.
    await exec(`DELETE FROM copilot_usage_connections`);
    await exec(`DELETE FROM extension_sync_runs`);
    seed = await seedTwoOrgsAndUsers();
    mockSignInUrl.mockImplementation(
      async (p: { state: string }) => `https://login.example.test/?state=${p.state}`,
    );
    mockVerify.mockResolvedValue({ tenantId: TENANT_1, email: "admin@contoso.test" });
    mockCheckAccess.mockResolvedValue(undefined);
  });

  afterAll(cleanupDatabase);

  const stateOf = (url: string) => new URL(url).searchParams.get("state") as string;

  async function signInState(orgId = seed.orgA, userId = seed.userA): Promise<string> {
    if (!(await getConnection(orgId)).notice_confirmed_at) await confirmNotice(orgId, userId);
    return stateOf((await startSignIn(orgId, userId)).url);
  }
  async function consentState(
    tenantId = TENANT_1,
    orgId = seed.orgA,
    userId = seed.userA,
  ): Promise<string> {
    const state = await signInState(orgId, userId);
    mockVerify.mockResolvedValueOnce({ tenantId, email: "admin@contoso.test" });
    return stateOf((await completeSignIn(orgId, userId, { code: CODE, state })).consentUrl);
  }
  async function connect(tenantId = TENANT_1, orgId = seed.orgA, userId = seed.userA) {
    const state = await consentState(tenantId, orgId, userId);
    return completeConsent(orgId, userId, { state });
  }

  it("starts not connected", async () => {
    expect(await getConnection(seed.orgA)).toEqual({
      status: "not_connected",
      status_reason: null,
      tenant_id: null,
      tenant_admin_email: null,
      connected_at: null,
      notice_confirmed_at: null,
    });
  });

  it("refuses to start without the notice", async () => {
    await expect(startSignIn(seed.orgA, seed.userA)).rejects.toMatchObject({
      status: 400,
      code: "notice_required",
    });
    expect(await attempts(seed.orgA)).toHaveLength(0);
  });

  it("stores only a hash of the state, with the verifier and nonce encrypted", async () => {
    const state = await signInState();
    const params = mockSignInUrl.mock.calls[0][0];
    expect(params.redirectUri).toBe("https://app.example.test/extensions/copilot-usage/callback");
    const [attempt] = await attempts(seed.orgA);
    expect(attempt.state_hash).toBe(createHash("sha256").update(state).digest("hex"));
    expect(Buffer.from(state, "base64url")).toHaveLength(32);
    expect(attempt.step).toBe("sign_in");
    const ttl = new Date(attempt.expires_at).getTime() - new Date(attempt.created_at).getTime();
    expect(ttl).toBe(10 * 60_000);

    await completeSignIn(seed.orgA, seed.userA, { code: CODE, state });
    const { codeVerifier, nonce } = mockVerify.mock.calls[0][0];
    expect(nonce).toBe(params.nonce);
    expect(createHash("sha256").update(codeVerifier).digest("base64url")).toBe(
      params.codeChallenge,
    );
    const stored = JSON.stringify(await attempts(seed.orgA));
    for (const secret of [state, codeVerifier, nonce, CODE]) expect(stored).not.toContain(secret);
  });

  it("connects: notice, sign-in, consent, test call, active", async () => {
    const state = await consentState(TENANT_1.toUpperCase());
    // Nothing is written to the connection before consent comes back.
    expect(await getConnection(seed.orgA)).toMatchObject({
      status: "not_connected",
      tenant_id: null,
    });
    const view = await completeConsent(seed.orgA, seed.userA, { state });
    expect(view).toEqual({
      status: "active",
      status_reason: null,
      tenant_id: TENANT_1,
      tenant_admin_email: "admin@contoso.test",
      connected_at: expect.stringMatching(/^\d{4}-.*Z$/),
      notice_confirmed_at: expect.stringMatching(/^\d{4}-.*Z$/),
    });
    expect(mockCheckAccess).toHaveBeenCalledWith(TENANT_1);
    expect(await getConnection(seed.orgA)).toEqual(view);
    expect((await getConnection(seed.orgB)).status).toBe("not_connected");
  });

  it("ignores a tenant value sent by the client", async () => {
    const signIn = await signInState();
    const { consentUrl } = await completeSignIn(seed.orgA, seed.userA, {
      code: CODE,
      state: signIn,
      tenant: TENANT_2,
    } as never);
    expect(new URL(consentUrl).pathname).toContain(TENANT_1);
    const view = await completeConsent(seed.orgA, seed.userA, {
      state: stateOf(consentUrl),
      tenant: TENANT_2,
    } as never);
    expect(view.tenant_id).toBe(TENANT_1);
  });

  describe("state", () => {
    const invalid = { status: 400, code: "invalid_state" };

    it("refuses a reused sign-in state", async () => {
      const state = await signInState();
      await completeSignIn(seed.orgA, seed.userA, { code: CODE, state });
      await expect(
        completeSignIn(seed.orgA, seed.userA, { code: CODE, state }),
      ).rejects.toMatchObject(invalid);
      expect(mockVerify).toHaveBeenCalledTimes(1);
    });

    it("refuses a reused consent state and keeps the connection that succeeded", async () => {
      const state = await consentState();
      const view = await completeConsent(seed.orgA, seed.userA, { state });
      await expect(completeConsent(seed.orgA, seed.userA, { state })).rejects.toMatchObject(
        invalid,
      );
      await expect(
        completeConsent(seed.orgA, seed.userA, { state, error: "access_denied" }),
      ).rejects.toMatchObject(invalid);
      expect(await getConnection(seed.orgA)).toEqual(view);
    });

    it("refuses an expired state", async () => {
      const state = await signInState();
      await exec(
        `UPDATE copilot_usage_connect_attempts SET expires_at = now() - interval '1 second'`,
      );
      await expect(
        completeSignIn(seed.orgA, seed.userA, { code: CODE, state }),
      ).rejects.toMatchObject(invalid);
    });

    it("refuses another user, another organization and another step, and stays usable", async () => {
      const state = await signInState();
      const colleague = await createTestUser(seed.orgA, 1, "colleague@test.com", "Password123!");
      const before = await attempts(seed.orgA);
      await expect(
        completeSignIn(seed.orgA, colleague, { code: CODE, state }),
      ).rejects.toMatchObject(invalid);
      await expect(
        completeSignIn(seed.orgB, seed.userA, { code: CODE, state }),
      ).rejects.toMatchObject(invalid);
      await expect(completeConsent(seed.orgA, seed.userA, { state })).rejects.toMatchObject(
        invalid,
      );
      for (const bad of [undefined, null, "", ["x"], { a: 1 }]) {
        await expect(
          completeConsent(seed.orgA, seed.userA, { state: bad as never, error: "x" }),
        ).rejects.toMatchObject(invalid);
      }
      expect(await attempts(seed.orgA)).toEqual(before);
      expect((await getConnection(seed.orgA)).status_reason).toBeNull();
      expect(mockVerify).not.toHaveBeenCalled();
      await expect(
        completeSignIn(seed.orgA, seed.userA, { code: CODE, state }),
      ).resolves.toHaveProperty("consentUrl");
    });

    it("lets one of two parallel completions win", async () => {
      const signIn = await signInState();
      const signIns = await Promise.allSettled(
        [1, 2].map(() => completeSignIn(seed.orgA, seed.userA, { code: CODE, state: signIn })),
      );
      expect(signIns.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(signIns.find((r) => r.status === "rejected")).toMatchObject({ reason: invalid });
      expect(mockVerify).toHaveBeenCalledTimes(1);

      const won = signIns.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
        consentUrl: string;
      }>;
      const state = stateOf(won.value.consentUrl);
      const consents = await Promise.allSettled(
        [1, 2].map(() => completeConsent(seed.orgA, seed.userA, { state })),
      );
      expect(consents.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(mockCheckAccess).toHaveBeenCalledTimes(1);
      expect((await getConnection(seed.orgA)).status).toBe("active");
    });

    it("stays consumed when the sign-in fails", async () => {
      const state = await signInState();
      mockVerify.mockRejectedValueOnce(new MicrosoftAuthError("not_admin"));
      await expect(
        completeSignIn(seed.orgA, seed.userA, { code: CODE, state }),
      ).rejects.toMatchObject({ status: 400, code: "not_admin" });
      await expect(
        completeSignIn(seed.orgA, seed.userA, { code: CODE, state }),
      ).rejects.toMatchObject(invalid);
    });

    it("deletes the organization's expired attempts on a new sign-in", async () => {
      await signInState();
      await signInState(seed.orgB, seed.userB);
      await exec(
        `UPDATE copilot_usage_connect_attempts SET expires_at = now() - interval '1 second'`,
      );
      await startSignIn(seed.orgA, seed.userA);
      expect(await attempts(seed.orgA)).toHaveLength(1);
      expect(await attempts(seed.orgB)).toHaveLength(1);
    });
  });

  describe("a tenant in use elsewhere", () => {
    it("is refused without naming anybody, and keeps the previous state", async () => {
      await connect(TENANT_1, seed.orgB, seed.userB);
      const before = await connect(TENANT_2);
      const state = await consentState(TENANT_1);
      const error = await completeConsent(seed.orgA, seed.userA, { state }).catch((e) => e);
      expect(error).toMatchObject({ status: 409, code: "tenant_in_use" });
      expect(error.message).not.toMatch(/Org B|contoso|aaaaaaaa|@/);
      expect(await getConnection(seed.orgA)).toEqual(before);
      expect((await getConnection(seed.orgB)).status).toBe("active");
    });

    it("goes to one of two organizations that finish together", async () => {
      const stateA = await consentState(TENANT_1);
      const stateB = await consentState(TENANT_1, seed.orgB, seed.userB);
      const results = await Promise.allSettled([
        completeConsent(seed.orgA, seed.userA, { state: stateA }),
        completeConsent(seed.orgB, seed.userB, { state: stateB }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(results.find((r) => r.status === "rejected")).toMatchObject({
        reason: { status: 409, code: "tenant_in_use" },
      });
    });
  });

  describe("consent", () => {
    it("declined: not connected, reason kept, nothing of the client's text stored, retry works", async () => {
      const state = await consentState();
      const view = await completeConsent(seed.orgA, seed.userA, {
        state,
        error: "<script>client text</script>",
      });
      expect(view).toMatchObject({
        status: "not_connected",
        status_reason: "consent_declined",
        tenant_id: null,
        tenant_admin_email: null,
      });
      expect(JSON.stringify([view, await connectionRow(seed.orgA)])).not.toContain("client text");
      expect(mockCheckAccess).not.toHaveBeenCalled();
      expect(await connect()).toMatchObject({ status: "active", status_reason: null });
    });

    it("declined: an active connection stays as it is", async () => {
      const before = await connect();
      const state = await consentState(TENANT_2);
      expect(
        await completeConsent(seed.orgA, seed.userA, { state, error: "access_denied" }),
      ).toEqual(before);
    });

    it("not applied yet: pending, and checking again makes it active", async () => {
      mockCheckAccess.mockRejectedValue(new GraphError("forbidden"));
      expect(await connect()).toMatchObject({
        status: "pending",
        status_reason: "consent_not_ready",
        tenant_id: TENANT_1,
        connected_at: null,
      });
      expect(await checkConnection(seed.orgA)).toMatchObject({
        status: "pending",
        status_reason: "consent_not_ready",
      });
      mockCheckAccess.mockResolvedValue(undefined);
      const active = await checkConnection(seed.orgA);
      expect(active).toMatchObject({ status: "active", status_reason: null });
      expect(active.connected_at).not.toBeNull();
      expect(mockVerify).toHaveBeenCalledTimes(1);
      // A later check keeps the date of the first connection.
      expect((await checkConnection(seed.orgA)).connected_at).toBe(active.connected_at);
    });

    it("Microsoft unavailable: 502, the new connection stays pending", async () => {
      mockCheckAccess.mockRejectedValueOnce(new GraphError("unavailable"));
      await expect(connect()).rejects.toMatchObject({
        status: 502,
        code: "microsoft_unavailable",
      });
      expect(await getConnection(seed.orgA)).toMatchObject({
        status: "pending",
        tenant_id: TENANT_1,
      });
      expect((await checkConnection(seed.orgA)).status).toBe("active");
    });
  });

  describe("an existing connection", () => {
    it("needs attention when the permissions are withdrawn, and recovers", async () => {
      const before = await connect();
      mockCheckAccess.mockRejectedValue(new GraphError("forbidden"));
      const withdrawn = { status: "needs_attention", status_reason: "consent_withdrawn" };
      expect(await checkConnection(seed.orgA)).toMatchObject(withdrawn);
      expect(await checkConnection(seed.orgA)).toMatchObject(withdrawn);
      // Reconnecting the same tenant before the permissions are back.
      expect(await connect()).toMatchObject(withdrawn);
      mockCheckAccess.mockResolvedValue(undefined);
      expect(await connect()).toEqual(before);
    });

    it.each(["throttled", "unavailable"] as const)("is untouched by %s", async (code) => {
      const before = await connect();
      mockCheckAccess.mockRejectedValue(new GraphError(code));
      const outage = { status: 502, code: "microsoft_unavailable" };
      await expect(checkConnection(seed.orgA)).rejects.toMatchObject(outage);
      await expect(connect()).rejects.toMatchObject(outage);
      expect(await getConnection(seed.orgA)).toEqual(before);
    });

    it("is untouched by a fault in the app's own credentials, whatever its status", async () => {
      const fault = { status: 502, code: "microsoft_error" };
      const checkFails = async () => {
        const before = await connectionRow(seed.orgA);
        mockCheckAccess.mockRejectedValueOnce(new GraphError("unauthorized"));
        await expect(checkConnection(seed.orgA)).rejects.toMatchObject(fault);
        expect(await connectionRow(seed.orgA)).toEqual(before);
        return before.status;
      };
      // After consent the new connection stays pending, with no reason that blames consent.
      mockCheckAccess.mockRejectedValueOnce(new GraphError("unauthorized"));
      await expect(connect()).rejects.toMatchObject(fault);
      expect(await getConnection(seed.orgA)).toMatchObject({
        status: "pending",
        status_reason: null,
        tenant_id: TENANT_1,
      });
      expect(await checkFails()).toBe("pending");
      await checkConnection(seed.orgA);
      expect(await checkFails()).toBe("active");
      mockCheckAccess.mockRejectedValueOnce(new GraphError("forbidden"));
      await checkConnection(seed.orgA);
      expect(await checkFails()).toBe("needs_attention");
    });

    it("is not replaced by another tenant while teams exist", async () => {
      const before = await connect();
      await addTeam(seed.orgA);
      const refused = { status: 409, code: "disconnect_first" };
      await expect(consentState(TENANT_2)).rejects.toMatchObject(refused);
      expect(await getConnection(seed.orgA)).toEqual(before);
      expect(await connect(TENANT_1)).toEqual(before);
    });

    it("is not replaced by another tenant while people are stored, until a disconnect", async () => {
      const before = await connect();
      const state = await consentState(TENANT_2);
      // What is left of somebody once their team was removed.
      await exec(
        `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted)
         VALUES (:orgId, :hash, 'x')`,
        { orgId: seed.orgA, hash: "a".repeat(64) },
      );
      const refused = { status: 409, code: "disconnect_first" };
      await expect(consentState(TENANT_2)).rejects.toMatchObject(refused);
      await expect(completeConsent(seed.orgA, seed.userA, { state })).rejects.toMatchObject(
        refused,
      );
      expect(await getConnection(seed.orgA)).toEqual(before);
      expect(await connect(TENANT_1)).toEqual(before);

      await disconnect(seed.orgA, seed.userA);
      expect(await connect(TENANT_2)).toMatchObject({ status: "active", tenant_id: TENANT_2 });
    });

    it("is checked for teams again when consent completes", async () => {
      const before = await connect();
      const state = await consentState(TENANT_2);
      await addTeam(seed.orgA);
      await expect(completeConsent(seed.orgA, seed.userA, { state })).rejects.toMatchObject({
        status: 409,
        code: "disconnect_first",
      });
      expect(await getConnection(seed.orgA)).toEqual(before);
    });

    it("declined while it needs attention: keeps everything, and the same tenant can sign in again", async () => {
      await connect();
      await addTeam(seed.orgA);
      mockCheckAccess.mockRejectedValueOnce(new GraphError("forbidden"));
      const before = await checkConnection(seed.orgA);
      expect(before).toMatchObject({
        status: "needs_attention",
        status_reason: "consent_withdrawn",
        tenant_id: TENANT_1,
      });
      const teamsBefore = await teams(seed.orgA);
      const state = await consentState();
      expect(
        await completeConsent(seed.orgA, seed.userA, { state, error: "access_denied" }),
      ).toEqual(before);
      expect(await getConnection(seed.orgA)).toEqual(before);
      expect(await teams(seed.orgA)).toEqual(teamsBefore);
      await expect(consentState(TENANT_2)).rejects.toMatchObject({ code: "disconnect_first" });
      expect(await connect(TENANT_1)).toMatchObject({ status: "active", status_reason: null });
      expect(await teams(seed.orgA)).toEqual(teamsBefore);
    });

    it("declined while pending: not connected, with no tenant held", async () => {
      mockCheckAccess.mockRejectedValueOnce(new GraphError("forbidden"));
      expect((await connect()).status).toBe("pending");
      const state = await consentState();
      expect(
        await completeConsent(seed.orgA, seed.userA, { state, error: "access_denied" }),
      ).toMatchObject({
        status: "not_connected",
        status_reason: "consent_declined",
        tenant_id: null,
      });
    });

    it("is replaced by another tenant when there are no teams", async () => {
      await connect();
      mockCheckAccess.mockRejectedValueOnce(new GraphError("forbidden"));
      expect(await connect(TENANT_2)).toMatchObject({
        status: "pending",
        status_reason: "consent_not_ready",
        tenant_id: TENANT_2,
        connected_at: null,
      });
      // The first tenant is free again.
      expect((await connect(TENANT_1, seed.orgB, seed.userB)).status).toBe("active");
    });

    it("cannot be checked without a tenant", async () => {
      await expect(checkConnection(seed.orgA)).rejects.toMatchObject({
        status: 409,
        code: "not_connected",
      });
    });
  });

  describe("disconnect", () => {
    it("clears the tenant, teams and attempts; keeps settings, reviewers and the notice", async () => {
      await connect();
      await connect(TENANT_2, seed.orgB, seed.userB);
      await addTeam(seed.orgA);
      await addTeam(seed.orgB);
      await exec(
        `UPDATE copilot_usage_connections
            SET daily_limit = 700, retention_days = 45, show_employee_names = false
          WHERE organization_id = :orgId`,
        { orgId: seed.orgA },
      );
      await exec(
        `INSERT INTO copilot_usage_reviewers (organization_id, user_id, can_view_prompts)
         VALUES (:orgId, :userId, true)`,
        { orgId: seed.orgA, userId: seed.userA },
      );
      const notice = (await connectionRow(seed.orgA)).notice_confirmed_at;
      const other = [
        await connectionRow(seed.orgB),
        await teams(seed.orgB),
        await attempts(seed.orgB),
      ];

      await disconnect(seed.orgA, seed.userA);

      expect(await connectionRow(seed.orgA)).toMatchObject({
        status: "not_connected",
        status_reason: null,
        tenant_id: null,
        tenant_admin_email: null,
        connected_at: null,
        daily_limit: 700,
        retention_days: 45,
        show_employee_names: false,
        notice_confirmed_at: notice,
        notice_confirmed_by: seed.userA,
      });
      expect(await teams(seed.orgA)).toHaveLength(0);
      expect(await attempts(seed.orgA)).toHaveLength(0);
      expect(
        await rows(`SELECT * FROM copilot_usage_reviewers WHERE organization_id = :orgId`, {
          orgId: seed.orgA,
        }),
      ).toHaveLength(1);
      expect(evictAppToken).toHaveBeenCalledWith(TENANT_1);
      expect([
        await connectionRow(seed.orgB),
        await teams(seed.orgB),
        await attempts(seed.orgB),
      ]).toEqual(other);
      const runs = await rows(`SELECT * FROM extension_sync_runs WHERE organization_id = :orgId`, {
        orgId: seed.orgA,
      });
      expect(runs).toEqual([
        expect.objectContaining({
          extension_key: KEY,
          kind: "disconnect",
          status: "completed",
          triggered_by: seed.userA,
        }),
      ]);
      // Connecting again works, with another tenant too.
      expect((await connect("dddddddd-4444-4444-8444-444444444444")).status).toBe("active");
    });

    it("is harmless the second time and with nothing to disconnect", async () => {
      await disconnect(seed.orgB, seed.userB);
      await connect();
      await disconnect(seed.orgA, seed.userA);
      await disconnect(seed.orgA, seed.userA);
      expect((await getConnection(seed.orgA)).status).toBe("not_connected");
      expect(await ledger(seed.orgB)).toHaveLength(0);
      expect((await ledger(seed.orgA)).filter((e) => e.event_type === "Delete")).toHaveLength(1);
      expect(await rows(`SELECT id FROM extension_sync_runs`)).toHaveLength(1);
    });

    it("is refused while a run is live, and changes nothing", async () => {
      const before = await connect();
      await addTeam(seed.orgA);
      await claimRun(KEY, seed.orgA, "manual", null);
      await expect(disconnect(seed.orgA, seed.userA)).rejects.toMatchObject({
        status: 409,
        code: "sync_in_progress",
      });
      expect(await getConnection(seed.orgA)).toEqual(before);
      expect(await teams(seed.orgA)).toHaveLength(1);
    });

    it.each(["success", "refusal"])(
      "is not undone by a check that ends in %s afterwards",
      async (ending) => {
        await connect();
        const call = deferred();
        const started = deferred();
        mockCheckAccess.mockImplementationOnce(() => {
          started.resolve();
          return call.promise;
        });
        const check = checkConnection(seed.orgA);
        await started.promise;
        await disconnect(seed.orgA, seed.userA);
        if (ending === "success") call.resolve();
        else call.reject(new GraphError("forbidden"));
        expect(await check).toMatchObject({ status: "not_connected", tenant_id: null });
        expect((await connectionRow(seed.orgA)).connected_at).toBeNull();
      },
    );

    it("is not undone by a consent that was mid-call", async () => {
      const state = await consentState();
      const call = deferred();
      const started = deferred();
      mockCheckAccess.mockImplementationOnce(() => {
        started.resolve();
        return call.promise;
      });
      const consent = completeConsent(seed.orgA, seed.userA, { state });
      await started.promise;
      await disconnect(seed.orgA, seed.userA);
      call.resolve();
      expect(await consent).toMatchObject({ status: "not_connected", tenant_id: null });
    });

    it("ends a sign-in that was mid-call", async () => {
      const state = await signInState();
      const call = deferred<{ tenantId: string; email: null }>();
      const started = deferred();
      mockVerify.mockImplementationOnce(() => {
        started.resolve();
        return call.promise;
      });
      const signIn = completeSignIn(seed.orgA, seed.userA, { code: CODE, state });
      const outcome = signIn.catch((e) => e);
      await started.promise;
      await disconnect(seed.orgA, seed.userA);
      call.resolve({ tenantId: TENANT_1, email: null });
      expect(await outcome).toMatchObject({ status: 400, code: "invalid_state" });
      expect(await attempts(seed.orgA)).toHaveLength(0);
    });

    it("does not let an old check mark a different tenant", async () => {
      await connect();
      const call = deferred();
      const started = deferred();
      mockCheckAccess.mockImplementationOnce(() => {
        started.resolve();
        return call.promise;
      });
      const check = checkConnection(seed.orgA);
      await started.promise;
      const current = await connect(TENANT_2);
      call.reject(new GraphError("forbidden"));
      expect(await check).toEqual(current);
      expect(current.status).toBe("active");
    });
  });

  it("writes notice, connect and disconnect to the audit ledger, with no secrets", async () => {
    const consent = await consentState();
    const { state, nonce } = mockSignInUrl.mock.calls[0][0];
    await completeConsent(seed.orgA, seed.userA, { state: consent });
    await checkConnection(seed.orgA);
    await disconnect(seed.orgA, seed.userA);
    const entries = await ledger(seed.orgA);
    expect(entries.map((e) => [e.entry_type, e.event_type, e.user_id])).toEqual([
      ["event_log", "Update", seed.userA],
      ["event_log", "Create", seed.userA],
      ["event_log", "Delete", seed.userA],
    ]);
    expect(entries[1].description).toContain(TENANT_1);
    const text = JSON.stringify(entries);
    for (const secret of [state, nonce, consent, CODE, mockVerify.mock.calls[0][0].codeVerifier]) {
      expect(text).not.toContain(secret);
    }
    expect(await ledger(seed.orgB)).toHaveLength(0);
  });
});
