jest.setTimeout(120000);

/**
 * Webhook events are stored in the transaction of the change they describe:
 * one row per record and event type, merged within the transaction, and never
 * at the cost of the caller's own write.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { runInSavepoint } from "../../config/changeHistory.config";
import {
  ApprovalEventInput,
  captureApprovalEvent,
  captureWebhookEvents,
  RecordEventInput,
} from "../../services/webhooks/captureWebhookEvents";
import { isRlsEnforcementEnabled } from "../../middleware/rls.middleware";
import { cleanupDatabase, createTestOrganization } from "./helpers";
import "./setup";

const APP_ROLE = "verifywise_app";
const RECORD = 41;
const FIRST_USER = 11;
const SECOND_USER = 12;

interface EventRow {
  id: string;
  organization_id: number;
  event_type: string;
  record_type: string;
  record_id: number;
  source_tx: string;
  changed_fields: string[];
  actor_type: string;
  actor_id: number | null;
  subject_type: string | null;
  subject_id: number | null;
}

let orgA: number;
let orgB: number;

beforeEach(async () => {
  orgA = await createTestOrganization();
  orgB = await createTestOrganization();
});

afterEach(async () => {
  await cleanupDatabase();
});

const addEndpoint = (organizationId: number, eventTypes: string[], status = "enabled") =>
  sequelize.query(
    `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret, status)
     VALUES (:organizationId, 'Receiver', 'https://example.com/hook', ARRAY[:eventTypes], 'x', :status)`,
    { replacements: { organizationId, eventTypes, status } },
  );

const storedEvents = () =>
  sequelize.query<EventRow>(`SELECT * FROM webhook_events ORDER BY record_id, occurred_at, id`, {
    type: QueryTypes.SELECT,
  });

const change = (
  action: RecordEventInput["action"],
  fieldNames?: string[],
  overrides: Partial<RecordEventInput> = {},
): RecordEventInput => ({
  entityType: "vendor",
  action,
  changes: [{ recordId: RECORD, fieldNames }],
  actor: { userId: FIRST_USER, system: false },
  organizationId: orgA,
  ...overrides,
});

const bySecondUser = { actor: { userId: SECOND_USER, system: false } };

/** Captures each input in turn, in one committed transaction. */
const captureTogether = (...inputs: RecordEventInput[]) =>
  sequelize.transaction(async (transaction) => {
    for (const input of inputs) await captureWebhookEvents(input, transaction);
  });

/** The statements run by `work`. */
async function statementsOf(work: () => Promise<unknown>): Promise<string[]> {
  const original = sequelize.query;
  const statements: string[] = [];
  (sequelize as any).query = function (this: unknown, ...args: any[]) {
    statements.push(String(args[0]));
    return (original as any).apply(sequelize, args);
  };
  try {
    await work();
  } finally {
    (sequelize as any).query = original;
  }
  return statements;
}

describe("which changes are stored", () => {
  it("stores the event of a change an endpoint wants", async () => {
    await addEndpoint(orgA, ["vendor.updated"]);
    await captureTogether(change("updated", ["Review status", "A customer's own field"]));
    const rows = await storedEvents();
    expect(rows).toEqual([
      expect.objectContaining({
        id: expect.stringMatching(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/),
        organization_id: orgA,
        event_type: "vendor.updated",
        record_type: "vendor",
        record_id: RECORD,
        source_tx: expect.stringMatching(/^\d+-\d+(\.\d+)?$/),
        changed_fields: ["review_status"],
        actor_type: "user",
        actor_id: FIRST_USER,
        subject_type: null,
        subject_id: null,
        body: null,
        fanned_out_at: null,
      }),
    ]);
  });

  it("names a model by its event prefix, and the system as the actor", async () => {
    await addEndpoint(orgA, ["model.created"]);
    await captureTogether(
      change("created", ["Provider"], {
        entityType: "model_inventory",
        actor: { userId: FIRST_USER, system: true },
      }),
    );
    expect(await storedEvents()).toEqual([
      expect.objectContaining({
        event_type: "model.created",
        record_type: "model",
        changed_fields: [],
        actor_type: "system",
        actor_id: null,
      }),
    ]);
  });

  it("stores nothing without an endpoint", async () => {
    await captureTogether(change("updated", ["reviewer"]));
    expect(await storedEvents()).toEqual([]);
  });

  it.each(["paused", "disabled"])("stores nothing for a %s endpoint", async (status) => {
    await addEndpoint(orgA, ["vendor.updated"], status);
    await captureTogether(change("updated", ["reviewer"]));
    expect(await storedEvents()).toEqual([]);
  });

  it("stores nothing for an endpoint of another record type", async () => {
    await addEndpoint(orgA, ["vendor_risk.updated", "approval.requested"]);
    await captureTogether(change("updated", ["reviewer"]));
    expect(await storedEvents()).toEqual([]);
  });

  it("stores nothing for another organization's endpoint", async () => {
    await addEndpoint(orgA, ["vendor.updated"]);
    await sequelize.transaction(async (transaction) => {
      await captureWebhookEvents(change("updated", ["reviewer"]), transaction);
      await captureWebhookEvents(
        change("updated", ["reviewer"], { organizationId: orgB }),
        transaction,
      );
    });
    expect((await storedEvents()).map((row) => row.organization_id)).toEqual([orgA]);
  });
});

describe("merging within one transaction", () => {
  beforeEach(() => addEndpoint(orgA, ["vendor.updated"]));

  const summary = async () =>
    (await storedEvents()).map((row) => [row.event_type, row.actor_id, row.changed_fields]);

  it("merges two updates: fields in first-seen order, first actor", async () => {
    await captureTogether(
      change("updated", ["review_status", "reviewer"]),
      change("updated", ["reviewer", "website"], bySecondUser),
    );
    expect(await summary()).toEqual([
      ["vendor.updated", FIRST_USER, ["review_status", "reviewer", "website"]],
    ]);
  });

  it("merges a record listed several times in one call", async () => {
    await captureTogether(
      change("updated", undefined, {
        changes: [
          { recordId: RECORD, fieldNames: ["website"] },
          { recordId: RECORD + 1, fieldNames: ["reviewer"] },
          { recordId: RECORD, fieldNames: ["Reviewer", "website", null, undefined] },
          { recordId: RECORD },
        ],
      }),
    );
    expect(await summary()).toEqual([
      ["vendor.updated", FIRST_USER, ["website", "reviewer"]],
      ["vendor.updated", FIRST_USER, ["reviewer"]],
    ]);
  });

  it("stores an update without field keys, and adds keys to it later", async () => {
    await captureTogether(change("updated", ["Evidence"]));
    expect(await summary()).toEqual([["vendor.updated", FIRST_USER, []]]);
    await captureTogether(change("updated", []), change("updated", ["website"]));
    expect((await summary()).map(([, , fields]) => fields)).toEqual([[], ["website"]]);
  });

  it("keeps only created when the record is then updated", async () => {
    await captureTogether(change("created"), change("updated", ["website"], bySecondUser));
    expect(await summary()).toEqual([["vendor.created", FIRST_USER, []]]);
  });

  it("keeps only deleted, by the deleting user, when an updated record is deleted", async () => {
    await captureTogether(change("updated", ["website"]), change("deleted", [], bySecondUser));
    expect(await summary()).toEqual([["vendor.deleted", SECOND_USER, []]]);
  });

  it("stores nothing for a record created and deleted", async () => {
    await captureTogether(change("created"), change("updated", ["website"]), change("deleted"));
    expect(await summary()).toEqual([]);
  });

  it("drops an update after the deletion", async () => {
    await captureTogether(change("deleted"), change("updated", ["website"], bySecondUser));
    expect(await summary()).toEqual([["vendor.deleted", FIRST_USER, []]]);
  });

  it("deletes many at once whatever their order, each by its own earlier events", async () => {
    const list = (...ids: number[]) => ({ changes: ids.map((recordId) => ({ recordId })) });
    await captureTogether(
      change("created", [], list(1)),
      change("updated", [], list(2, 4)),
      change("deleted", [], { ...list(3, 2, 1, 3, 2, 1), ...bySecondUser }),
    );
    expect(
      (await storedEvents()).map((row) => [row.record_id, row.event_type, row.actor_id]),
    ).toEqual([
      [2, "vendor.deleted", SECOND_USER],
      [3, "vendor.deleted", SECOND_USER],
      [4, "vendor.updated", FIRST_USER],
    ]);
  });

  it("leaves events of other record types and organizations alone", async () => {
    await addEndpoint(orgA, ["task.updated"]);
    await addEndpoint(orgB, ["vendor.updated"]);
    await captureTogether(
      change("created", [], { entityType: "task" }),
      change("updated", [], { organizationId: orgB }),
      change("updated", ["website"]),
      change("deleted"),
    );
    expect(
      (await storedEvents()).map((row) => `${row.organization_id} ${row.event_type}`).sort(),
    ).toEqual([`${orgA} task.created`, `${orgA} vendor.deleted`, `${orgB} vendor.updated`].sort());
  });

  it("stores the same change in two transactions twice", async () => {
    await captureTogether(change("updated", ["website"]));
    await captureTogether(change("updated", ["website"]));
    const rows = await storedEvents();
    expect(rows.map((row) => row.event_type)).toEqual(["vendor.updated", "vendor.updated"]);
    expect(new Set(rows.map((row) => row.source_tx)).size).toBe(2);
  });
});

describe("the caller's transaction", () => {
  beforeEach(() => addEndpoint(orgA, ["vendor.updated"]));

  it("keeps no event when it rolls back", async () => {
    const transaction = await sequelize.transaction();
    await captureWebhookEvents(change("updated", ["website"]), transaction);
    await transaction.rollback();
    expect(await storedEvents()).toEqual([]);
  });

  it("keeps only the later save's event after a savepoint rolled back", async () => {
    await sequelize.transaction(async (transaction) => {
      await expect(
        runInSavepoint(async () => {
          await captureWebhookEvents(change("created"), transaction);
          throw new Error("the save failed");
        }, transaction),
      ).rejects.toThrow("the save failed");
      await captureWebhookEvents(change("updated", ["website"], bySecondUser), transaction);
    });
    expect(await storedEvents()).toEqual([
      expect.objectContaining({
        event_type: "vendor.updated",
        changed_fields: ["website"],
        actor_id: SECOND_USER,
      }),
    ]);
  });

  it("merges an event of a nested Sequelize transaction with the outer one's", async () => {
    await sequelize.transaction(async (transaction) => {
      await sequelize.transaction({ transaction }, (nested) =>
        captureWebhookEvents(change("updated", ["website"]), nested),
      );
      const rolledBack = await sequelize.transaction({ transaction });
      await captureWebhookEvents(change("deleted"), rolledBack);
      await rolledBack.rollback();
      await captureWebhookEvents(change("updated", ["reviewer"]), transaction);
    });
    expect((await storedEvents()).map((row) => [row.event_type, row.changed_fields])).toEqual([
      ["vendor.updated", ["website", "reviewer"]],
    ]);
  });

  it("goes on and commits after an insert that fails", async () => {
    await sequelize.transaction(async (transaction) => {
      // Out of range for the integer column.
      const changes = [{ recordId: 99999999999, fieldNames: ["website"] }];
      await captureWebhookEvents(change("updated", undefined, { changes }), transaction);
      await sequelize.query(`UPDATE organizations SET name = 'Saved' WHERE id = :orgA`, {
        replacements: { orgA },
        transaction,
      });
      await captureWebhookEvents(change("updated", ["reviewer"]), transaction);
    });
    const [org] = await sequelize.query<{ name: string }>(
      `SELECT name FROM organizations WHERE id = :orgA`,
      { replacements: { orgA }, type: QueryTypes.SELECT },
    );
    expect(org.name).toBe("Saved");
    expect((await storedEvents()).map((row) => row.record_id)).toEqual([RECORD]);
  });

  it("goes on after a lookup that fails, and looks again for the next change", async () => {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(`SAVEPOINT without_table`, { transaction });
      await sequelize.query(`ALTER TABLE webhook_endpoints RENAME TO webhook_endpoints_away`, {
        transaction,
      });
      await captureWebhookEvents(change("updated", ["website"]), transaction);
      expect(
        await sequelize.query(`SELECT 1 AS usable`, { type: QueryTypes.SELECT, transaction }),
      ).toEqual([{ usable: 1 }]);
      await sequelize.query(`ROLLBACK TO SAVEPOINT without_table`, { transaction });
      await captureWebhookEvents(change("updated", ["reviewer"]), transaction);
    });
    expect((await storedEvents()).map((row) => row.changed_fields)).toEqual([["reviewer"]]);
  });

  it("stores 5,000 records with at most 12 statements", async () => {
    const changes = Array.from({ length: 5000 }, (_, i) => ({ recordId: i + 1 }));
    for (const action of ["created", "updated", "deleted"] as const) {
      const statements = await statementsOf(() =>
        captureTogether(change(action, undefined, { changes })),
      );
      expect(statements.length).toBeLessThanOrEqual(12);
    }
    const counts = await sequelize.query(
      `SELECT event_type, COUNT(DISTINCT record_id)::int AS records, COUNT(*)::int AS events
         FROM webhook_events GROUP BY event_type ORDER BY event_type`,
      { type: QueryTypes.SELECT },
    );
    expect(counts).toEqual(
      ["created", "deleted", "updated"].map((action) => ({
        event_type: `vendor.${action}`,
        records: 5000,
        events: 5000,
      })),
    );
  });
});

describe("captures that overlap on one transaction", () => {
  const usable = async (transaction: Transaction) =>
    expect(
      await sequelize.query(`SELECT 1 AS usable`, { type: QueryTypes.SELECT, transaction }),
    ).toEqual([{ usable: 1 }]);

  it("stores both and leaves the transaction usable", async () => {
    await addEndpoint(orgA, ["vendor.updated"]);
    await sequelize.transaction(async (transaction) => {
      await Promise.all([
        captureWebhookEvents(change("updated", ["website"]), transaction),
        captureWebhookEvents(change("updated", ["reviewer"]), transaction),
      ]);
      await usable(transaction);
    });
    expect((await storedEvents()).map((row) => row.changed_fields)).toEqual([
      ["website", "reviewer"],
    ]);
  });

  it("leaves the transaction usable without an endpoint, after one lookup", async () => {
    const statements = await statementsOf(() =>
      sequelize.transaction(async (transaction) => {
        await Promise.all([
          captureWebhookEvents(change("updated", ["website"]), transaction),
          captureWebhookEvents(change("updated", ["reviewer"]), transaction),
        ]);
        await usable(transaction);
      }),
    );
    expect(statements.filter((sql) => sql.includes("webhook_endpoints"))).toHaveLength(1);
    expect(statements.filter((sql) => sql.startsWith("SAVEPOINT"))).toHaveLength(1);
  });

  it("queues record and approval captures together, past one that fails", async () => {
    await addEndpoint(orgA, ["vendor.updated", "approval.requested"]);
    await sequelize.transaction(async (transaction) => {
      await Promise.all([
        captureWebhookEvents(
          change("updated", undefined, { changes: [{ recordId: 99999999999 }] }),
          transaction,
        ),
        captureApprovalEvent(approval(), transaction),
        captureWebhookEvents(change("updated", ["reviewer"]), transaction),
      ]);
      await usable(transaction);
    });
    expect((await storedEvents()).map((row) => row.event_type).sort()).toEqual([
      "approval.requested",
      "vendor.updated",
    ]);
  });

  it("queues captures on a nested transaction with those on its parent", async () => {
    await addEndpoint(orgA, ["vendor.updated"]);
    await sequelize.transaction(async (transaction) => {
      const nested = await sequelize.transaction({ transaction });
      await Promise.all([
        captureWebhookEvents(change("updated", ["website"]), transaction),
        captureWebhookEvents(change("updated", ["reviewer"]), nested),
      ]);
      await nested.commit();
      await usable(transaction);
    });
    expect((await storedEvents()).map((row) => row.changed_fields)).toEqual([
      ["website", "reviewer"],
    ]);
  });
});

describe("without a transaction", () => {
  it("stores the event in one of its own, bound to the organization", async () => {
    await addEndpoint(orgA, ["vendor.updated"]);
    const original = sequelize.query;
    let context: { role: string; org: string | null } | undefined;
    // Asks, on the transaction of the insert, who runs it.
    (sequelize as any).query = async (sql: string, options: any) => {
      if (sql.includes("INSERT INTO webhook_events")) {
        [context] = (await original.call(
          sequelize,
          `SELECT current_user AS role, current_setting('app.current_org', true) AS org`,
          { type: QueryTypes.SELECT, transaction: options.transaction },
        )) as any;
      }
      return (original as any).call(sequelize, sql, options);
    };
    try {
      await captureWebhookEvents(change("updated", ["website"]));
      await captureWebhookEvents(change("deleted", [], { organizationId: orgB }));
    } finally {
      (sequelize as any).query = original;
    }
    expect((await storedEvents()).map((row) => [row.organization_id, row.event_type])).toEqual([
      [orgA, "vendor.updated"],
    ]);
    if (isRlsEnforcementEnabled()) {
      expect(context).toEqual({ role: APP_ROLE, org: String(orgA) });
    }
  });
});

describe("under row-level security", () => {
  it("reads and writes as the runtime role on the caller's transaction", async () => {
    await addEndpoint(orgA, ["vendor.updated", "approval.requested"]);
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction });
      await sequelize.query(`SET LOCAL app.current_org = '${orgA}'`, { transaction });
      await captureWebhookEvents(change("updated", ["website"]), transaction);
      await captureWebhookEvents(change("updated", ["reviewer"]), transaction);
      await captureWebhookEvents(change("deleted"), transaction);
      await captureApprovalEvent(approval(), transaction);
    });
    expect((await storedEvents()).map((row) => row.event_type).sort()).toEqual([
      "approval.requested",
      "vendor.deleted",
    ]);
  });
});

const approval = (overrides: Partial<ApprovalEventInput> = {}): ApprovalEventInput => ({
  outcome: "requested",
  requestId: 5,
  approvalEntityType: "model_inventory",
  approvalEntityId: RECORD,
  actor: { userId: FIRST_USER, system: false },
  organizationId: orgA,
  ...overrides,
});

describe("approval events", () => {
  const capture = (...inputs: ApprovalEventInput[]) =>
    sequelize.transaction(async (transaction: Transaction) => {
      for (const input of inputs) await captureApprovalEvent(input, transaction);
    });

  it("stores the request with its subject, once per outcome", async () => {
    await addEndpoint(orgA, ["approval.approved"]);
    await capture(
      approval(),
      approval(),
      approval({ outcome: "approved", approvalEntityId: null, actor: { userId: 3, system: true } }),
    );
    const rows = await storedEvents();
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: "approval.requested",
          record_type: "approval_request",
          record_id: 5,
          changed_fields: [],
          actor_type: "user",
          actor_id: FIRST_USER,
          subject_type: "model",
          subject_id: RECORD,
        }),
        expect.objectContaining({
          event_type: "approval.approved",
          actor_type: "system",
          actor_id: null,
          subject_id: null,
        }),
      ]),
    );
  });

  it("stores nothing without an endpoint for approvals, or for an AI action", async () => {
    await addEndpoint(orgA, ["model.updated"]);
    await addEndpoint(orgB, ["approval.requested"]);
    await capture(approval(), approval({ organizationId: orgB, approvalEntityType: "ai_action" }));
    expect(await storedEvents()).toEqual([]);
  });
});
