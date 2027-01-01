jest.setTimeout(120000);

/**
 * Every webhook event type, stored by the request a user's save really makes.
 *
 * Each case compares everything the save stored: an extra or a doubled event
 * fails it as much as a missing one. The cases over REST sign in for real, so
 * with row-level security on they run as the runtime role. The Jira sync calls
 * its job directly. The job sets no organization scope, so the test setup runs
 * it on the owner connection (rlsOwnerRouting.ts): it says nothing about RLS.
 */

// Saving a Jira connection encrypts its token, and the algorithm is read at import.
process.env.ENCRYPTION_ALGORITHM ??= "aes-256-cbc";

// An Advisor proposal is also cached in Redis, and without a server the real
// client waits for ever. The setup's own mock comes after these imports; loading
// it first would replace the audit ledger too, which is checked here.
jest.mock("../../../database/redis", () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn().mockResolvedValue("OK"),
    publish: jest.fn().mockResolvedValue(1),
    on: jest.fn().mockReturnThis(),
  },
}));

// The committed events must not reach the queue of a running application.
jest.mock("../../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));

import { QueryTypes } from "sequelize";
import type { Server } from "http";
import { availableRiskTools } from "../../../advisor/functions/riskFunctions";
import { aiActionFilers } from "../../../advisor/aiActions";
import { writeToolExecutors } from "../../../advisor/confirmation/createWriteTool";
import { sequelize } from "../../../database/db";
import { JiraAssetsClient } from "../../../extensions/jira-assets/jira.client";
import { saveConfig } from "../../../extensions/jira-assets/jiraAssets.service";
import { jiraAssetsSyncProvider } from "../../../extensions/jira-assets/jiraAssets.syncProvider";
import { runExtensionSyncJob } from "../../../extensions/sync-engine/jobs";
import { registerSyncProvider } from "../../../extensions/sync-engine/registry";
import { isRlsEnforcementEnabled } from "../../../middleware/rls.middleware";
import { WEBHOOK_EVENT_TYPES } from "../../../services/webhooks/webhookEvents";
import * as logHelper from "../../../utils/logger/logHelper";
import {
  createTestIncident,
  createTestModelInventory,
  createTestModelRisk,
  createTestProject,
  createTestRisk,
  createTestVendor,
  createTestVendorRisk,
} from "../../factories";
import {
  cleanupDatabase,
  createTestOrganization,
  createTestUser,
  seedFrameworks,
  turnWebhooksOn,
} from "../helpers";
import { createTestApp, testRequest } from "../setup";

type Method = "post" | "put" | "patch" | "delete";

interface StoredEvent {
  type: string;
  record: string;
  id: number;
  /** "user:12", or "system". */
  actor: string;
  fields: string[];
  subject: string | null;
}

const PASSWORD = "Password123!";
/** In every free text a test sends and in both users' names, so a leak can be found. */
const SECRET = "Zelda";

let org: number;
/** Creates records and opens requests. */
let author: number;
/** Edits and deletes records and decides requests. */
let colleague: number;
let app: Server;
const tokens = new Map<number, string>();
/** Every text the current test sent in a request. */
let sentTexts: string[] = [];

const select = <T extends object>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

const textsIn = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(textsIn);
};

const forget = () => sequelize.query("DELETE FROM webhook_events");

/** Sends a request as a signed-in user and returns its answer. */
const send = async (
  userId: number,
  method: Method,
  path: string,
  body: Record<string, unknown> = {},
) => {
  // A request's entity_type is a type name, which its event does carry.
  const { entity_type: _typeName, ...values } = body;
  sentTexts.push(...textsIn(values));
  // A client of its own, so that no session cookie comes with the token.
  const res = await testRequest(app)
    [method](path)
    .set({ Authorization: `Bearer ${tokens.get(userId)}` })
    .send(body);
  if (res.status >= 300) {
    throw new Error(`${method} ${path} answered ${res.status}: ${JSON.stringify(res.body)}`);
  }
  return res.body.data;
};

/** Everything stored since `forget`, after checking that no row holds a value. */
const stored = async (): Promise<StoredEvent[]> => {
  const rows = await select<{ event: Record<string, any>; row: string }>(
    `SELECT to_jsonb(e) AS event, to_jsonb(e)::text AS row FROM webhook_events e
      ORDER BY event_type, record_id`,
  );
  for (const { event, row } of rows) {
    expect(event.organization_id).toBe(org);
    expect(row).not.toContain(SECRET);
    expect(row).not.toContain("@");
    // Shorter texts, such as a version "1", also occur inside ids.
    expect(sentTexts.filter((text) => text.length > 3 && row.includes(text))).toEqual([]);
  }
  return rows.map(({ event }) => ({
    type: event.event_type,
    record: event.record_type,
    id: event.record_id,
    actor: event.actor_type === "user" ? `user:${event.actor_id}` : event.actor_type,
    fields: event.changed_fields,
    subject: event.subject_type && `${event.subject_type}:${event.subject_id}`,
  }));
};

const event = (
  type: string,
  id: number,
  userId: number | null,
  extra: Partial<StoredEvent> = {},
): StoredEvent => ({
  type,
  record: type.startsWith("approval.") ? "approval_request" : type.split(".")[0],
  id,
  actor: userId === null ? "system" : `user:${userId}`,
  fields: [],
  subject: null,
  ...extra,
});

interface RecordRoutes {
  /** The addresses the screens use. */
  path: string;
  deletePath?: string;
  deleteQuery?: string;
  updateMethod: Method;
  create: () => Record<string, unknown> | Promise<Record<string, unknown>>;
  update: Record<string, unknown>;
  /** The keys of the fields that `update` changes, in the order they are stored. */
  fields: string[];
}

const dataset = (extra: Record<string, unknown> = {}) => ({
  name: `${SECRET} dataset`,
  description: `${SECRET} description`,
  version: "1",
  owner: `${SECRET} Quimby`,
  type: "Training",
  function: `${SECRET} function`,
  source: `${SECRET} source`,
  license: `${SECRET} license`,
  format: `${SECRET} format`,
  classification: "Internal",
  contains_pii: true,
  pii_types: `${SECRET} types`,
  status: "Draft",
  status_date: "2024-06-01",
  models: [],
  projects: [],
  ...extra,
});

const ROUTES: Record<string, RecordRoutes> = {
  use_case: {
    path: "/api/v1/projects",
    deleteQuery: "?archive_risks_linked_only_here=false",
    updateMethod: "patch",
    create: () => ({
      project_title: `${SECRET} use case`,
      owner: author,
      start_date: "2024-06-01",
      geography: 1,
      framework: [],
      members: [],
    }),
    update: { project_title: `${SECRET} renamed`, goal: `${SECRET} goal` },
    fields: ["project_title", "goal"],
  },
  risk: {
    path: "/api/projectRisks",
    updateMethod: "put",
    create: () => ({ risk_name: `${SECRET} risk`, risk_owner: author, projects: [] }),
    update: { risk_name: `${SECRET} renamed`, mitigation_plan: `${SECRET} plan` },
    fields: ["risk_name", "mitigation_plan"],
  },
  vendor: {
    path: "/api/v1/vendors",
    deletePath: "/api/vendors",
    updateMethod: "patch",
    create: () => ({
      vendor_name: `${SECRET} vendor`,
      vendor_provides: `${SECRET} hosting`,
      website: "https://zelda.example.com",
      vendor_contact_person: `${SECRET} contact`,
      assignee: author,
      reviewer: author,
      projects: [],
    }),
    update: { vendor_name: `${SECRET} renamed`, website: "https://quimby.example.com" },
    fields: ["vendor_name", "website"],
  },
  vendor_risk: {
    path: "/api/vendorRisks",
    updateMethod: "patch",
    create: async () => ({
      vendor_id: await createTestVendor(org),
      risk_description: `${SECRET} vendor risk`,
      impact_description: `${SECRET} impact`,
      likelihood: "Possible",
      risk_severity: "Moderate",
      action_plan: `${SECRET} plan`,
      action_owner: author,
      risk_level: "Medium risk",
    }),
    update: { risk_description: `${SECRET} reworded`, action_plan: `${SECRET} new plan` },
    fields: ["risk_description", "action_plan"],
  },
  model: {
    path: "/api/v1/model-inventories",
    deletePath: "/api/modelInventory",
    updateMethod: "patch",
    create: () => ({
      provider: `${SECRET} provider`,
      model: `${SECRET} model`,
      version: "1",
      status: "Pending",
      status_date: "2024-06-01T00:00:00.000Z",
    }),
    update: { model: `${SECRET} renamed`, limitations: `${SECRET} limits` },
    fields: ["model", "limitations"],
  },
  model_risk: {
    path: "/api/v1/model-risks",
    deletePath: "/api/modelRisks",
    updateMethod: "patch",
    create: () => ({
      risk_name: `${SECRET} model risk`,
      risk_category: "Performance",
      risk_level: "Low",
      likelihood: "Possible",
      severity: "Minor",
      status: "Open",
      owner: author,
      target_date: "2030-01-01",
      description: `${SECRET} description`,
    }),
    update: { risk_name: `${SECRET} renamed`, mitigation_plan: `${SECRET} plan` },
    fields: ["risk_name", "mitigation_plan"],
  },
  policy: {
    path: "/api/policies",
    updateMethod: "put",
    create: () => ({
      title: `${SECRET} policy`,
      content_html: `<p>${SECRET} body</p>`,
      tags: ["Privacy"],
      next_review_date: "2030-01-15",
    }),
    update: { title: `${SECRET} renamed`, content_html: `<p>${SECRET} new body</p>` },
    fields: ["title", "content_html"],
  },
  incident: {
    path: "/api/ai-incident-managements",
    updateMethod: "patch",
    create: () => ({
      ai_project: `${SECRET} chatbot`,
      type: "Malfunction",
      severity: "Serious",
      occurred_date: "2024-06-23",
      date_detected: "2024-06-24",
      reporter: `${SECRET} Quimby`,
      categories_of_harm: ["Safety"],
      description: `${SECRET} description`,
    }),
    update: { severity: "Very serious", description: `${SECRET} new description` },
    fields: ["severity", "description"],
  },
  task: {
    path: "/api/tasks",
    updateMethod: "put",
    create: () => ({ title: `${SECRET} task`, description: `${SECRET} description` }),
    update: { title: `${SECRET} renamed`, priority: "High" },
    fields: ["title", "priority"],
  },
  training: {
    path: "/api/training",
    updateMethod: "patch",
    create: () => ({
      training_name: `${SECRET} training`,
      duration: "1 hour",
      provider: `${SECRET} provider`,
      department: "Legal",
      status: "Planned",
      numberOfPeople: 4,
      description: `${SECRET} description`,
    }),
    update: { training_name: `${SECRET} renamed`, numberOfPeople: 5 },
    fields: ["training_name", "people"],
  },
  dataset: {
    path: "/api/datasets",
    updateMethod: "patch",
    create: () => dataset(),
    update: dataset({ name: `${SECRET} renamed`, status: "Active" }),
    fields: ["name", "status"],
  },
};

/** The author creates a record of this kind; returns its id. */
const createRecord = async (prefix: string): Promise<number> => {
  const { path, create } = ROUTES[prefix];
  const data = await send(author, "post", path, await create());
  return Number((data.project ?? data).id);
};

/** A vendor workflow with one approver, and a request of the author's on it. */
const openRequest = async () => {
  const workflow = await send(author, "post", "/api/approval-workflows", {
    workflow_title: `${SECRET} sign-off`,
    entity_type: "vendor",
    steps: [{ step_name: "Review", approver_ids: [colleague], requires_all_approvers: false }],
  });
  const vendor = await createTestVendor(org);
  await forget();
  const request = await send(author, "post", "/api/approval-requests", {
    request_name: `${SECRET} request`,
    workflow_id: workflow.id,
    entity_type: "vendor",
    entity_id: vendor,
  });
  return { id: request.id as number, subject: `vendor:${vendor}` };
};

const decide = (outcome: "approved" | "rejected" | "withdrawn") => async () => {
  const action = { approved: "approve", rejected: "reject", withdrawn: "withdraw" }[outcome];
  const { id, subject } = await openRequest();
  await forget();
  const actor = outcome === "withdrawn" ? author : colleague;
  await send(actor, "post", `/api/approval-requests/${id}/${action}`, {
    comments: `${SECRET} comment`,
  });
  return [event(`approval.${outcome}`, id, actor, { subject })];
};

/** Per event type: makes the save and returns exactly what it must have stored. */
const CASES: Record<string, () => Promise<StoredEvent[]>> = {
  ...Object.fromEntries(
    Object.entries(ROUTES).flatMap(([prefix, routes]) => {
      const { path, deletePath = path, deleteQuery = "", updateMethod, update, fields } = routes;
      return [
        [
          `${prefix}.created`,
          async () => {
            await forget();
            const id = await createRecord(prefix);
            return [event(`${prefix}.created`, id, author)];
          },
        ],
        [
          `${prefix}.updated`,
          async () => {
            const id = await createRecord(prefix);
            await forget();
            await send(colleague, updateMethod, `${path}/${id}`, update);
            return [event(`${prefix}.updated`, id, colleague, { fields })];
          },
        ],
        [
          `${prefix}.deleted`,
          async () => {
            const id = await createRecord(prefix);
            await forget();
            await send(colleague, "delete", `${deletePath}/${id}${deleteQuery}`);
            return [event(`${prefix}.deleted`, id, colleague)];
          },
        ],
      ];
    }),
  ),
  "approval.requested": async () => {
    const { id, subject } = await openRequest();
    return [event("approval.requested", id, author, { subject })];
  },
  "approval.approved": decide("approved"),
  "approval.rejected": decide("rejected"),
  "approval.withdrawn": decide("withdrawn"),
};

// In a describe: a file-level afterAll would run after the shared setup has
// closed the database connection.
describe("webhook events by save path", () => {
  beforeAll(async () => {
    await cleanupDatabase();
    await seedFrameworks();
    org = await createTestOrganization();
    await turnWebhooksOn(org);
    app = await createTestApp();
    const signUp = async (name: string) => {
      const email = `${name}-${org}@test.com`;
      const id = await createTestUser(org, 1, email, PASSWORD);
      await sequelize.query("UPDATE users SET name = :name, surname = 'Quimby' WHERE id = :id", {
        replacements: { id, name: SECRET },
      });
      const login = await testRequest(app)
        .post("/api/users/login")
        .send({ email, password: PASSWORD });
      expect(login.status).toBe(202);
      tokens.set(id, login.body.data.token);
      return id;
    };
    author = await signUp("author");
    colleague = await signUp("colleague");
    await sequelize.query(
      `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret, status)
       VALUES (:org, 'Receiver', 'https://example.com/hook', ARRAY[:types], 'x', 'enabled')`,
      { replacements: { org, types: [...WEBHOOK_EVENT_TYPES] } },
    );
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  beforeEach(() => {
    sentTexts = [];
  });

  it("has a case for every event type", () => {
    expect(WEBHOOK_EVENT_TYPES.filter((type) => !CASES[type])).toEqual([]);
  });

  it.each(Object.keys(CASES))("%s", async (type) => {
    const expected = await CASES[type]();
    expect(await stored()).toEqual(expected);
    expect(expected.map((e) => e.type)).toContain(type);
  });

  it("an Advisor risk edit is stored once, as the change of the person who asked", async () => {
    const risk = await createTestRisk(org, { risk_owner: author });
    await forget();
    const proposal = (await availableRiskTools.agent_update_risk(
      { risk_id: risk, risk_name: `${SECRET} edited`, _userId: author },
      org,
    )) as any;
    expect(await stored()).toEqual([]);

    const [{ id }] = await select<{ id: string }>(
      `SELECT id FROM ai_action_approvals
        WHERE organization_id = :org AND state = 'pending_approval'`,
      { org },
    );
    expect(JSON.stringify(proposal)).toContain(id);
    await send(colleague, "post", `/api/ai-approvals/${id}/approve`);
    expect(await stored()).toEqual([
      event("risk.updated", risk, author, { fields: ["risk_name"] }),
    ]);
  });

  it("an approved AI action that creates a task stores the task and no approval", async () => {
    await forget();
    const { approvalRequestId: request } = (await aiActionFilers.agent_create_task(
      {
        title: `${SECRET} task`,
        description: `${SECRET} description`,
        priority: "High",
        status: "Open",
        due_date: "2030-01-01",
        assignees: [author],
      },
      org,
      author,
    )) as any;
    await send(colleague, "post", `/api/approval-requests/${request}/approve`, {
      comments: `${SECRET} comment`,
    });

    const [task] = await select<{ id: number }>(
      "SELECT id FROM tasks WHERE organization_id = :org ORDER BY id DESC LIMIT 1",
      { org },
    );
    expect(await stored()).toEqual([event("task.created", task.id, author)]);
  });

  it("a Jira sync stores what it creates and renames as the system's", async () => {
    registerSyncProvider(jiraAssetsSyncProvider);
    await saveConfig(org, author, {
      jira_base_url: "https://example.atlassian.net",
      workspace_id: "12345678-1234-1234-1234-123456789012",
      email: "jira@example.com",
      api_token: "token",
      deployment_type: "cloud",
      selected_object_type_id: "42",
    });
    await sequelize.query(
      `INSERT INTO extension_enablements (organization_id, extension_id, enabled, enabled_at)
       SELECT :org, id, TRUE, NOW() FROM extensions WHERE key = 'jira-assets'`,
      { replacements: { org } },
    );
    // The worker's entry: the REST route only queues this job. It sets no
    // organization scope, so here it runs on the owner connection, past RLS.
    const sync = async (label: string) => {
      const walk = jest.spyOn(JiraAssetsClient.prototype, "getAllObjects").mockResolvedValue({
        objects: [
          {
            id: "101",
            objectKey: "AI-101",
            label,
            objectType: { id: "42", name: "AI System" },
            attributes: [],
            created: "2026-01-01",
            updated: "2026-01-02",
          },
        ],
        complete: true,
      } as any);
      try {
        await forget();
        expect(
          await runExtensionSyncJob({
            key: "jira-assets",
            orgId: org,
            kind: "manual",
            triggeredBy: author,
          }),
        ).toBe("ran");
      } finally {
        walk.mockRestore();
      }
    };

    await sync(`${SECRET} imported`);
    const [{ project_id: useCase }] = await select<{ project_id: number }>(
      "SELECT project_id FROM jira_assets_use_cases WHERE organization_id = :org",
      { org },
    );
    expect(await stored()).toEqual([event("use_case.created", useCase, null)]);

    await sync(`${SECRET} renamed in Jira`);
    expect(await stored()).toEqual([
      event("use_case.updated", useCase, null, { fields: ["project_title"] }),
    ]);
  });

  it("removing a user stores one update per record they owned, as the system's", async () => {
    const leaver = await createTestUser(org, 3, `leaver-${org}@test.com`, PASSWORD);
    const useCase = await createTestProject(org, leaver);
    const risk = await createTestRisk(org, { risk_owner: leaver });
    await forget();
    await send(author, "delete", `/api/users/${leaver}`);

    expect(await stored()).toEqual([
      event("risk.updated", risk, null, { fields: ["risk_owner"] }),
      event("use_case.updated", useCase, null, { fields: ["owner"] }),
    ]);
  });

  describe("a record that is already deleted keeps its history and sends nothing", () => {
    /** The latest history entry of a record, without who and when. */
    const lastEntry = async (table: string, key: string, id: number) => {
      const [row] = await select<{ entry: string }>(
        `SELECT concat_ws('|', action, field_name, old_value, new_value) AS entry
           FROM ${table} WHERE organization_id = :org AND ${key} = :id ORDER BY id DESC LIMIT 1`,
        { org, id },
      );
      return row?.entry;
    };

    it("a model risk whose model is deleted", async () => {
      const model = await createTestModelInventory(org, { provider: "Acme", model: "Fraud" });
      const live = await createTestModelRisk(org, { model_id: model });
      const gone = await createTestModelRisk(org, { model_id: model });
      await send(author, "delete", `/api/modelRisks/${gone}`);
      await forget();
      await send(colleague, "delete", `/api/modelInventory/${model}`);

      expect(await stored()).toEqual([
        event("model.deleted", model, colleague),
        event("model_risk.updated", live, colleague, { fields: ["model_id"] }),
      ]);
      const detached = await lastEntry("model_risk_change_history", "model_risk_id", live);
      expect(detached).toMatch(/^updated\|.*Fraud.*\|-$/);
      expect(await lastEntry("model_risk_change_history", "model_risk_id", gone)).toBe(detached);
    });

    it("a task that is archived, then permanently deleted", async () => {
      const task = await createRecord("task");
      await forget();
      await send(colleague, "delete", `/api/tasks/${task}`);
      expect(await stored()).toEqual([event("task.deleted", task, colleague)]);
      await forget();
      await send(colleague, "delete", `/api/tasks/${task}/hard`);
      expect(await stored()).toEqual([]);
      // The ledger entry follows the commit, un-awaited.
      const inLedger = () =>
        select(
          `SELECT 1 FROM audit_ledger
            WHERE organization_id = :org AND entity_type = 'task' AND entity_id = :task
              AND new_value = 'Permanently deleted'`,
          { org, task },
        );
      for (let i = 0; i < 40 && (await inLedger()).length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(await inLedger()).toHaveLength(1);
    });

    it.each([
      ["alone", {}],
      ["with a new title", { title: `${SECRET} renamed` }],
    ])("a task archived by setting its status to Deleted %s", async (_name, extra) => {
      const task = await createRecord("task");
      await forget();
      await send(colleague, "put", `/api/tasks/${task}`, { status: "Deleted", ...extra });
      expect(await stored()).toEqual([event("task.deleted", task, colleague)]);
      const written = await select<{ entry: string }>(
        `SELECT concat_ws('|', action, field_name, old_value, new_value) AS entry
           FROM task_change_history
          WHERE organization_id = :org AND task_id = :task AND action = 'updated' ORDER BY id`,
        { org, task },
      );
      expect(written.map(({ entry }) => entry)).toEqual([
        ...("title" in extra ? [expect.stringMatching(/^updated\|.*renamed$/)] : []),
        expect.stringMatching(/^updated\|.*\|Open\|Deleted$/),
      ]);
      await forget();
      await send(colleague, "delete", `/api/tasks/${task}/hard`);
      expect(await stored()).toEqual([]);
    });

    it("but a task permanently deleted without being archived sends its one event", async () => {
      const task = await createRecord("task");
      await forget();
      await send(colleague, "delete", `/api/tasks/${task}/hard`);
      expect(await stored()).toEqual([event("task.deleted", task, colleague)]);
    });

    it("a task whose categories are set in bulk", async () => {
      const live = await createRecord("task");
      const gone = await createRecord("task");
      await send(author, "delete", `/api/tasks/${gone}`);
      await forget();
      await send(colleague, "patch", "/api/tasks/bulk", {
        ids: [live, gone],
        action: "set_categories",
        categories: [`${SECRET} category`],
      });
      expect(await stored()).toEqual([
        event("task.updated", live, colleague, { fields: ["categories"] }),
      ]);
      const changed = await lastEntry("task_change_history", "task_id", live);
      expect(changed).toContain(`${SECRET} category`);
      expect(await lastEntry("task_change_history", "task_id", gone)).toBe(changed);
    });

    it("risks and vendor risks of a removed user, but not an archived incident", async () => {
      const leaver = await createTestUser(org, 3, `owner-${org}@test.com`, PASSWORD);
      const vendor = await createTestVendor(org);
      const risks = [
        await createTestRisk(org, { risk_owner: leaver }),
        await createTestRisk(org, { risk_owner: leaver }),
      ];
      const vendorRisks = [
        await createTestVendorRisk(org, { vendor_id: vendor, action_owner: leaver }),
        await createTestVendorRisk(org, { vendor_id: vendor, action_owner: leaver }),
      ];
      const incident = await createTestIncident(org, author, { assignee_id: leaver });
      await send(author, "delete", `/api/projectRisks/${risks[1]}`);
      await send(author, "delete", `/api/vendorRisks/${vendorRisks[1]}`);
      await send(author, "patch", `/api/ai-incident-managements/${incident}/archive`);
      await forget();
      await send(author, "delete", `/api/users/${leaver}`);

      expect(await stored()).toEqual([
        // Archiving an incident is a field change that restoring undoes, not a deletion.
        event("incident.updated", incident, null, { fields: ["assignee_id"] }),
        event("risk.updated", risks[0], null, { fields: ["risk_owner"] }),
        event("vendor_risk.updated", vendorRisks[0], null, { fields: ["action_owner"] }),
      ]);
      for (const [table, key, [live, gone]] of [
        ["project_risk_change_history", "project_risk_id", risks],
        ["vendor_risk_change_history", "vendor_risk_id", vendorRisks],
      ] as const) {
        const cleared = await lastEntry(table, key, live);
        expect(cleared).toMatch(/^updated\|.*\|-$/);
        expect(await lastEntry(table, key, gone)).toBe(cleared);
      }
    });

    it("a risk edited by the Advisor tool", async () => {
      const risk = await createTestRisk(org, { risk_owner: author });
      await send(author, "delete", `/api/projectRisks/${risk}`);
      await forget();
      await writeToolExecutors.get("agent_update_risk")!(
        { risk_id: risk, risk_name: "Edited", _userId: author, _requesterId: author },
        org,
      );
      expect(await stored()).toEqual([]);
      expect(await lastEntry("project_risk_change_history", "project_risk_id", risk)).toMatch(
        /\|Edited$/,
      );
    });
  });

  describe("a request that answers with an error after its history is written", () => {
    let role: string | undefined;

    /** Makes the success log of the next request fail, once its writes are done. */
    const failAtTheEnd = async (request: () => Promise<unknown>) => {
      role = undefined;
      const log = jest.spyOn(logHelper, "logSuccess").mockImplementationOnce(() => {
        throw new Error("the log failed");
      });
      const original = sequelize.query;
      (sequelize as any).query = async (sql: string, options: any) => {
        if (role === undefined && /INSERT INTO "?(training|\w+risk)_change_history/.test(sql)) {
          const [row] = (await (original as any).call(sequelize, "SELECT current_user AS role", {
            type: QueryTypes.SELECT,
            transaction: options.transaction,
          })) as { role: string }[];
          role = row.role;
        }
        return (original as any).call(sequelize, sql, options);
      };
      try {
        await expect(request()).rejects.toThrow("answered 500");
      } finally {
        (sequelize as any).query = original;
        log.mockRestore();
      }
      if (isRlsEnforcementEnabled()) expect(role).toBe("verifywise_app");
      else expect(role).toBeDefined();
    };

    const count = async (table: string, where: string, id: number) => {
      const [row] = await select<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ${table} WHERE organization_id = :org AND ${where} = :id`,
        { org, id },
      );
      return row.n;
    };

    // Without enforcement every statement commits on its own, so all of it stays.
    it("keeps a training assignment, its history and its event together", async () => {
      const training = await createRecord("training");
      await forget();
      const historyBefore = await count("training_change_history", "training_id", training);
      await failAtTheEnd(() =>
        send(author, "post", "/api/v1/training/assignments", {
          training_id: training,
          user_ids: [colleague],
          due_date: "2099-01-01",
        }),
      );
      const kept = isRlsEnforcementEnabled() ? 0 : 1;
      expect({
        assignments: await count("training_assignments", "training_id", training),
        history: (await count("training_change_history", "training_id", training)) - historyBefore,
        ledger: (
          await select(
            `SELECT 1 FROM audit_ledger WHERE organization_id = :org AND entity_type = 'training'
              AND entity_id = :training AND field_name LIKE 'Assignment:%'`,
            { org, training },
          )
        ).length,
        events: (await stored()).length,
      }).toEqual({ assignments: kept, history: kept, ledger: kept, events: kept });
    });

    it("keeps a risk link, its history and its events together", async () => {
      const source = await createTestRisk(org, { risk_owner: author });
      const target = await createTestRisk(org, { risk_owner: author });
      await forget();
      await failAtTheEnd(() =>
        send(author, "post", "/api/riskLinks", {
          sourceRiskId: source,
          targetRiskId: target,
          relationType: "related_to",
        }),
      );
      const kept = isRlsEnforcementEnabled() ? 0 : 1;
      expect({
        links: await count("risk_links", "source_risk_id", source),
        history:
          (await count("project_risk_change_history", "project_risk_id", source)) +
          (await count("project_risk_change_history", "project_risk_id", target)),
        events: (await stored()).length,
      }).toEqual({ links: kept, history: 2 * kept, events: 2 * kept });
    });
  });

  it("adding a framework to a use case stores one update of the use case", async () => {
    const addEuAiAct = async (useCase: number) => {
      await forget();
      await send(colleague, "post", `/api/frameworks/toProject?frameworkId=1&projectId=${useCase}`);
    };
    const added = (useCase: number) =>
      event("use_case.updated", useCase, colleague, { fields: ["framework"] });

    // The first use case with the EU AI Act also creates the project that holds
    // the organization's own controls, which is a second record of its own.
    const first = await createTestProject(org, author);
    await addEuAiAct(first);
    const [organizational] = await select<{ id: number }>(
      "SELECT id FROM projects WHERE organization_id = :org AND is_organizational",
      { org },
    );
    expect(await stored()).toEqual([
      event("use_case.created", organizational.id, colleague),
      added(first),
    ]);

    const second = await createTestProject(org, author);
    await addEuAiAct(second);
    expect(await stored()).toEqual([added(second)]);
  });
});
