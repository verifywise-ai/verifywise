// Integration suites share one Postgres instance and truncate between
// tests; the default 5s hook timeout is not enough once several suites
// run in the same --runInBand pass. Same value as the isolation matrix.
jest.setTimeout(60000);

/**
 * Deleting a user must not be blocked by the reporting / workflow tables.
 *
 * deleteUserAccountQuery hard-deletes the users row after nulling a hardcoded list
 * of FK columns. Every user reference this branch introduced was declared as a
 * bare `REFERENCES users(id)` — i.e. NO ACTION — and none of them is on that
 * list, so the DELETE raises 23503 and the enclosing transaction rolls back.
 *
 * The archive backfill (20260728180000) copies files.uploaded_by into
 * report_runs.triggered_by_user_id for every legacy report file, so on a real
 * install essentially every user who ever generated a report becomes
 * undeletable. The repo convention for user references is ON DELETE SET NULL
 * (files.uploaded_by, post_market_monitoring_reports.generated_by); this suite
 * pins that behaviour for the new tables.
 */

import { sequelize } from "../../database/db";
import { QueryTypes } from "sequelize";
import { deleteUserAccountQuery, removeUserFromOrganizationQuery } from "../../utils/user.utils";
import {
  getFileVersionHistory,
  getFileWithMetadata,
  getFilesWithMetadataForEntity,
  getOrganizationFiles,
  getOrganizationFilesWithMetadata,
} from "../../utils/files/file.utils";
import { getFileMetadataByProjectId } from "../../utils/fileUpload.utils";
import getUserFilesMetaDataQuery from "../../utils/files/getUserFilesMetaData.utils";
import { getGeneratedReportsQuery } from "../../utils/reporting.utils";
import {
  getApprovalRequestByIdQuery,
  processApprovalQuery,
  rejectApprovalRequestOnEntityDelete,
} from "../../utils/approvalRequest.utils";
import { ApprovalResult } from "../../domain.layer/enums/approval-workflow.enum";
import { getLifecycleForModel } from "../../extensions/model-lifecycle/modelLifecycle.service";
import { startWorkflow } from "../../services/workflows/engine";
import { WorkflowDefinition } from "../../services/workflows/types";
import { createTestOrganization, createTestUser, cleanupDatabase } from "./helpers";

const probeWorkflow: WorkflowDefinition = {
  id: "user_deletion_probe",
  name: "User deletion probe",
  triggerName: "user.deletion.probe",
  agents: ["probe"],
  steps: [
    {
      id: "only",
      description: "no-op",
      agent: "probe",
      isWrite: false,
      handler: async () => ({ type: "ok", output: {} }),
    },
  ],
};

async function seedTemplate(orgId: number, userId: number): Promise<number> {
  const rows = (await sequelize.query(
    `INSERT INTO report_templates
       (organization_id, name, slug, category, default_scope, created_by, created_at, updated_at)
     VALUES (:orgId, 'Probe template', :slug, 'governance', 'organization', :userId, NOW(), NOW())
     RETURNING id`,
    {
      replacements: { orgId, userId, slug: `probe-${Date.now()}` },
      type: QueryTypes.SELECT,
    },
  )) as Array<{ id: number }>;
  return rows[0].id;
}

// Release the pool. Each test file gets its own module registry and so its own
// sequelize instance; leaving connections open makes the NEXT file's
// cleanupDatabase() TRUNCATE wait on them and time out.
afterAll(async () => {
  await sequelize.close();
});

describe("user deletion against branch-introduced user foreign keys", () => {
  let orgId: number;
  let userId: number;

  beforeEach(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization("FK probe org");
    userId = await createTestUser(orgId, 1, `fk-probe-${Date.now()}@test.com`, "Password123!");
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  it("deletes a user who owns a workflow run and a report template", async () => {
    const run = await startWorkflow(probeWorkflow, { organizationId: orgId, userId });
    const templateId = await seedTemplate(orgId, userId);

    const transaction = await sequelize.transaction();
    let deleted: Boolean;
    try {
      deleted = await deleteUserAccountQuery(userId, transaction);
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    expect(deleted).toBe(true);

    // The referencing rows must survive with the reference cleared — losing the
    // workflow run or the template would be a worse outcome than the 23503.
    const runRows = (await sequelize.query(
      `SELECT started_by FROM ai_workflow_runs WHERE id = :id`,
      { replacements: { id: run.id }, type: QueryTypes.SELECT },
    )) as Array<{ started_by: number | null }>;
    expect(runRows).toHaveLength(1);
    expect(runRows[0].started_by).toBeNull();

    const templateRows = (await sequelize.query(
      `SELECT created_by FROM report_templates WHERE id = :id`,
      { replacements: { id: templateId }, type: QueryTypes.SELECT },
    )) as Array<{ created_by: number | null }>;
    expect(templateRows).toHaveLength(1);
    expect(templateRows[0].created_by).toBeNull();
  });

  it("declares ON DELETE SET NULL on every user reference the reporting and workflow tables add", async () => {
    // Guards the next table: a new bare `REFERENCES users(id)` in this area
    // reintroduces the same undeletable-user bug, and the functional test above
    // only covers the two tables it happens to touch.
    const rows = (await sequelize.query(
      `SELECT c.conrelid::regclass::text AS tbl,
              a.attname            AS col,
              c.confdeltype::text  AS ondelete
         FROM pg_constraint c
         JOIN unnest(c.conkey) WITH ORDINALITY k(attnum, ord) ON true
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
        WHERE c.contype = 'f'
          AND c.confrelid = 'verifywise.users'::regclass
          AND c.conrelid::regclass::text ~ '(report_templates|report_template_versions|report_runs|scheduled_reports|ai_workflow_runs)'
        ORDER BY 1, 2`,
      { type: QueryTypes.SELECT },
    )) as Array<{ tbl: string; col: string; ondelete: string }>;

    expect(rows.length).toBe(7);
    const offenders = rows.filter((r) => r.ondelete !== "n").map((r) => `${r.tbl}.${r.col}`);
    expect(offenders).toEqual([]);
  });
});

/** Inserts one row and returns its id. */
async function add(table: string, row: Record<string, unknown>): Promise<any> {
  const columns = Object.keys(row);
  const rows = (await sequelize.query(
    `INSERT INTO ${table} (${columns.join(", ")})
     VALUES (${columns.map((c) => `:${c}`).join(", ")}) RETURNING *`,
    { replacements: row, type: QueryTypes.SELECT },
  )) as Array<{ id: any }>;
  return rows[0].id;
}

const read = async (table: string, id: unknown): Promise<any> =>
  (
    await sequelize.query(`SELECT * FROM ${table} WHERE id = :id`, {
      replacements: { id },
      type: QueryTypes.SELECT,
    })
  )[0];

describe("what stays when a person goes", () => {
  let organization_id: number;
  let leaver: number;
  let stayer: number;

  beforeEach(async () => {
    await cleanupDatabase();
    organization_id = await createTestOrganization("Records org");
    const user = (name: string) =>
      createTestUser(organization_id, 1, `${name}-${Date.now()}@test.com`, "Password123!");
    stayer = await user("stayer");
    leaver = await user("leaver");
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  const inTransaction = <T>(work: (transaction: any) => Promise<T>) =>
    sequelize.transaction((transaction) => work(transaction));

  it("keeps the organization's records with the user reference cleared", async () => {
    const org = { organization_id };
    const file = await add("files", { ...org, filename: "f.txt", uploaded_by: leaver });
    const folder = await add("virtual_folders", { ...org, name: "Audit", created_by: leaver });
    const fileMapping = await add("file_folder_mappings", {
      ...org,
      file_id: file,
      folder_id: folder,
      assigned_by: leaver,
    });
    const policy = await add("policy_manager", { ...org, title: "Policy" });
    const policyMapping = await add("policy_folder_mappings", {
      ...org,
      policy_id: policy,
      folder_id: folder,
      assigned_by: leaver,
    });

    const workflow = await add("approval_workflows", {
      ...org,
      workflow_title: "Sign-off",
      created_by: leaver,
    });
    const request = await add("approval_requests", {
      ...org,
      workflow_id: workflow,
      request_name: "Request",
      requested_by: leaver,
      status: "Pending",
    });
    const step = await add("approval_request_steps", {
      ...org,
      request_id: request,
      step_number: 1,
      step_name: "Step",
    });
    const decided = await add("approval_request_step_approvals", {
      ...org,
      request_step_id: step,
      approver_id: leaver,
      approval_result: "Approved",
    });
    const laterStep = await add("approval_request_steps", {
      ...org,
      request_id: request,
      step_number: 2,
      step_name: "Later",
    });
    const undecided = await add("approval_request_step_approvals", {
      ...org,
      request_step_id: laterStep,
      approver_id: leaver,
      approval_result: "Pending",
    });

    const model = await add("model_inventories", { ...org, provider: "p", model: "m" });
    const phase = await add("model_lifecycle_phases", { ...org, name: "Phase" });
    const item = async (name: string) =>
      add("model_lifecycle_values", {
        ...org,
        model_inventory_id: model,
        item_id: await add("model_lifecycle_items", { ...org, phase_id: phase, name }),
      });
    const signedOff = await add("model_lifecycle_item_approvals", {
      ...org,
      value_id: await item("Signed off"),
      user_id: leaver,
      status: "approved",
      decided_at: new Date(),
    });
    const waiting = await add("model_lifecycle_item_approvals", {
      ...org,
      value_id: await item("Waiting"),
      user_id: leaver,
    });

    const message = await add("agent_message_history", {
      ...org,
      user_id: leaver,
      agent_name: "advisor",
      session_id: "s",
      role: "user",
      content: "hello",
    });
    const action = (row: Record<string, unknown>) =>
      add("ai_action_approvals", {
        ...org,
        action_type: "write",
        tool_name: "agent_create_risk",
        risk_level: "low",
        ...row,
      });
    const approvedByLeaver = await action({
      requested_by: stayer,
      approved_by: leaver,
      state: "executed",
    });
    const askedByLeaver = await action({ requested_by: leaver, state: "pending_approval" });
    const rule = await add("ai_approval_rules", {
      ...org,
      name: "Rule",
      event_type: "require-approval",
      created_by: leaver,
    });
    const evidence = await add("evidence_hub", {
      ...org,
      evidence_name: "E",
      evidence_type: "t",
      reviewer_id: leaver,
    });
    await add("ai_trust_index_tracked_apps", { ...org, app_slug: "app", tracked_by: leaver });
    await add("ai_trust_index_settings", { ...org, updated_by: leaver });
    await add("invitations", {
      ...org,
      email: "new@test.com",
      expires_at: new Date(Date.now() + 86400_000),
      invited_by: leaver,
      role_id: 1,
      name: "N",
      surname: "S",
    });

    await expect(inTransaction((t) => deleteUserAccountQuery(leaver, t))).resolves.toBe(true);

    expect(await read("virtual_folders", folder)).toMatchObject({ created_by: null });
    expect(await read("file_folder_mappings", fileMapping)).toMatchObject({ assigned_by: null });
    expect(await read("policy_folder_mappings", policyMapping)).toMatchObject({
      assigned_by: null,
    });
    expect(await read("approval_workflows", workflow)).toMatchObject({ created_by: null });
    expect(await read("approval_requests", request)).toMatchObject({ requested_by: null });
    expect(await read("approval_request_step_approvals", decided)).toMatchObject({
      approver_id: null,
      approval_result: "Approved",
    });
    expect(await read("approval_request_step_approvals", undecided)).toBeUndefined();
    expect(await read("model_lifecycle_item_approvals", signedOff)).toMatchObject({
      user_id: null,
      status: "approved",
    });
    expect(await read("model_lifecycle_item_approvals", waiting)).toBeUndefined();
    expect(await read("agent_message_history", message)).toMatchObject({ user_id: null });
    expect(await read("ai_action_approvals", approvedByLeaver)).toMatchObject({
      requested_by: stayer,
      approved_by: null,
      state: "executed",
    });
    expect(await read("ai_action_approvals", askedByLeaver)).toMatchObject({
      requested_by: null,
      state: "rejected",
    });
    expect(await read("ai_approval_rules", rule)).toMatchObject({ created_by: null });
    expect(await read("evidence_hub", evidence)).toMatchObject({ reviewer_id: null });

    // The readers still show what was decided by someone who is gone.
    const detail = (await getApprovalRequestByIdQuery(request, organization_id)) as any;
    expect(detail.steps[0].toJSON().approvals).toEqual([
      expect.objectContaining({ approver_id: null, approval_result: "Approved", name: null }),
    ]);
    const lifecycle = await getLifecycleForModel(organization_id, model);
    const approvals = lifecycle.flatMap((p: any) =>
      p.items.flatMap((i: any) => i.value?.approvals ?? []),
    );
    expect(approvals).toEqual([expect.objectContaining({ id: signedOff, user_id: null })]);
  });

  it("lets others finish the requests of a deleted account, except advisor actions", async () => {
    const org = { organization_id };
    const workflow = await add("approval_workflows", { ...org, workflow_title: "Sign-off" });
    await add("approval_workflow_steps", {
      ...org,
      workflow_id: workflow,
      step_number: 1,
      step_name: "Step",
    });
    const request = async (entity_type: string) => {
      const id = await add("approval_requests", {
        ...org,
        workflow_id: workflow,
        request_name: entity_type,
        entity_type,
        entity_id: await add("files", { ...org, filename: "f.txt" }),
        requested_by: leaver,
        status: "Pending",
      });
      const step = await add("approval_request_steps", {
        ...org,
        request_id: id,
        step_number: 1,
        step_name: "Step",
      });
      await add("approval_request_step_approvals", {
        ...org,
        request_step_id: step,
        approver_id: stayer,
        approval_result: "Pending",
      });
      return id;
    };
    const [approved, rejected, deleted, advisorAction] = [
      await request("file"),
      await request("file"),
      await request("file"),
      await request("ai_action"),
    ];

    await inTransaction((t) => deleteUserAccountQuery(leaver, t));

    expect(await read("approval_requests", advisorAction)).toMatchObject({ status: "Rejected" });
    const decide = (id: number, result: ApprovalResult) =>
      inTransaction((t) => processApprovalQuery(id, stayer, result, "ok", organization_id, t));
    await decide(approved, ApprovalResult.APPROVED);
    await decide(rejected, ApprovalResult.REJECTED);
    await rejectApprovalRequestOnEntityDelete(deleted, organization_id);
    expect(await read("approval_requests", approved)).toMatchObject({ status: "Approved" });
    expect(await read("approval_requests", rejected)).toMatchObject({ status: "Rejected" });
    expect(await read("approval_requests", deleted)).toMatchObject({ status: "Rejected" });
  });

  it("leaves a workflow gate the person started waiting for another to decide", async () => {
    const org = { organization_id };
    const gate = "22222222-2222-4222-8222-222222222222";
    await add("ai_action_approvals", {
      ...org,
      id: gate,
      action_type: "workflow_gate",
      tool_name: "workflow_gate",
      risk_level: "warning",
      requested_by: leaver,
      state: "pending_approval",
    });
    const run = await add("ai_workflow_runs", {
      ...org,
      workflow_type: "incident_response",
      trigger_name: "incident.created",
      state: "awaiting_approval",
      awaiting_approval_id: gate,
      started_by: leaver,
    });

    await inTransaction((t) => deleteUserAccountQuery(leaver, t));

    expect(await read("ai_action_approvals", gate)).toMatchObject({
      requested_by: null,
      state: "pending_approval",
    });
    expect(await read("ai_workflow_runs", run)).toMatchObject({
      state: "awaiting_approval",
      awaiting_approval_id: gate,
    });
  });

  it("declares no user reference that blocks the delete of a user", async () => {
    const blocking = await sequelize.query(
      `SELECT conrelid::regclass::text AS tbl, conname FROM pg_constraint
        WHERE contype = 'f' AND confrelid = 'verifywise.users'::regclass
          AND confdeltype IN ('a', 'r')`,
      { type: QueryTypes.SELECT },
    );
    expect(blocking).toEqual([]);
  });

  it.each([
    [
      "leaves the organization",
      () => inTransaction((t) => removeUserFromOrganizationQuery(leaver, organization_id, t)),
    ],
    ["is deleted", () => inTransaction((t) => deleteUserAccountQuery(leaver, t))],
  ])("still lists the files of a person who %s", async (_case, leave) => {
    const org = { organization_id };
    const project_id = await add("projects", { ...org, project_title: "Case", owner: stayer });
    const group = "11111111-1111-4111-8111-111111111111";
    const file = await add("files", {
      ...org,
      filename: "kept.pdf",
      uploaded_by: leaver,
      project_id,
      file_group_id: group,
      source: "Assessment tracker group",
    });
    const report = await add("files", {
      ...org,
      filename: "report.pdf",
      uploaded_by: leaver,
      project_id,
      source: "Vendors and risks report",
    });
    await add("file_entity_links", {
      ...org,
      file_id: file,
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      entity_id: 1,
      link_type: "evidence",
    });

    await leave();

    const ids = (rows: any[]) => rows.map((r) => Number(r.id));
    const listed = await getOrganizationFiles(organization_id);
    expect(ids(listed.files).sort()).toEqual([file, report].sort());
    expect(listed.total).toBe(2);
    expect(ids((await getOrganizationFilesWithMetadata(organization_id)).files)).toContain(file);
    expect(await getFileWithMetadata(file, organization_id)).not.toBeNull();
    expect(ids((await getFileVersionHistory(group, organization_id)).versions)).toEqual([file]);
    expect(
      ids(
        (await getFilesWithMetadataForEntity("eu_ai_act", "subcontrol", 1, organization_id)).files,
      ),
    ).toEqual([file]);
    expect(ids(await getFileMetadataByProjectId(project_id, organization_id))).toContain(file);
    for (const role of ["Admin", "Editor"]) {
      expect(ids(await getUserFilesMetaDataQuery(role, stayer, organization_id))).toContain(file);
    }
    expect(
      ids(
        (await getGeneratedReportsQuery({ userId: stayer, role: "Admin" }, organization_id)) as any,
      ),
    ).toEqual([report]);
  });
});
