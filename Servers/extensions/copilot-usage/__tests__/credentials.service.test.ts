const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));
const mockLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  logStructured: (...args: unknown[]) => mockLog(...args),
}));

import { readFileSync } from "fs";
import { join } from "path";
import { X509Certificate } from "crypto";
import { decrypt, encrypt } from "../../../utils/encryption.utils";
import {
  CopilotCredentialsError,
  certificateThumbprint,
  copilotRedirectUri,
  expandNewlines,
  getAppRegistration,
  getDeploymentCredentials,
  hashKeyFor,
  removeAppRegistration,
  resolveCredentials,
  saveAppRegistration,
} from "../credentials.service";

// Test-only certificates and keys, made with openssl for these tests.
const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");
const CERT = fixture("test-app.cert.pem");
const KEY = fixture("test-app.key.pem");
const EXPIRED_CERT = fixture("test-expired.cert.pem");
const EXPIRED_KEY = fixture("test-expired.key.pem");
const OTHER_KEY = fixture("test-other.key.pem");

const CLIENT_ID = "0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0";
const ORG = 7;
const THUMBPRINT = new X509Certificate(CERT).fingerprint256.replace(/:/g, "").toLowerCase();

const ENV_NAMES = [
  "COPILOT_USAGE_CLIENT_ID",
  "COPILOT_USAGE_CERTIFICATE",
  "COPILOT_USAGE_PRIVATE_KEY",
  "COPILOT_USAGE_HASH_KEY",
];
const saved: Record<string, string | undefined> = {};

interface FakeDb {
  connectionStatus?: string;
  credentials?: Record<string, unknown>;
  insertHashRows?: Record<string, unknown>[][];
}

/** Routes each query by its SQL, like the database would answer it. */
function fakeDb(db: FakeDb) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM copilot_usage_connections/.test(sql)) {
      return db.connectionStatus ? [{ status: db.connectionStatus }] : [];
    }
    if (/^\s*SELECT[\s\S]*FROM copilot_usage_credentials/.test(sql)) {
      return db.credentials ? [db.credentials] : [];
    }
    if (/INSERT INTO copilot_usage_credentials[\s\S]*hash_key_encrypted\)/.test(sql)) {
      return [db.insertHashRows?.shift() ?? [], 0];
    }
    return [[], 0];
  });
}

const sqlCalls = () => mockQuery.mock.calls.map((call) => String(call[0]));

beforeEach(() => {
  mockQuery.mockReset();
  mockLog.mockReset();
  for (const name of ENV_NAMES) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(() => {
  for (const name of ENV_NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function setDeploymentEnv() {
  process.env.COPILOT_USAGE_CLIENT_ID = "11111111-2222-3333-4444-555555555555";
  process.env.COPILOT_USAGE_CERTIFICATE = CERT.trim().replace(/\n/g, "\\n");
  process.env.COPILOT_USAGE_PRIVATE_KEY = KEY.trim().replace(/\n/g, "\\n");
}

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(CopilotCredentialsError);
    const message = (error as Error).message;
    expect(message).not.toContain("BEGIN");
    return (error as CopilotCredentialsError).code;
  }
  throw new Error("expected a refusal");
}

describe("credentials service", () => {
  it("expands literal \\n escapes", () => {
    expect(expandNewlines("a\\nb\\nc")).toBe("a\nb\nc");
  });

  it("reads the deployment credentials from the environment", () => {
    setDeploymentEnv();
    const env = getDeploymentCredentials();
    expect(env?.clientId).toBe("11111111-2222-3333-4444-555555555555");
    expect(env?.certificate).toBe(CERT.trim());
    expect(env?.privateKey).toBe(KEY.trim());
    delete process.env.COPILOT_USAGE_PRIVATE_KEY;
    expect(getDeploymentCredentials()).toBeNull();
  });

  it("does not need the hash key for the deployment credentials", () => {
    setDeploymentEnv();
    expect(getDeploymentCredentials()).not.toBeNull();
  });

  it("builds the redirect URI from the frontend address", () => {
    expect(copilotRedirectUri()).toMatch(/\/extensions\/copilot-usage\/callback$/);
  });

  it("saves and returns only thumbprint and expiry", async () => {
    fakeDb({});
    const view = await saveAppRegistration(ORG, {
      clientId: `  ${CLIENT_ID.toUpperCase()}  `,
      certificate: CERT,
      privateKey: KEY,
    });

    expect(view).toEqual({
      source: "organization",
      clientId: CLIENT_ID,
      certificateThumbprint: THUMBPRINT,
      certificateExpiresAt: new Date("2099-12-31T00:00:00Z").toISOString(),
      redirectUri: copilotRedirectUri(),
      canEdit: true,
    });
    expect(JSON.stringify(view)).not.toContain("BEGIN");

    const upsert = mockQuery.mock.calls.find((call) =>
      /INSERT INTO copilot_usage_credentials/.test(String(call[0])),
    );
    expect(upsert).toBeDefined();
    const sql = String(upsert![0]);
    expect(sql).toMatch(/ON CONFLICT \(organization_id\) DO UPDATE/);
    expect(sql).not.toContain("hash_key_encrypted");
    const replacements = upsert![1].replacements;
    expect(replacements.orgId).toBe(ORG);
    expect(decrypt(replacements.certificate)).toBe(CERT.trim());
    expect(decrypt(replacements.privateKey)).toBe(KEY.trim());
    expect(replacements.thumbprint).toBe(THUMBPRINT);
  });

  it("accepts PEM text with literal \\n escapes", async () => {
    fakeDb({});
    const view = await saveAppRegistration(ORG, {
      clientId: CLIENT_ID,
      certificate: CERT.trim().replace(/\n/g, "\\n"),
      privateKey: KEY.trim().replace(/\n/g, "\\n"),
    });
    expect(view.certificateThumbprint).toBe(THUMBPRINT);
  });

  it("refuses a key that does not match the certificate", async () => {
    fakeDb({});
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: OTHER_KEY }),
      ),
    ).toBe("key_mismatch");
    expect(sqlCalls().some((sql) => /INSERT/.test(sql))).toBe(false);
  });

  it("refuses an expired certificate", async () => {
    fakeDb({});
    expect(
      await codeOf(
        saveAppRegistration(ORG, {
          clientId: CLIENT_ID,
          certificate: EXPIRED_CERT,
          privateKey: EXPIRED_KEY,
        }),
      ),
    ).toBe("certificate_expired");
  });

  it("refuses a non-GUID client ID", async () => {
    fakeDb({});
    for (const clientId of ["not-a-guid", "", "   "]) {
      expect(
        await codeOf(saveAppRegistration(ORG, { clientId, certificate: CERT, privateKey: KEY })),
      ).toBe("invalid_client_id");
    }
  });

  it("refuses text that is not a certificate or a key", async () => {
    fakeDb({});
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: "  ", privateKey: KEY }),
      ),
    ).toBe("invalid_certificate");
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: KEY, privateKey: KEY }),
      ),
    ).toBe("invalid_certificate");
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: "" }),
      ),
    ).toBe("invalid_private_key");
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: CERT }),
      ),
    ).toBe("invalid_private_key");
  });

  const OWN_ROW = {
    client_id: CLIENT_ID,
    certificate_encrypted: encrypt("old certificate"),
    private_key_encrypted: encrypt("old key"),
    certificate_thumbprint: "0".repeat(64),
    certificate_expires_at: new Date("2026-12-31T00:00:00Z"),
    hash_key_encrypted: encrypt("stored-key"),
  };

  it("renews the certificate of its own registration while connected", async () => {
    for (const status of ["active", "needs_attention", "pending"]) {
      mockQuery.mockReset();
      fakeDb({ connectionStatus: status, credentials: OWN_ROW });
      const view = await saveAppRegistration(ORG, {
        clientId: CLIENT_ID.toUpperCase(),
        certificate: CERT,
        privateKey: KEY,
      });
      expect(view).toMatchObject({ clientId: CLIENT_ID, certificateThumbprint: THUMBPRINT });
      expect(sqlCalls().some((sql) => /INSERT INTO copilot_usage_credentials/.test(sql))).toBe(
        true,
      );
    }
  });

  it("refuses another client ID while connected", async () => {
    fakeDb({ connectionStatus: "active", credentials: OWN_ROW });
    expect(
      await codeOf(
        saveAppRegistration(ORG, {
          clientId: "11111111-2222-3333-4444-555555555555",
          certificate: CERT,
          privateKey: KEY,
        }),
      ),
    ).toBe("disconnect_first");
    expect(sqlCalls().some((sql) => /INSERT|UPDATE/.test(sql))).toBe(false);
  });

  it("refuses a first save while connected on the deployment's credentials", async () => {
    setDeploymentEnv();
    fakeDb({
      connectionStatus: "active",
      credentials: { client_id: null, hash_key_encrypted: null },
    });
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: KEY }),
      ),
    ).toBe("disconnect_first");
    fakeDb({ connectionStatus: "active" });
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: KEY }),
      ),
    ).toBe("disconnect_first");
    expect(sqlCalls().some((sql) => /INSERT|UPDATE/.test(sql))).toBe(false);
  });

  it("refuses to remove while connected", async () => {
    fakeDb({ connectionStatus: "active", credentials: OWN_ROW });
    expect(await codeOf(removeAppRegistration(ORG))).toBe("disconnect_first");
    expect(sqlCalls().some((sql) => /INSERT|UPDATE/.test(sql))).toBe(false);
  });

  it("still validates a renewal while connected", async () => {
    fakeDb({ connectionStatus: "active", credentials: OWN_ROW });
    expect(
      await codeOf(
        saveAppRegistration(ORG, { clientId: CLIENT_ID, certificate: CERT, privateKey: OTHER_KEY }),
      ),
    ).toBe("key_mismatch");
  });

  it("saves when the connection is not_connected", async () => {
    fakeDb({ connectionStatus: "not_connected" });
    const view = await saveAppRegistration(ORG, {
      clientId: CLIENT_ID,
      certificate: CERT,
      privateKey: KEY,
    });
    expect(view.source).toBe("organization");
  });

  it("own registration wins over deployment env", async () => {
    setDeploymentEnv();
    fakeDb({
      credentials: {
        client_id: CLIENT_ID,
        certificate_encrypted: encrypt(CERT.trim()),
        private_key_encrypted: encrypt(KEY.trim()),
        certificate_thumbprint: THUMBPRINT,
        certificate_expires_at: new Date("2099-12-31T00:00:00Z"),
      },
    });

    expect(await resolveCredentials(ORG)).toEqual({
      clientId: CLIENT_ID,
      certificate: CERT.trim(),
      privateKey: KEY.trim(),
      source: "organization",
    });
    const view = await getAppRegistration(ORG);
    expect(view).toMatchObject({ source: "organization", clientId: CLIENT_ID, canEdit: true });
  });

  it("falls back to the deployment env, which an organization cannot edit", async () => {
    setDeploymentEnv();
    fakeDb({});
    expect((await resolveCredentials(ORG))?.source).toBe("deployment");
    expect(await getAppRegistration(ORG)).toEqual({
      source: "deployment",
      clientId: "11111111-2222-3333-4444-555555555555",
      certificateThumbprint: THUMBPRINT,
      certificateExpiresAt: new Date("2099-12-31T00:00:00Z").toISOString(),
      redirectUri: copilotRedirectUri(),
      canEdit: false,
    });
  });

  it("has no credentials when neither is set", async () => {
    fakeDb({ credentials: { client_id: null, hash_key_encrypted: encrypt("k") } });
    expect(await resolveCredentials(ORG)).toBeNull();
    expect(await getAppRegistration(ORG)).toEqual({
      source: "none",
      clientId: null,
      certificateThumbprint: null,
      certificateExpiresAt: null,
      redirectUri: copilotRedirectUri(),
      canEdit: true,
    });
  });

  it("removes the registration and keeps the hash key", async () => {
    fakeDb({});
    const view = await removeAppRegistration(ORG);
    expect(view.source).toBe("none");
    const update = sqlCalls().find((sql) => /UPDATE copilot_usage_credentials/.test(sql));
    expect(update).toMatch(/client_id = NULL/);
    expect(update).toMatch(/certificate_encrypted = NULL/);
    expect(update).toMatch(/private_key_encrypted = NULL/);
    expect(update).toMatch(/certificate_thumbprint = NULL/);
    expect(update).toMatch(/certificate_expires_at = NULL/);
    expect(update).not.toContain("hash_key_encrypted");
    expect(sqlCalls().some((sql) => /DELETE/.test(sql))).toBe(false);
  });

  it("hashKeyFor seeds the stored key from env COPILOT_USAGE_HASH_KEY", async () => {
    process.env.COPILOT_USAGE_HASH_KEY = "  deployment-hash-key  ";
    let seeded: string | undefined;
    mockQuery.mockImplementation(async (sql: string, options: { replacements?: any }) => {
      if (/^\s*SELECT[\s\S]*FROM copilot_usage_credentials/.test(sql)) return [];
      if (/INSERT INTO copilot_usage_credentials/.test(sql)) {
        seeded = options.replacements.hashKey;
        return [[{ hash_key_encrypted: seeded }], 1];
      }
      return [[], 0];
    });
    expect(await hashKeyFor(ORG)).toBe("deployment-hash-key");
    expect(decrypt(seeded!)).toBe("deployment-hash-key");
  });

  it("hashKeyFor uses the stored key when env differs, and warns once", async () => {
    process.env.COPILOT_USAGE_HASH_KEY = "changed-env-key";
    fakeDb({ credentials: { hash_key_encrypted: encrypt("stored-key") } });
    const orgId = 4242;
    expect(await hashKeyFor(orgId)).toBe("stored-key");
    expect(await hashKeyFor(orgId)).toBe("stored-key");
    expect(sqlCalls().some((sql) => /INSERT/.test(sql))).toBe(false);
    expect(mockLog).toHaveBeenCalledTimes(1);
    const [level, message] = mockLog.mock.calls[0];
    expect(level).toBe("warn");
    expect(message).not.toContain("stored-key");
    expect(message).not.toContain("changed-env-key");
  });

  it("hashKeyFor in a process without env reads the key another process seeded from env", async () => {
    // The API had COPILOT_USAGE_HASH_KEY and stored it; the worker has none.
    fakeDb({ credentials: { hash_key_encrypted: encrypt("deployment-hash-key") } });
    expect(await hashKeyFor(ORG)).toBe("deployment-hash-key");
    expect(sqlCalls().some((sql) => /INSERT/.test(sql))).toBe(false);
    expect(mockLog).not.toHaveBeenCalled();
  });

  it("hashKeyFor returns the stored key", async () => {
    fakeDb({ credentials: { hash_key_encrypted: encrypt("stored-key") } });
    expect(await hashKeyFor(ORG)).toBe("stored-key");
    expect(sqlCalls().some((sql) => /INSERT/.test(sql))).toBe(false);
  });

  it("hashKeyFor generates once and re-reads after a conflict", async () => {
    // Two callers both find no key. The first insert stores its key; the second finds the
    // row taken, gets no row back and re-reads the stored key, never its own.
    let stored: string | undefined;
    mockQuery.mockImplementation(async (sql: string, options: { replacements?: any }) => {
      if (/^\s*SELECT[\s\S]*FROM copilot_usage_credentials/.test(sql)) {
        return stored ? [{ hash_key_encrypted: stored }] : [];
      }
      if (/INSERT INTO copilot_usage_credentials/.test(sql)) {
        expect(sql).toMatch(/ON CONFLICT \(organization_id\)/);
        if (!stored) {
          stored = options.replacements.hashKey;
          return [[{ hash_key_encrypted: stored }], 1];
        }
        return [[], 0];
      }
      return [[], 0];
    });

    // Both read before either writes.
    const reads = mockQuery.getMockImplementation()!;
    let pendingReads = 0;
    mockQuery.mockImplementation(async (sql: string, options: unknown) => {
      if (/^\s*SELECT/.test(sql) && pendingReads < 2) {
        pendingReads += 1;
        return [];
      }
      return reads(sql, options);
    });

    const [first, second] = await Promise.all([hashKeyFor(ORG), hashKeyFor(ORG)]);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(decrypt(stored!)).toBe(first);
  });

  it("hashKeyFor gives concurrent first callers the same env-seeded key", async () => {
    process.env.COPILOT_USAGE_HASH_KEY = "deployment-hash-key";
    let stored: string | undefined;
    let pendingReads = 0;
    mockQuery.mockImplementation(async (sql: string, options: { replacements?: any }) => {
      if (/^\s*SELECT[\s\S]*FROM copilot_usage_credentials/.test(sql)) {
        if (pendingReads < 2) {
          pendingReads += 1;
          return [];
        }
        return stored ? [{ hash_key_encrypted: stored }] : [];
      }
      if (/INSERT INTO copilot_usage_credentials/.test(sql)) {
        // COALESCE keeps the first stored value, and DO UPDATE returns it to both.
        stored = stored ?? options.replacements.hashKey;
        return [[{ hash_key_encrypted: stored }], 1];
      }
      return [[], 0];
    });
    const [first, second] = await Promise.all([hashKeyFor(ORG), hashKeyFor(ORG)]);
    expect(first).toBe("deployment-hash-key");
    expect(second).toBe(first);
  });

  it("hashKeyFor keeps an existing key on a row without one", async () => {
    fakeDb({ credentials: { client_id: CLIENT_ID, hash_key_encrypted: null } });
    const stored = encrypt("a".repeat(64));
    mockQuery.mockImplementationOnce(async () => [{ hash_key_encrypted: null }]);
    mockQuery.mockImplementationOnce(async (sql: string) => {
      expect(sql).toMatch(/COALESCE\(copilot_usage_credentials\.hash_key_encrypted/);
      return [[{ hash_key_encrypted: stored }], 1];
    });
    expect(await hashKeyFor(ORG)).toBe("a".repeat(64));
  });

  it("uses a lowercase hex SHA-256 thumbprint", () => {
    expect(certificateThumbprint(new X509Certificate(CERT))).toBe(THUMBPRINT);
    expect(THUMBPRINT).toMatch(/^[0-9a-f]{64}$/);
  });
});
