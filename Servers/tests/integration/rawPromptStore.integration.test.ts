/**
 * The restricted prompt store against a real database and the AI Gateway's own
 * code: its settings and raw prompt routers and its middleware run in a Python
 * process next to this test, and the backend calls it over HTTP. The switch goes
 * through the two settings controllers; listing and reading originals through
 * the real token check, permission middleware and routes.
 *
 * LOCAL ONLY, not in the CI integration allowlist: it needs the AI Gateway's
 * tables (alembic head, a0030 or later) and its Python environment. Run it
 * against a scratch database, with GATEWAY_PYTHON naming that environment's
 * interpreter:
 *
 *   cd AIGateway/src && DB_NAME=<scratch db> alembic upgrade head
 *   cd Servers && DB_NAME=<scratch db> NODE_ENV=test GATEWAY_PYTHON=<python> \
 *     npm run test:integration -- --runTestsByPath tests/integration/rawPromptStore.integration.test.ts
 */

import { spawn, type ChildProcess } from "child_process";
import { randomBytes, randomUUID } from "crypto";
import express from "express";
import { createServer, type AddressInfo } from "net";
import { join } from "path";
import request from "supertest";
import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { updateGuardrailSettings } from "../../controllers/aiGatewaySettings.ctrl";
import { updateFeatureSettings } from "../../controllers/featureSettings.ctrl";
import {
  deleteAiGatewayDemoData,
  insertAiGatewayDemoData,
} from "../../infrastructure.layer/driver/aiGatewayDemoData";
import rawPromptsRoutes from "../../routes/v1/rawPrompts.route";
import { isRawPromptStoreOn } from "../../services/rawPromptStore.service";
import { updateFeatureSettingsQuery } from "../../utils/featureSettings.utils";
import { verifyChain } from "../../utils/auditLedger.utils";
import { i18nMiddleware } from "../../middleware/i18n.middleware";
import { generateApiToken, generateToken } from "../../utils/jwt.utils";
import { invalidateRoleMapCache } from "../../utils/roleMap";
import { createApiTokenQuery, hashApiToken } from "../../utils/tokens.utils";
import { createTestOrganization, createTestUser } from "./helpers";

/** The commands of the auth context cache, in memory: no Redis is needed. */
jest.mock("../../database/redis", () => {
  const values = new Map<string, string>();
  const client: any = {
    status: "ready",
    mget: async (...keys: string[]) => keys.map((key) => values.get(key) ?? null),
    setex: async (key: string, _seconds: number, value: string) => {
      values.set(key, value);
      return "OK";
    },
    on: () => client,
    duplicate: () => client,
  };
  return { __esModule: true, default: client, REDIS_URL: "redis://127.0.0.1:1" };
});

jest.setTimeout(120000);

const LABEL = '"Keep original prompts in a restricted store"';
const READ = "gatewayRawPrompts.read";

/**
 * The gateway's settings and raw prompt routes as app.py mounts them. Left out:
 * the notification to other Admins and the redaction worker, which come after
 * the save and need more of the gateway. /test/seal encrypts a prompt with the
 * gateway's own code, for the rows this test puts into the store.
 */
const GATEWAY = `
import sys
from uuid import UUID
import uvicorn
from fastapi import Body, FastAPI
import routers.guardrails_crud as settings_router
import routers.raw_prompts as raw_prompts_router
from middlewares.auth import include_internal_router
from middlewares.send_limit import SendLimitMiddleware
from middlewares.tenant import TenantMiddleware
from services import raw_prompt_crypto

async def nothing(*args, **kwargs):
    return None

settings_router.notify_config_change = nothing
settings_router.log_redaction.ensure_started = nothing
app = FastAPI()
app.add_middleware(TenantMiddleware)
app.add_middleware(SendLimitMiddleware)
include_internal_router(app, settings_router.router)
include_internal_router(app, raw_prompts_router.router)

@app.post("/test/seal")
async def seal(org: int = Body(), ref: UUID = Body(), payload: dict = Body()):
    return raw_prompt_crypto.seal(org, ref, payload)

uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")
`;

let gateway: ChildProcess | undefined;
let org: number;
let admin: number;

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startGateway(): Promise<void> {
  const python = process.env.GATEWAY_PYTHON;
  if (!python) throw new Error("Set GATEWAY_PYTHON to the AI Gateway's Python interpreter");
  const port = await freePort();
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${port}`;
  process.env.AI_GATEWAY_INTERNAL_KEY = "raw-prompt-store-test";
  let output = "";
  const child = spawn(python, ["-c", GATEWAY, String(port)], {
    cwd: join(__dirname, "../../../AIGateway/src"),
    env: {
      ...process.env,
      PYTHONPATH: ".",
      PYTHONDONTWRITEBYTECODE: "1",
      RAW_PROMPT_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  gateway = child;
  child.stderr!.on("data", (chunk) => (output += chunk));
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) break;
    // Any answer will do: the route list of this small app has no /health.
    if (await fetch(`${process.env.AI_GATEWAY_URL}/health`).catch(() => null)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The AI Gateway did not start: ${output.slice(-2000)}`);
}

async function select<T = any>(sql: string, replacements: Record<string, unknown> = {}) {
  return (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT })) as T[];
}

async function call(
  handler: (req: any, res: any) => Promise<any>,
  body: object,
  role = "Admin",
): Promise<{ status: number; body: any }> {
  const answer = { status: 0, body: undefined as any };
  const res = {
    status: (status: number) => ((answer.status = status), res),
    json: (json: unknown) => ((answer.body = json), res),
    send: (text: unknown) => ((answer.body = text), res),
  };
  await handler({ userId: admin, organizationId: org, role, t: (key: string) => key, body }, res);
  return answer;
}
const store = (on: boolean, more: object = {}) =>
  call(updateGuardrailSettings, { store_raw_prompts: on, ...more });
const ledger = (on: boolean, more: object = {}) =>
  call(updateFeatureSettings, { audit_ledger_enabled: on, ...more });

async function ledgerOn(): Promise<boolean> {
  const rows = await select(
    `SELECT audit_ledger_enabled AS "on" FROM feature_settings WHERE organization_id = :org`,
    { org },
  );
  return rows.every((row) => row.on);
}

/** The switch's own entries and those naming roles, oldest first. */
async function entries(): Promise<string[]> {
  const rows = await select(
    `SELECT description FROM audit_ledger
      WHERE organization_id = :org AND entity_type IN ('raw_prompt_store', 'role') ORDER BY id`,
    { org },
  );
  return rows.map((row) => row.description);
}

async function customRole(organizationId: number, name: string, allowed: boolean) {
  const [role] = await select<{ id: number }>(
    `INSERT INTO roles (name, description, organization_id) VALUES (:name, '', :organizationId)
     RETURNING id`,
    { name, organizationId },
  );
  await sequelize.query(
    `INSERT INTO role_permissions (organization_id, role_id, permission_key, allowed)
     VALUES (:organizationId, :role, '${READ}', :allowed)`,
    { replacements: { organizationId, role: role.id, allowed } },
  );
  return role.id;
}

/** Runs `work` in a transaction that is undone. */
async function undone(work: (t: Transaction) => Promise<void>): Promise<void> {
  const t = await sequelize.transaction();
  try {
    await work(t);
  } finally {
    await t.rollback();
  }
}

beforeAll(startGateway);
beforeEach(async () => {
  org = await createTestOrganization();
  const role = await customRole(org, "Member", false);
  admin = await createTestUser(org, role, `raw-store-${org}@example.com`, "x");
});
afterAll(async () => {
  gateway?.kill();
  await sequelize.close();
});

it("switches the store on and off with one entry each, and saves the other fields", async () => {
  const on = await store(true, { log_request_body: true });
  expect(on.status).toBe(200);
  expect(on.body.settings).toMatchObject({ store_raw_prompts: true, log_request_body: true });
  expect(await isRawPromptStoreOn(org)).toBe(true);

  // Every value sent back, as a settings page does.
  expect((await store(true, { log_request_body: false })).status).toBe(200);
  expect((await store(false)).status).toBe(200);
  expect(await isRawPromptStoreOn(org)).toBe(false);

  expect(await entries()).toEqual([`Switched on ${LABEL}`, `Switched off ${LABEL}`]);
  expect((await verifyChain(org)).status).toBe("intact");
});

it("records the roles that hold the permission, of this organization only", async () => {
  await ledger(false);
  await customRole(org, "Investigators", true);
  await customRole(await createTestOrganization(), "Elsewhere", true);
  await ledger(true);

  expect((await store(true)).status).toBe(200);

  expect(await entries()).toEqual([
    `Switched on ${LABEL}`,
    'Role Investigators can "Read original AI Gateway prompts"',
  ]);
});

it("keeps the store off while the ledger is off", async () => {
  await ledger(false);
  const answer = await store(true, { log_request_body: true });
  expect(answer).toMatchObject({ status: 409, body: { detail: { code: "audit_ledger_off" } } });
  expect(await isRawPromptStoreOn(org)).toBe(false);
  expect(await entries()).toEqual([]);
});

it("passes the gateway's refusal on and records it", async () => {
  const answer = await store(true, { log_retention_days: 0 });
  expect(answer.status).toBe(400);
  expect(answer.body.detail).toContain("log_retention_days must be an integer");
  expect(await entries()).toEqual([`Switched on ${LABEL}`, `Switching on ${LABEL} failed`]);
  expect(await isRawPromptStoreOn(org)).toBe(false);
});

it("leaves open what became of a save that is committed after the backend stopped waiting", async () => {
  const change = await sequelize.transaction();
  const timeout = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("timeout")), 1000);
    return controller.signal;
  });
  try {
    await updateFeatureSettingsQuery(org, { lifecycle_enabled: true }, change);
    expect((await store(true)).status).toBe(502);
    expect(await isRawPromptStoreOn(org)).toBe(false);
  } finally {
    timeout.mockRestore();
    await change.commit();
  }
  for (let i = 0; i < 100 && !(await isRawPromptStoreOn(org)); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(await isRawPromptStoreOn(org)).toBe(true);
  expect(await entries()).toEqual([
    `Switched on ${LABEL}`,
    `Switching on ${LABEL} could not be confirmed`,
  ]);
});

it("records a switch the gateway gave up", async () => {
  const change = await sequelize.transaction();
  try {
    await updateFeatureSettingsQuery(org, { lifecycle_enabled: true }, change);
    const answer = await store(true);
    expect(answer).toMatchObject({
      status: 503,
      body: { detail: { code: "raw_prompt_store_busy" } },
    });
  } finally {
    await change.commit();
  }
  expect(await isRawPromptStoreOn(org)).toBe(false);
  expect(await entries()).toEqual([`Switched on ${LABEL}`, `Switching on ${LABEL} failed`]);
});

it("keeps the ledger on while the store is on", async () => {
  await store(true);
  const answer = await ledger(false, { lifecycle_enabled: false });
  expect(answer).toMatchObject({ status: 409, body: { code: "raw_prompt_store_on" } });
  expect(await select(`SELECT 1 FROM feature_settings WHERE organization_id = ${org}`)).toEqual([]);

  await store(false);
  expect((await ledger(false)).status).toBe(200);
  expect(await ledgerOn()).toBe(false);
});

it("never ends with the store on and the ledger off when both are switched at once", async () => {
  const outcomes = new Set<string>();
  for (let round = 0; round < 20; round++) {
    // The switch has an entry to write first, so the ledger's change starts at
    // different moments of it.
    const later = new Promise((resolve) => setTimeout(resolve, round * 2));
    const [on, off] = await Promise.all([store(true), later.then(() => ledger(false))]);

    const state = { store: await isRawPromptStoreOn(org), ledger: await ledgerOn() };
    expect(state).not.toEqual({ store: true, ledger: false });
    expect([on.status, off.status].sort()).toEqual([200, 409]);
    outcomes.add(on.status === 200 ? "store on" : "ledger off");

    await store(false);
    await ledger(true);
  }
  // Both sides won at least once, or the rounds did not meet.
  expect([...outcomes].sort()).toEqual(["ledger off", "store on"]);
});

it("makes the gateway wait for a change of the ledger, and see it", async () => {
  const change = await sequelize.transaction();
  try {
    await updateFeatureSettingsQuery(org, { audit_ledger_enabled: false }, change);
    const switching = store(true);
    for (let i = 0; ; i++) {
      const [{ waiting }] = await select<{ waiting: string }>(
        `SELECT count(*) AS waiting FROM pg_locks l JOIN pg_database d ON d.oid = l.database
          WHERE d.datname = current_database() AND l.locktype = 'advisory' AND NOT l.granted`,
      );
      if (Number(waiting) > 0) break;
      expect(i).toBeLessThan(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await change.commit();

    const answer = await switching;
    expect(answer).toMatchObject({ status: 409, body: { detail: { code: "audit_ledger_off" } } });
    expect(await isRawPromptStoreOn(org)).toBe(false);
  } finally {
    if (!(change as any).finished) await change.rollback();
  }
});

it("has one entry per change, the last one saying what is stored, when Admins switch at once", async () => {
  for (let round = 0; round < 10; round++) {
    const answers = await Promise.all([store(true), store(false), store(true), store(false)]);
    for (const { status, body } of answers) {
      if (status !== 200) expect(body.detail.code).toBe("raw_prompt_store_busy");
    }
    const last = (await entries()).pop();
    expect(last).toBe(`Switched ${(await isRawPromptStoreOn(org)) ? "on" : "off"} ${LABEL}`);
  }
  // On, off, on, ...: a second entry for the same change would break the turn.
  const all = await entries();
  expect(all).toEqual(all.map((_, i) => `Switched ${i % 2 ? "off" : "on"} ${LABEL}`));
});

it("reads off without the gateway's column or table, and works as before", async () => {
  for (const drop of [
    "ALTER TABLE ai_gateway_guardrail_settings DROP COLUMN store_raw_prompts CASCADE",
    "DROP TABLE ai_gateway_guardrail_settings CASCADE",
  ]) {
    await undone(async (t) => {
      await sequelize.query(drop, { transaction: t });
      expect(await isRawPromptStoreOn(org, t)).toBe(false);
      const saved = await updateFeatureSettingsQuery(org, { audit_ledger_enabled: false }, t);
      expect(saved.audit_ledger_enabled).toBe(false);
    });
  }
});

it("does not read off when the database role may not read the setting", async () => {
  await undone(async (t) => {
    await sequelize.query("GRANT USAGE ON SCHEMA verifywise TO pg_monitor", { transaction: t });
    await sequelize.query("SET LOCAL ROLE pg_monitor", { transaction: t });
    await expect(isRawPromptStoreOn(org, t)).rejects.toThrow("permission denied");
  });
});

it("resets only the demo's settings when demo data is deleted while the store is on", async () => {
  const table = "ai_gateway_guardrail_settings";
  const settings = async () =>
    (await select<any>(`SELECT * FROM ${table} WHERE organization_id = ${org}`))[0];
  await sequelize.transaction((t) => insertAiGatewayDemoData(org, admin, t));
  expect(await settings()).toMatchObject({ log_request_body: true, log_response_body: true });
  // Not the demo's: the switch, and settings the demo leaves alone.
  const own = { spend_log_retention_days: 30, raw_prompt_retention_days: 7 };
  expect((await store(true, own)).status).toBe(200);
  const written = await entries();

  await sequelize.transaction((t) => deleteAiGatewayDemoData(org, t));

  expect(await settings()).toMatchObject({
    ...own,
    store_raw_prompts: true,
    log_request_body: false,
    log_response_body: false,
    log_retention_days: 90,
    pii_on_error: "block",
    cache_global_enabled: true,
  });
  expect(await entries()).toEqual(written);

  // The row is the organization's now, also with the demo's values in it.
  await store(false, { log_request_body: true, log_response_body: true });
  await sequelize.transaction((t) => deleteAiGatewayDemoData(org, t));
  expect(await settings()).toMatchObject({ ...own, log_request_body: true });
});

it("deletes the demo's settings while the store is off", async () => {
  await sequelize.transaction((t) => insertAiGatewayDemoData(org, admin, t));
  await sequelize.transaction((t) => deleteAiGatewayDemoData(org, t));
  expect(
    await select(`SELECT 1 FROM ai_gateway_guardrail_settings WHERE organization_id = ${org}`),
  ).toEqual([]);
});

describe("listing and reading originals", () => {
  const ROUTE = "/api/v1/ai-gateway/raw-prompts";
  const TEXT = "the patient in bed 12 is called Rosalind";
  const app = express();
  app.use(express.json());
  app.use(i18nMiddleware);
  app.use(ROUTE, rawPromptsRoutes);

  let role: number;
  let person: number;
  let session: string;

  const tokenOf = (id: number, roleName: string) => ({
    id,
    email: `reader-${org}@example.com`,
    organizationId: org,
    roleName,
  });
  const list = (token = session, query = "") =>
    request(app).get(`${ROUTE}${query}`).set("Authorization", `Bearer ${token}`);
  const read = (ref: string, token = session) =>
    request(app).post(`${ROUTE}/${ref}/read`).set("Authorization", `Bearer ${token}`).send({});

  /** Puts a prompt into the store of an organization, encrypted by the gateway. */
  async function keep(organizationId: number, endpointId: number | null = null) {
    const ref = randomUUID();
    const answer = await fetch(`${process.env.AI_GATEWAY_URL}/test/seal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        org: organizationId,
        ref,
        payload: { messages: [{ role: "user", content: TEXT }], template_values: null },
      }),
    });
    const [content, fingerprint] = (await answer.json()) as [string, string];
    const [{ id }] = await select<{ id: string }>(
      `INSERT INTO ai_gateway_raw_prompts (organization_id, ref, source, endpoint_id, model, user_id,
         guardrail_outcome, key_fingerprint, content, requested_at)
       VALUES (:organizationId, :ref, 'app', :endpointId, 'gpt-4o', :person, 'blocked', :fingerprint,
         :content, '2026-12-24T09:15:00Z') RETURNING id`,
      { organizationId, ref, endpointId, person, fingerprint, content },
    );
    return { id: Number(id), ref };
  }

  const readings = () =>
    select(
      `SELECT user_id, event_type, entity_id, description FROM audit_ledger
        WHERE organization_id = :org AND entity_type = 'ai_gateway_raw_prompt' ORDER BY id`,
      { org },
    );

  beforeEach(async () => {
    const name = `Investigators ${org}`;
    role = await customRole(org, name, true);
    invalidateRoleMapCache();
    person = await createTestUser(org, role, `reader-${org}@example.com`, "x");
    session = generateToken(tokenOf(person, name))!;
    expect((await store(true)).status).toBe(200);
  });

  it("reads with one entry each time, and the same way with an API token", async () => {
    const { id, ref } = await keep(org, 2147483000); // no endpoint has this id
    const apiToken = generateApiToken(tokenOf(person, `Investigators ${org}`), 1)!;
    await sequelize.transaction(async (t) =>
      createApiTokenQuery(
        {
          name: "reader",
          token: await hashApiToken(apiToken),
          expires_at: new Date(Date.now() + 3600_000),
          created_by: person,
        },
        org,
        t,
      ),
    );

    for (const token of [session, apiToken]) {
      const listed = await list(token, "?outcome=blocked&limit=5");
      expect(listed.status).toBe(200);
      expect(listed.body.data).toMatchObject({
        rows: [{ id, ref, source: "app", model: "gpt-4o", user_id: person, endpoint_name: null }],
        next_before_id: null,
        endpoints: expect.any(Array),
      });
      expect(JSON.stringify(listed.body)).not.toContain("Rosalind");
    }
    expect(await readings()).toEqual([]);

    for (const token of [session, session, apiToken]) {
      const answer = await read(ref, token);
      expect(answer.status).toBe(200);
      expect(answer.headers["cache-control"]).toBe("no-store");
      expect(answer.body.data).toMatchObject({
        id,
        ref,
        guardrail_outcome: "blocked",
        messages: [{ role: "user", content: TEXT }],
      });
    }
    const entry = {
      user_id: person,
      event_type: "Read",
      entity_id: id,
      description: `Read original prompt ${ref}, requested at 2026-12-24T09:15:00.000Z, endpoint 2147483000 since deleted`,
    };
    expect(await readings()).toEqual([entry, entry, entry]);
    expect((await verifyChain(org)).status).toBe("intact");
    const [{ held }] = await select(
      `SELECT count(*)::int AS held FROM audit_ledger l WHERE l::text LIKE '%Rosalind%'`,
    );
    expect(held).toBe(0);
  });

  it("keeps organizations apart", async () => {
    const elsewhere = await keep(await createTestOrganization());
    expect((await list()).body.data.rows).toEqual([]);
    const answer = await read(elsewhere.ref);
    expect(answer.status).toBe(404);
    expect(answer.body.data.code).toBe("not_stored");
    expect(await readings()).toEqual([]);
  });

  /** Straight in the database, so that this process still has the old state in its caches. */
  it.each([
    [
      "the permission is taken from the role",
      () => sequelize.query(`UPDATE role_permissions SET allowed = false WHERE role_id = ${role}`),
    ],
    [
      "the person gets another role",
      async () => {
        const other = await customRole(org, `Others ${org}`, false);
        await sequelize.query(
          `UPDATE organization_members SET role_id = ${other} WHERE user_id = ${person}`,
        );
      },
    ],
    [
      "the person becomes an Admin",
      () =>
        sequelize.query(`UPDATE organization_members SET role_id = 1 WHERE user_id = ${person}`),
    ],
  ])("refuses at once when %s", async (_name, change) => {
    const { ref } = await keep(org);
    expect((await read(ref)).status).toBe(200);
    await change();
    expect((await read(ref)).status).toBe(403);
    expect((await list()).status).toBe(403);
    expect(await readings()).toHaveLength(1);
  });

  it("refuses an Admin", async () => {
    const { ref } = await keep(org);
    const boss = await createTestUser(org, 1, `boss-${org}@example.com`, "x");
    const token = generateToken(tokenOf(boss, "Admin"))!;
    expect((await list(token)).status).toBe(403);
    expect((await read(ref, token)).status).toBe(403);
  });

  it("passes the gateway's refusals on without an entry", async () => {
    const { ref } = await keep(org);
    const other = await keep(org);
    // The text of another prompt: it opens only under its own reference.
    await sequelize.query(
      `UPDATE ai_gateway_raw_prompts SET content =
         (SELECT content FROM ai_gateway_raw_prompts WHERE ref = '${ref}')
        WHERE ref = '${other.ref}'`,
    );
    const unreadable = await read(other.ref);
    expect(unreadable.status).toBe(409);
    expect(unreadable.body.data.code).toBe("unreadable");

    await store(false);
    const off = await read(ref);
    expect(off.status).toBe(409);
    expect(off.body.data.code).toBe("store_off");
    expect(await readings()).toEqual([]);
  });

  it("answers no prompt without an entry when the ledger is switched off", async () => {
    const { ref } = await keep(org);
    await sequelize.query(
      `INSERT INTO feature_settings (organization_id, audit_ledger_enabled) VALUES (${org}, false)`,
    );
    // The setting is cached for 30 seconds. Until then the entry is still written.
    expect((await read(ref)).status).toBe(200);
    expect(await readings()).toHaveLength(1);

    const now = Date.now;
    const later = jest.spyOn(Date, "now").mockImplementation(() => now() + 31_000);
    try {
      const answer = await read(ref);
      expect(answer.status).toBe(409);
      expect(answer.body.data.code).toBe("audit_ledger_off");
    } finally {
      later.mockRestore();
    }
    expect(await readings()).toHaveLength(1);
  });

  it("is refused by the gateway when it comes through the general proxy", async () => {
    const { ref } = await keep(org);
    const headers = {
      "x-internal-key": process.env.AI_GATEWAY_INTERNAL_KEY!,
      "x-organization-id": String(org),
      "x-verifywise-proxy": "1",
    };
    const url = `${process.env.AI_GATEWAY_URL}/internal/raw-prompts`;
    expect((await fetch(url, { headers })).status).toBe(403);
    expect((await fetch(`${url}/${ref}/open`, { method: "POST", headers })).status).toBe(403);
  });
});
