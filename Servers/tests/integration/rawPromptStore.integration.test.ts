/**
 * The switch of the restricted prompt store against a real database and the AI
 * Gateway's own settings code: its router, middleware and save run in a Python
 * process next to this test, and the two settings controllers call it over HTTP.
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
import { randomBytes } from "crypto";
import { createServer, type AddressInfo } from "net";
import { join } from "path";
import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { updateGuardrailSettings } from "../../controllers/aiGatewaySettings.ctrl";
import { updateFeatureSettings } from "../../controllers/featureSettings.ctrl";
import {
  deleteAiGatewayDemoData,
  insertAiGatewayDemoData,
} from "../../infrastructure.layer/driver/aiGatewayDemoData";
import { isRawPromptStoreOn } from "../../services/rawPromptStore.service";
import { updateFeatureSettingsQuery } from "../../utils/featureSettings.utils";
import { verifyChain } from "../../utils/auditLedger.utils";
import { createTestOrganization, createTestUser } from "./helpers";

jest.setTimeout(120000);

const LABEL = '"Keep original prompts in a restricted store"';
const READ = "gatewayRawPrompts.read";

/**
 * The gateway's settings routes as app.py mounts them. Left out: the
 * notification to other Admins and the redaction worker, which come after the
 * save and need more of the gateway.
 */
const GATEWAY = `
import sys
import uvicorn
from fastapi import FastAPI
import routers.guardrails_crud as settings_router
from middlewares.auth import include_internal_router
from middlewares.tenant import TenantMiddleware

async def nothing(*args, **kwargs):
    return None

settings_router.notify_config_change = nothing
settings_router.log_redaction.ensure_started = nothing
app = FastAPI()
app.add_middleware(TenantMiddleware)
include_internal_router(app, settings_router.router)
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
