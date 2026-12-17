const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));

const mockAudit = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (entry: unknown) => mockAudit(entry),
}));

const mockLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: (...args: unknown[]) => mockLog(...args),
  logStructuredError: (...args: unknown[]) => mockLog(...args),
}));

const mockVerify = jest.fn();
const mockSignInUrl = jest.fn();
jest.mock("../microsoftAuth", () => ({
  ...jest.requireActual("../microsoftAuth"),
  buildSignInUrl: (p: unknown) => mockSignInUrl(p),
  verifyAdminSignIn: (p: unknown) => mockVerify(p),
}));
const mockCheckAccess = jest.fn();
jest.mock("../graphClient", () => ({
  ...jest.requireActual("../graphClient"),
  createGraphClient: () => ({ checkAccess: mockCheckAccess }),
}));

import { encrypt } from "../../../utils/encryption.utils";
import { MICROSOFT_INTERACTIVE_LIMIT_MS } from "../copilotUsage.constants";
import { GraphError } from "../graphClient";
import { MicrosoftAuthError } from "../microsoftAuth";
import { copilotUsageSyncProvider } from "../copilotUsage.syncProvider";
import { SYNC_PROVIDERS } from "../../sync-engine/providers";
import {
  CopilotUsageError,
  checkConnection,
  completeConsent,
  completeSignIn,
  confirmNotice,
  startSignIn,
} from "../connection.service";

const TENANT = "11111111-2222-3333-4444-555555555555";
const SECRETS = { code: "code-secret", state: "state-secret" };

const ROW = {
  id: 5,
  status: "active",
  status_reason: null,
  tenant_id: TENANT,
  tenant_admin_email: null,
  connected_at: new Date("2026-12-12T00:00:00Z"),
  notice_confirmed_at: new Date("2026-12-11T00:00:00Z"),
};
const ATTEMPT = {
  id: 9,
  tenant_id: TENANT,
  verifier_encrypted: encrypt("verifier-secret"),
  nonce_encrypted: encrypt("nonce-secret"),
};

/** Answers for the database: an attempt when one is consumed, else the connection row. */
function database() {
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes("SET used_at")) return [[ATTEMPT], 1];
    if (/^\s*SELECT/.test(sql)) return [ROW];
    return [[ROW], 1];
  });
}

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

beforeEach(() => {
  jest.resetAllMocks();
  database();
});

describe("sign-in failures", () => {
  it.each(["not_admin", "nonce_mismatch", "no_tenant", "exchange_failed"] as const)(
    "%s is a 400 with the same code",
    async (code) => {
      mockVerify.mockRejectedValue(new MicrosoftAuthError(code));
      expect(await failure(completeSignIn(1, 2, SECRETS))).toMatchObject({ status: 400, code });
    },
  );

  it.each([
    [new MicrosoftAuthError("unavailable"), "microsoft_unavailable"],
    [new Error("provider text with code-secret"), "microsoft_error"],
  ])("%s is a 502", async (thrown, code) => {
    mockVerify.mockRejectedValue(thrown);
    const error = await failure(completeSignIn(1, 2, SECRETS));
    expect(error).toMatchObject({ status: 502, code });
    expect((error as { cause?: unknown }).cause).toBeUndefined();
    expect(error.message).not.toContain("provider text");
    expect(JSON.stringify(mockLog.mock.calls)).not.toMatch(/secret|provider text/);
  });

  it("no app registration is a 409 app_registration_missing, at every step", async () => {
    const missing = { status: 409, code: "app_registration_missing" };
    mockSignInUrl.mockRejectedValue(new MicrosoftAuthError("not_configured"));
    expect(await failure(startSignIn(1, 2))).toMatchObject(missing);
    mockVerify.mockRejectedValue(new MicrosoftAuthError("not_configured"));
    expect(await failure(completeSignIn(1, 2, SECRETS))).toMatchObject(missing);
    mockCheckAccess.mockRejectedValue(new MicrosoftAuthError("not_configured"));
    expect(await failure(checkConnection(1))).toMatchObject(missing);
    // A missing registration is the Admin's to fix, not a Microsoft failure to log.
    expect(mockLog).not.toHaveBeenCalled();
  });

  it("a missing code never reaches Microsoft", async () => {
    const error = await failure(completeSignIn(1, 2, { code: undefined as never, state: "s" }));
    expect(error).toMatchObject({ status: 400, code: "exchange_failed" });
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("a sign-in link that cannot be built is a 502", async () => {
    mockSignInUrl.mockRejectedValue(new MicrosoftAuthError("exchange_failed"));
    expect(await failure(startSignIn(1, 2))).toMatchObject({
      status: 502,
      code: "microsoft_error",
    });
    mockSignInUrl.mockRejectedValue(new MicrosoftAuthError("unavailable"));
    expect(await failure(startSignIn(1, 2))).toMatchObject({
      status: 502,
      code: "microsoft_unavailable",
    });
  });
});

describe("the access check", () => {
  const finalWrite = () =>
    mockQuery.mock.calls.map((c) => String(c[0])).filter((sql) => sql.includes("UPDATE"));

  it.each([new GraphError("forbidden"), new MicrosoftAuthError("consent_missing")])(
    "%s is recorded as missing permissions",
    async (thrown) => {
      mockCheckAccess.mockRejectedValue(thrown);
      await expect(checkConnection(1)).resolves.toBeDefined();
      expect(finalWrite()).toHaveLength(1);
      expect(finalWrite()[0]).toContain("consent_withdrawn");
    },
  );

  it.each([
    [new GraphError("throttled"), "microsoft_unavailable"],
    [new GraphError("unavailable"), "microsoft_unavailable"],
    [new MicrosoftAuthError("unavailable"), "microsoft_unavailable"],
    [new GraphError("unauthorized"), "microsoft_error"],
    [new GraphError("bad_response"), "microsoft_error"],
  ])("%s is a 502 that writes nothing", async (thrown, code) => {
    mockCheckAccess.mockRejectedValue(thrown);
    expect(await failure(checkConnection(1))).toMatchObject({ status: 502, code });
    expect(finalWrite()).toHaveLength(0);
    expect(mockLog.mock.calls).toEqual([
      [
        "error",
        `Copilot usage Microsoft call failed: ${thrown.code}`,
        "testConnection",
        "connection.service.ts",
      ],
    ]);
  });
});

describe("Microsoft does not answer", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each([
    ["sign-in start", mockSignInUrl, () => startSignIn(1, 2)],
    ["sign-in completion", mockVerify, () => completeSignIn(1, 2, SECRETS)],
    ["consent completion", mockCheckAccess, () => completeConsent(1, 2, { state: "s" })],
    ["connection check", mockCheckAccess, () => checkConnection(1)],
  ])("%s is a 502 after 30 seconds that writes nothing more", async (_name, microsoft, start) => {
    let queriesBefore = -1;
    microsoft.mockImplementation(() => {
      queriesBefore = mockQuery.mock.calls.length;
      return new Promise(() => undefined);
    });
    let error: unknown;
    start().catch((e) => (error = e));
    await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS - 1);
    expect(microsoft).toHaveBeenCalledTimes(1);
    expect(error).toBeUndefined();
    await jest.advanceTimersByTimeAsync(1);
    expect(error).toBeInstanceOf(CopilotUsageError);
    expect(error).toMatchObject({ status: 502, code: "microsoft_unavailable" });
    expect(mockQuery).toHaveBeenCalledTimes(queriesBefore);
  });

  it("tells the access check to stop", async () => {
    mockCheckAccess.mockImplementation(() => new Promise(() => undefined));
    checkConnection(1).catch(() => undefined);
    await jest.advanceTimersByTimeAsync(0);
    const signal = mockCheckAccess.mock.calls[0][0] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS);
    expect(signal.aborted).toBe(true);
  });
});

it("an audit failure does not fail the action", async () => {
  mockAudit.mockRejectedValue(new Error("ledger down"));
  await expect(confirmNotice(1, 2)).resolves.toBeUndefined();
  expect(mockAudit).toHaveBeenCalledTimes(1);
  expect(mockLog).toHaveBeenCalled();
});

describe("sync provider", () => {
  it("is registered with its kinds", () => {
    expect(SYNC_PROVIDERS).toContain(copilotUsageSyncProvider);
    expect(copilotUsageSyncProvider).toMatchObject({
      key: "copilot-usage",
      displayName: "Copilot usage",
      kinds: ["manual", "scheduled", "disconnect"],
    });
  });
});
