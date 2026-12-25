// Same value as the other integration suites.
jest.setTimeout(60000);

/**
 * Deleting an organization removes every row it owns, in the core tables and,
 * where the AI Gateway is installed, in its tables and sealed logs.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { deleteOrganization } from "../../services/superAdmin.service";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";

/** Inserts one row and returns its id. */
async function add(table: string, row: Record<string, unknown>): Promise<number> {
  const columns = Object.keys(row);
  const rows = (await sequelize.query(
    `INSERT INTO ${table} (${columns.join(", ")})
     VALUES (${columns.map((c) => `:${c}`).join(", ")}) RETURNING *`,
    { replacements: row, type: QueryTypes.SELECT },
  )) as Array<{ id: number }>;
  return rows[0].id;
}

const exists = async (table: string): Promise<boolean> =>
  (
    (await sequelize.query(`SELECT to_regclass(:table) IS NOT NULL AS found`, {
      replacements: { table: `verifywise.${table}` },
      type: QueryTypes.SELECT,
    })) as Array<{ found: boolean }>
  )[0].found;

/** Rows per table that still carry the organization id, for every table with the column. */
async function rowsOf(organizationId: number): Promise<Record<string, number>> {
  const tables = (await sequelize.query(
    `SELECT c.table_name FROM information_schema.columns c
       JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'verifywise' AND c.column_name = 'organization_id'
        AND t.table_type = 'BASE TABLE'
        -- Copies kept by earlier migrations, not live data.
        AND c.table_name !~ '(_snapshot|_backup)$'`,
    { type: QueryTypes.SELECT },
  )) as Array<{ table_name: string }>;
  const found: Record<string, number> = {};
  for (const { table_name } of tables) {
    const [{ n }] = (await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM ${table_name} WHERE organization_id = :organizationId`,
      { replacements: { organizationId }, type: QueryTypes.SELECT },
    )) as Array<{ n: number }>;
    if (n > 0) found[table_name] = n;
  }
  return found;
}

/** Rows in the core tables whose foreign keys or missing keys could stop or survive the delete. */
async function seedCore(organization_id: number, userId: number): Promise<void> {
  const org = { organization_id };
  const framework_type = "eu_ai_act";

  const agent = await add("agent_primitives", {
    ...org,
    primitive_type: "agent",
    external_id: `a-${organization_id}`,
    display_name: "Agent",
    source_system: "manual",
  });
  await add("agent_discovery_sync_log", { ...org, source_system: "manual" });
  await add("agent_audit_log", { ...org, agent_primitive_id: agent, action: "created" });
  const file = await add("files", { ...org, filename: "f.txt", uploaded_by: userId });
  await add("evidence_ai_analysis", { ...org, file_id: file });
  await add("control_readiness_scores", {
    ...org,
    control_id: organization_id,
    framework_type,
    overall_score: 1,
    readiness_level: "low",
  });
  await add("framework_readiness_scores", { ...org, framework_type });
  await add("readiness_history", { ...org, framework_type, avg_score: 1 });
  await add("ai_content_metadata", {
    ...org,
    entity_type: "file",
    entity_id: file,
    badge_type: "ai_generated",
  });
  // A shared scenario, so only the activation belongs to the organization.
  const scenario = await add("governance_scenarios", { name: `Scenario ${organization_id}` });
  await add("governance_scenario_activations", { ...org, scenario_id: scenario });

  // Model risk records hold their model with ON DELETE RESTRICT.
  const model = await add("model_inventories", { ...org, provider: "p", model: "m" });
  await add("mrm_validations", { ...org, model_inventory_id: model });
  await add("mrm_findings", { ...org, model_inventory_id: model, title: "Finding" });

  // So does an imported framework's implementation.
  const framework = await add("imported_frameworks", { ...org, name: "Imported" });
  const topic = await add("imported_framework_topics", {
    ...org,
    framework_id: framework,
    topic_number: "1",
    name: "Topic",
  });
  const subtopic = await add("imported_framework_subtopics", {
    ...org,
    topic_id: topic,
    subtopic_number: "1.1",
    name: "Subtopic",
  });
  const project = await add("projects", { ...org, project_title: "Project" });
  const link = await add("projects_imported_frameworks", {
    ...org,
    project_id: project,
    imported_framework_id: framework,
  });
  const topicImpl = await add("imported_framework_topic_impl", {
    ...org,
    project_imported_framework_id: link,
    topic_id: topic,
  });
  await add("imported_framework_subtopic_impl", {
    ...org,
    project_imported_framework_id: link,
    subtopic_id: subtopic,
    topic_impl_id: topicImpl,
  });

  // The ledger refuses deletes unless its organization is going.
  await add("audit_ledger", {
    ...org,
    entry_type: "event_log",
    entry_hash: "a".repeat(64),
    prev_hash: "0".repeat(64),
  });
  await add("audit_ledger_retention_checkpoints", {
    ...org,
    pruned_through_id: 0,
    anchor_hash: "a".repeat(64),
    cutoff: new Date(0),
    rows_deleted: 0,
  });
}

/** One row in every AI Gateway table that holds an organization, sealed logs included. */
async function seedGateway(organization_id: number, userId: number): Promise<void> {
  const org = { organization_id };
  const by = { ...org, created_by: userId };
  const past = new Date(Date.now() - 3 * 86400_000);

  const apiKey = await add("ai_gateway_api_keys", { ...by, key_name: "k", provider: "openai" });
  const endpoint = await add("ai_gateway_endpoints", {
    ...by,
    api_key_id: apiKey,
    display_name: "E",
    slug: `e-${organization_id}`,
    provider: "openai",
    model: "openai/m",
  });
  await add("ai_gateway_virtual_keys", {
    ...by,
    key_hash: `vh-${organization_id}`,
    key_prefix: "vw",
    name: "vk",
  });
  await add("ai_gateway_budgets", org);
  const guardrail = await add("ai_gateway_guardrails", {
    ...by,
    guardrail_type: "pii",
    name: "g",
  });
  await add("ai_gateway_guardrail_settings", org);
  await add("ai_gateway_endpoint_change_history", {
    ...org,
    endpoint_id: endpoint,
    action: "created",
  });
  await add("ai_gateway_guardrail_change_history", {
    ...org,
    guardrail_id: guardrail,
    action: "created",
  });
  const agentKey = await add("ai_gateway_mcp_agent_keys", {
    ...by,
    key_hash: `ah-${organization_id}`,
    key_prefix: "ag",
    name: "ak",
  });
  const server = await add("ai_gateway_mcp_servers", {
    ...by,
    name: "s",
    slug: `s-${organization_id}`,
    url: "http://127.0.0.1:1",
  });
  const tool = await add("ai_gateway_mcp_tools", { ...org, server_id: server, tool_name: "t" });
  await add("ai_gateway_mcp_approval_requests", {
    ...org,
    agent_key_id: agentKey,
    tool_id: tool,
    tool_name: "t",
    expires_at: new Date(Date.now() + 86400_000),
  });
  await add("ai_gateway_mcp_guardrail_rules", { ...by, name: "r", rule_type: "block" });

  const logs: Array<[string, string, Record<string, unknown>]> = [
    ["spend", "ai_gateway_spend_logs", { model: "m", provider: "openai" }],
    ["guardrail", "ai_gateway_guardrail_logs", { guardrail_type: "pii", action_taken: "blocked" }],
    ["agent_control", "ai_gateway_mcp_audit_logs", { tool_name: "t", result_status: "ok" }],
  ];
  for (const [type, table, row] of logs) {
    // Two sealed rows: one removed on purpose (leaves a removal), one left.
    const removed = await add(table, { ...org, ...row, created_at: past });
    await add(table, { ...org, ...row, created_at: past });
    await sequelize.query(
      `SELECT ai_gateway_seal_logs(:organization_id, :type, interval '0', 1000)`,
      { replacements: { organization_id, type } },
    );
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(`SELECT set_config('verifywise.gateway_log_delete', 'test', true)`, {
        transaction,
      });
      await sequelize.query(`DELETE FROM ${table} WHERE id = :removed`, {
        replacements: { removed },
        transaction,
      });
    });
    await sequelize.query(
      `INSERT INTO ai_gateway_log_prune_checkpoints
         (organization_id, log_type, through_seq, through_id, cutoff)
       SELECT organization_id, log_type, seq, through_id, now() - interval '2 days'
         FROM ai_gateway_log_seals
        WHERE organization_id = :organization_id AND log_type = :type`,
      { replacements: { organization_id, type } },
    );
  }
  await add("ai_gateway_log_exports", { ...org, log_type: "spend" });
}

describe("deleting an organization", () => {
  afterAll(async () => {
    await cleanupDatabase();
    await sequelize.close();
  });

  it("removes every row the organization owns and leaves the others", async () => {
    await cleanupDatabase();
    const doomed = await createTestOrganization("Doomed");
    const kept = await createTestOrganization("Kept");
    const gateway = await exists("ai_gateway_spend_logs");

    for (const organizationId of [doomed, kept]) {
      const userId = await createTestUser(
        organizationId,
        1,
        `org-delete-${organizationId}-${Date.now()}@test.com`,
        "Password123!",
      );
      await seedCore(organizationId, userId);
      if (gateway) await seedGateway(organizationId, userId);
    }
    const keptBefore = await rowsOf(kept);
    if (gateway) {
      expect(keptBefore).toMatchObject({
        ai_gateway_spend_logs: 1,
        ai_gateway_log_seals: 3,
        ai_gateway_log_removals: 3,
        ai_gateway_log_prune_checkpoints: 3,
      });
    }

    await expect(deleteOrganization(doomed)).resolves.toEqual({ usersRemoved: 1 });

    expect(await rowsOf(doomed)).toEqual({});
    expect(await rowsOf(kept)).toEqual(keptBefore);
  });
});
