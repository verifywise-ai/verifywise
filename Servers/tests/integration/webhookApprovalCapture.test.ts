jest.setTimeout(120000);

/**
 * Approval webhook events: one when a request is opened and one when it is
 * decided or withdrawn, in the transaction of that change. Requests over HTTP
 * and `asRuntime` run as the app role when row-level security is on.
 */

// The committed events must not reach the queue of a running application.
jest.mock("../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { ApprovalResult, EntityType } from "../../domain.layer/enums/approval-workflow.enum";
import {
  createApprovalRequestQuery,
  processApprovalQuery,
  rejectApprovalRequestOnEntityDelete,
  withdrawApprovalRequestQuery,
} from "../../utils/approvalRequest.utils";
import {
  createApprovalWorkflowQuery,
  getWorkflowStepsQuery,
} from "../../utils/approvalWorkflow.utils";
import { deleteProjectWithSideEffects } from "../../utils/projectDeletion.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { createTestFile, createTestProject, createTestVendor } from "../factories";
import { cleanupDatabase, createTestOrganization, createTestUser, turnWebhooksOn } from "./helpers";
import { createTestApp, testRequest } from "./setup";

const ROLES = { Admin: 1, Editor: 3 } as const;
type Role = keyof typeof ROLES;

let org: number;
let requester: number;
let approver: number;
let secondApprover: number;

let users = 0;
const user = (role: Role) =>
  createTestUser(org, ROLES[role], `wh-approval-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");

const select = <T extends object>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

const as = async (userId: number, role: Role = "Admin") =>
  testRequest(
    await createTestApp({ bypassAuth: true, mockUser: { userId, organizationId: org, role } }),
  );

/** One transaction bound to the organization, as a request handler opens it. */
const asRuntime = <T>(work: (transaction: Transaction) => Promise<T>): Promise<T> =>
  inOrganizationQueryScope(org, () => sequelize.transaction(work));

/** A workflow with one step per list of approvers; each step needs all of them. */
const workflow = async (type: string, steps: number[][], autoApprove?: string) => {
  const created = await sequelize.transaction((transaction) =>
    createApprovalWorkflowQuery(
      {
        workflow_title: `Workflow ${type}`,
        entity_type: type as EntityType,
        created_by: requester,
        steps: steps.map((approver_ids, i) => ({
          step_name: `Step ${i + 1}`,
          approver_ids,
          requires_all_approvers: true,
        })),
      },
      org,
      transaction,
    ),
  );
  if (autoApprove) {
    await sequelize.query(
      "UPDATE approval_workflows SET auto_approve_max_risk = :autoApprove WHERE id = :id",
      { replacements: { autoApprove, id: created.id } },
    );
  }
  return created.id!;
};

const model = async () => {
  const [{ id }] = await select<{ id: number }>(
    `INSERT INTO model_inventories (organization_id, provider, model, version, status, status_date)
     VALUES (:org, 'Provider', 'Model', '1', 'Pending', NOW()) RETURNING id`,
    { org },
  );
  return id;
};

/** Opens a request over HTTP as the requester. */
const open = async (workflowId: number, entity: { type?: string; id?: number } = {}) => {
  const res = await (await as(requester)).post("/api/approval-requests").send({
    request_name: "Request",
    workflow_id: workflowId,
    entity_type: entity.type,
    entity_id: entity.id,
  });
  expect(res.status).toBe(201);
  return res.body.data.id as number;
};

const openVendorRequest = async (...steps: number[][]) => {
  const vendor = await createTestVendor(org);
  return {
    vendor,
    id: await open(await workflow("vendor", steps), { type: "vendor", id: vendor }),
  };
};

const decide = async (action: "approve" | "reject" | "withdraw", userId: number, id: number) =>
  (await (await as(userId)).post(`/api/approval-requests/${id}/${action}`).send({ comments: "ok" }))
    .status;

const statusOf = async (id: number) =>
  (
    await select<{ status: string }>("SELECT status FROM approval_requests WHERE id = :id", { id })
  )[0].status;

/** [event, request, actor type, actor id, subject type, subject id] of each approval event. */
const events = async () =>
  (
    await select<Record<string, unknown>>(
      `SELECT * FROM webhook_events WHERE organization_id = :org AND record_type = 'approval_request'
        ORDER BY occurred_at, event_type DESC`,
      { org },
    )
  ).map((e) => [e.event_type, e.record_id, e.actor_type, e.actor_id, e.subject_type, e.subject_id]);

const forget = () => sequelize.query("DELETE FROM webhook_events");

beforeEach(async () => {
  org = await createTestOrganization();
  await turnWebhooksOn(org);
  [requester, approver, secondApprover] = [
    await user("Admin"),
    await user("Admin"),
    await user("Admin"),
  ];
  await sequelize.query(
    `INSERT INTO webhook_endpoints (organization_id, name, url, event_types, secret, status)
     VALUES (:org, 'Receiver', 'https://example.com/hook', ARRAY['approval.requested'], 'x', 'enabled')`,
    { replacements: { org } },
  );
});

afterEach(async () => {
  await cleanupDatabase();
});

describe("a request that is opened", () => {
  it("stores requested, by the requester, with a model named by its prefix", async () => {
    const entity = await model();
    const id = await open(await workflow("model_inventory", [[approver]]), {
      type: "model_inventory",
      id: entity,
    });
    expect(await events()).toEqual([
      ["approval.requested", id, "user", requester, "model", entity],
    ]);
  });

  it("has no subject without an entity", async () => {
    const id = await open(await workflow("vendor", [[approver]]));
    expect(await events()).toEqual([["approval.requested", id, "user", requester, null, null]]);
  });

  it("has no subject for an entity id without a type", async () => {
    const id = await open(await workflow("vendor", [[approver]]), { id: 7 });
    expect(await events()).toEqual([["approval.requested", id, "user", requester, null, null]]);
  });

  it("stores approved too, by the system, when it is approved automatically", async () => {
    const project = await createTestProject(org, requester);
    await sequelize.query(
      "UPDATE projects SET ai_risk_classification = 'Minimal risk' WHERE id = :project",
      { replacements: { project } },
    );
    const id = await open(await workflow("use_case", [[approver]], "Minimal risk"), {
      type: "use_case",
      id: project,
    });
    expect(await statusOf(id)).toBe("Approved");
    expect(await events()).toEqual([
      ["approval.requested", id, "user", requester, "use_case", project],
      ["approval.approved", id, "system", null, "use_case", project],
    ]);
  });

  it("stores only requested when its risk is above the automatic level", async () => {
    const project = await createTestProject(org, requester);
    await sequelize.query(
      "UPDATE projects SET ai_risk_classification = 'High risk' WHERE id = :project",
      { replacements: { project } },
    );
    const id = await open(await workflow("use_case", [[approver]], "Minimal risk"), {
      type: "use_case",
      id: project,
    });
    expect(await events()).toEqual([
      ["approval.requested", id, "user", requester, "use_case", project],
    ]);
  });
});

describe("a decision", () => {
  it("stores approved once, by the last approver of the last step", async () => {
    const { vendor, id } = await openVendorRequest([approver], [approver, secondApprover]);
    await forget();

    expect(await decide("approve", approver, id)).toBe(200);
    expect(await events()).toEqual([]);
    // One of the two votes the last step needs.
    expect(await decide("approve", approver, id)).toBe(200);
    expect(await events()).toEqual([]);

    expect(await decide("approve", secondApprover, id)).toBe(200);
    expect(await statusOf(id)).toBe("Approved");
    expect(await events()).toEqual([
      ["approval.approved", id, "user", secondApprover, "vendor", vendor],
    ]);
  });

  it("stores rejected once, by the approver, also at the first of two steps", async () => {
    const { vendor, id } = await openVendorRequest([approver, secondApprover], [secondApprover]);
    await forget();

    expect(await decide("reject", approver, id)).toBe(200);
    expect(await decide("reject", secondApprover, id)).toBe(409);
    expect(await events()).toEqual([["approval.rejected", id, "user", approver, "vendor", vendor]]);
  });

  it.each([ApprovalResult.APPROVED, ApprovalResult.REJECTED])(
    "leaves no event when its transaction fails later (%s)",
    async (result) => {
      const { id } = await openVendorRequest([approver]);
      await forget();
      await expect(
        asRuntime(async (transaction) => {
          await processApprovalQuery(id, approver, result, "ok", org, transaction);
          expect(
            await sequelize.query("SELECT id FROM webhook_events", {
              type: QueryTypes.SELECT,
              transaction,
            }),
          ).toHaveLength(1);
          throw new Error("later");
        }),
      ).rejects.toThrow("later");
      expect(await statusOf(id)).toBe("Pending");
      expect(await events()).toEqual([]);
    },
  );
});

describe("an admin override", () => {
  it("stores approved once, by the admin, when it completes the last step", async () => {
    const { vendor, id } = await openVendorRequest([approver], [approver]);
    await forget();
    const override = async (step_number: number) =>
      (
        await (
          await as(secondApprover)
        )
          .post(`/api/approval-requests/${id}/approve`)
          .send({ comments: "The approver is away", override: true, step_number })
      ).status;

    expect(await override(1)).toBe(200);
    expect(await events()).toEqual([]);
    expect(await override(2)).toBe(200);
    expect(await statusOf(id)).toBe("Approved");
    expect(await events()).toEqual([
      ["approval.approved", id, "user", secondApprover, "vendor", vendor],
    ]);
  });
});

describe("a policy's request", () => {
  /** A policy submitted for approval by the requester. */
  const submitPolicy = async () => {
    const workflowId = await workflow("policy", [[approver]]);
    const client = await as(requester);
    const created = await client.post("/api/policies").send({
      title: "Approval policy",
      content_html: "<p>Body</p>",
      tags: ["Privacy"],
      next_review_date: "2030-01-15",
    });
    expect(created.status).toBe(201);
    const policy = created.body.data.id as number;
    const submitted = await client
      .post(`/api/v1/policies/${policy}/submit-for-approval`)
      .send({ workflow_id: workflowId });
    expect(submitted.status).toBe(201);
    return { policy, id: submitted.body.data.request_id as number };
  };

  it("stores requested when it is submitted and approved when it is approved", async () => {
    const { policy, id } = await submitPolicy();
    expect(await events()).toEqual([
      ["approval.requested", id, "user", requester, "policy", policy],
    ]);
    await forget();
    expect(await decide("approve", approver, id)).toBe(200);
    expect(await events()).toEqual([["approval.approved", id, "user", approver, "policy", policy]]);
  });

  it("stores rejected, by the system, when the policy is deleted while it is pending", async () => {
    const { policy, id } = await submitPolicy();
    await forget();
    const res = await (await as(approver)).delete(`/api/policies/${policy}`);
    expect(res.status).toBeLessThan(300);
    expect(await statusOf(id)).toBe("Rejected");
    expect(await events()).toEqual([["approval.rejected", id, "system", null, "policy", policy]]);
  });
});

describe("a withdrawal", () => {
  it("stores withdrawn once, by the requester", async () => {
    const { vendor, id } = await openVendorRequest([approver]);
    await forget();
    expect(await decide("withdraw", requester, id)).toBe(200);

    const again = await asRuntime((transaction) =>
      withdrawApprovalRequestQuery(id, org, transaction, { changedBy: requester }),
    );
    expect(again).toBe(false);
    expect(await events()).toEqual([
      ["approval.withdrawn", id, "user", requester, "vendor", vendor],
    ]);
  });

  it("names the system when nobody is given", async () => {
    const { vendor, id } = await openVendorRequest([approver]);
    await forget();
    await asRuntime((transaction) => withdrawApprovalRequestQuery(id, org, transaction));
    expect(await events()).toEqual([["approval.withdrawn", id, "system", null, "vendor", vendor]]);
  });

  it("names the person who deleted the vendor it was for", async () => {
    const { vendor, id } = await openVendorRequest([approver]);
    await forget();
    const res = await (await as(secondApprover)).delete(`/api/vendors/${vendor}`);
    expect(res.status).toBeLessThan(300);
    expect(await statusOf(id)).toBe("Withdrawn");
    expect(await events()).toEqual([
      ["approval.withdrawn", id, "user", secondApprover, "vendor", vendor],
    ]);
  });
});

describe("a deleted use case with a pending request", () => {
  /** Runs `remove` on such a use case and returns every event it stores. */
  const eventsOfDeleting = async (remove: (project: number) => Promise<unknown>) => {
    await sequelize.query(
      "UPDATE webhook_endpoints SET event_types = ARRAY['approval.withdrawn', 'use_case.deleted']",
    );
    const project = await createTestProject(org, requester);
    const id = await open(await workflow("use_case", [[approver]]), {
      type: "use_case",
      id: project,
    });
    await forget();
    await remove(project);
    expect(await statusOf(id)).toBe("Withdrawn");
    const rows = await select<Record<string, unknown>>(
      "SELECT * FROM webhook_events ORDER BY event_type",
    );
    return {
      project,
      id,
      stored: rows.map((e) => [e.event_type, e.record_id, e.actor_type, e.actor_id]),
    };
  };

  it("stores withdrawn and the deletion, both by the person who deleted it", async () => {
    const { project, id, stored } = await eventsOfDeleting(async (useCase) => {
      const res = await (await as(secondApprover)).delete(`/api/projects/${useCase}`);
      expect(res.status).toBeLessThan(300);
    });
    expect(stored).toEqual([
      ["approval.withdrawn", id, "user", secondApprover],
      ["use_case.deleted", project, "user", secondApprover],
    ]);
  });

  it("names the system for both without a user", async () => {
    const { project, id, stored } = await eventsOfDeleting((useCase) =>
      asRuntime((transaction) => deleteProjectWithSideEffects(useCase, org, transaction)),
    );
    expect(stored).toEqual([
      ["approval.withdrawn", id, "system", null],
      ["use_case.deleted", project, "system", null],
    ]);
  });
});

describe("a deleted record", () => {
  it("stores rejected, by the system, when its file is deleted", async () => {
    const file = await createTestFile(org, requester);
    const id = await open(await workflow("file", [[approver]]), { type: "file", id: file });
    await sequelize.query("UPDATE files SET approval_request_id = :id WHERE id = :file", {
      replacements: { id, file },
    });
    await forget();

    const res = await (await as(requester)).delete(`/api/file-manager/${file}`);
    expect(res.status).toBe(200);
    expect(await statusOf(id)).toBe("Rejected");
    expect(await events()).toEqual([["approval.rejected", id, "system", null, "file", file]]);
  });

  it("stores it in the delete's own transaction, and once", async () => {
    const { vendor, id } = await openVendorRequest([approver]);
    await forget();
    const reject = (transaction: Transaction) =>
      rejectApprovalRequestOnEntityDelete(id, org, "Deleted", transaction);

    await expect(
      asRuntime(async (transaction) => {
        await reject(transaction);
        throw new Error("later");
      }),
    ).rejects.toThrow("later");
    expect(await events()).toEqual([]);

    expect(await asRuntime(reject)).toMatchObject({ type: "requester_rejected", requestId: id });
    expect(await asRuntime(reject)).toBeNull();
    expect(await events()).toEqual([["approval.rejected", id, "system", null, "vendor", vendor]]);
  });
});

it("stores nothing for an AI action opened, rejected or withdrawn", async () => {
  const workflowId = await workflow("ai_action", [[approver]]);
  const file = () =>
    asRuntime(async (transaction) => {
      const steps = await getWorkflowStepsQuery(workflowId, org, transaction);
      const request = await createApprovalRequestQuery(
        {
          request_name: "Action",
          workflow_id: workflowId,
          entity_type: "ai_action",
          entity_data: { tool_name: "agent_create_task" },
          status: "Pending",
          requested_by: requester,
        },
        steps,
        org,
        transaction,
      );
      return request.id!;
    });
  const rejected = await file();
  const withdrawn = await file();
  await asRuntime((transaction) =>
    processApprovalQuery(rejected, approver, ApprovalResult.REJECTED, "no", org, transaction),
  );
  await asRuntime((transaction) =>
    withdrawApprovalRequestQuery(withdrawn, org, transaction, { changedBy: requester }),
  );
  expect([await statusOf(rejected), await statusOf(withdrawn)]).toEqual(["Rejected", "Withdrawn"]);
  expect(await select("SELECT id FROM webhook_events")).toEqual([]);
});

describe("when the event cannot be stored", () => {
  let restore: () => void;
  let failures: number;

  // A real database error, which aborts the transaction outside a savepoint.
  beforeEach(() => {
    const original = sequelize.query;
    failures = 0;
    (sequelize as any).query = function (sql: unknown, options: unknown) {
      if (!String(sql).includes("INSERT INTO webhook_events")) {
        return (original as any).call(sequelize, sql, options);
      }
      failures += 1;
      return (original as any).call(sequelize, "SELECT 1 / 0", options);
    };
    restore = () => {
      (sequelize as any).query = original;
    };
  });

  afterEach(() => restore());

  it("opens, decides and withdraws requests all the same", async () => {
    const approved = await openVendorRequest([approver]);
    const rejected = await openVendorRequest([approver]);
    const withdrawn = await openVendorRequest([approver]);
    const deleted = await openVendorRequest([approver]);
    expect(failures).toBe(4);

    const info = await asRuntime((transaction) =>
      processApprovalQuery(approved.id, approver, ApprovalResult.APPROVED, "ok", org, transaction),
    );
    expect(info).toMatchObject({ type: "requester_approved", requesterId: requester });
    expect(await decide("reject", approver, rejected.id)).toBe(200);
    expect(await decide("withdraw", requester, withdrawn.id)).toBe(200);
    await asRuntime((transaction) =>
      rejectApprovalRequestOnEntityDelete(deleted.id, org, "Deleted", transaction),
    );
    expect(failures).toBe(8);
    expect(
      await Promise.all([approved, rejected, withdrawn, deleted].map(({ id }) => statusOf(id))),
    ).toEqual(["Approved", "Rejected", "Withdrawn", "Rejected"]);
    expect(await events()).toEqual([]);
  });
});
