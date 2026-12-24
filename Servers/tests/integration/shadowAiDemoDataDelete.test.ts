/**
 * Shadow AI: deleting demo data removes only what the demo seeder wrote.
 * Rows the organization created or received for real stay as they are.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  deleteShadowAiDemoData,
  insertShadowAiDemoData,
} from "../../infrastructure.layer/driver/shadowAiDemoData";
import { ensureTenantTool, updateToolCounters } from "../../services/shadowAiToolMatcher.service";

const TABLES = [
  "shadow_ai_tools",
  "shadow_ai_events",
  "shadow_ai_daily_rollups",
  "shadow_ai_monthly_rollups",
  "shadow_ai_rules",
  "shadow_ai_rule_notifications",
  "shadow_ai_alert_history",
  "shadow_ai_api_keys",
  "shadow_ai_syslog_config",
];

const q = <T = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query(sql, { type: QueryTypes.SELECT, replacements }) as Promise<T[]>;

const inTx = async (fn: (t: Transaction) => Promise<void>) => sequelize.transaction(fn);
const seed = (org: number, user: number) => inTx((t) => insertShadowAiDemoData(org, user, t));
const remove = (org: number) => inTx((t) => deleteShadowAiDemoData(org, t));

async function snapshot(org: number) {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    out[table] = await q(`SELECT * FROM ${table} WHERE organization_id = :org ORDER BY id`, {
      org,
    });
  }
  return out;
}

const counts = async (org: number) =>
  Object.fromEntries(
    Object.entries(await snapshot(org)).map(([table, rows]) => [table, rows.length]),
  );
const NOTHING = Object.fromEntries(TABLES.map((t) => [t, 0]));

async function newOrg(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const org = await createTestOrganization(`${label} ${suffix}`);
  const user = await createTestUser(org, 1, `${label}-${suffix}@test.com`, "Password123!");
  return { org, user };
}

const toolId = async (org: number, name: string) =>
  (
    await q(`SELECT id FROM shadow_ai_tools WHERE organization_id = :org AND name = :name`, {
      org,
      name,
    })
  )[0]?.id as number | undefined;

const ruleId = async (org: number, type: string) =>
  (
    await q(
      `SELECT id FROM shadow_ai_rules WHERE organization_id = :org AND trigger_type = :type`,
      { org, type },
    )
  )[0]?.id as number | undefined;

/** One real request to a tool, stored the way ingestion and the nightly jobs store it. */
async function realUsage(org: number, id: number) {
  const r = { org, id };
  await q(
    `INSERT INTO shadow_ai_events (organization_id, user_email, destination, detected_tool_id, event_timestamp, department)
     VALUES (:org, 'real.person@customer.test', 'chatgpt.com', :id, NOW(), 'Sales')`,
    r,
  );
  await q(
    `INSERT INTO shadow_ai_daily_rollups (organization_id, rollup_date, user_email, tool_id, department, total_events)
     VALUES (:org, CURRENT_DATE, 'real.person@customer.test', :id, 'Sales', 1)`,
    r,
  );
  await q(
    `INSERT INTO shadow_ai_monthly_rollups (organization_id, rollup_month, tool_id, department, total_events)
     VALUES (:org, DATE_TRUNC('month', CURRENT_DATE), :id, 'Sales', 1)`,
    r,
  );
  await updateToolCounters(org, id, 1, new Set(["real.person@customer.test"]));
}

async function realAlert(org: number, rule: number, tool: number) {
  await q(
    `INSERT INTO shadow_ai_alert_history (organization_id, rule_id, rule_name, trigger_type, trigger_data)
     VALUES (:org, :rule, 'High risk tool alert', 'risk_score_exceeded', :data)`,
    {
      org,
      rule,
      data: JSON.stringify({ tool_name: "DALL-E", tool_id: tool, risk_score: 85 }),
    },
  );
}

describe("deleting Shadow AI demo data", () => {
  beforeAll(async () => {
    await cleanupDatabase();
  });

  afterAll(async () => {
    await cleanupDatabase();
    await sequelize.close();
  });

  it("changes nothing in an organization that only has its own Shadow AI data", async () => {
    const { org, user } = await newOrg("real-only");
    const { id } = await ensureTenantTool(org, {
      name: "ChatGPT",
      vendor: "OpenAI",
      domains: ["chatgpt.com"],
    } as any);
    await realUsage(org, id);
    // A demo tool's name on a tool nobody used yet
    await ensureTenantTool(org, { name: "Cursor", domains: ["cursor.com"] } as any);
    // A tool of its own that does have the facts only the seeder sets today
    const { id: own } = await ensureTenantTool(org, {
      name: "Our tool",
      domains: ["x.test"],
    } as any);
    await q(`UPDATE shadow_ai_tools SET sso_support = true WHERE id = :own`, { own });
    await realUsage(org, own);
    await q(
      `UPDATE shadow_ai_monthly_rollups m SET created_at = t.created_at
       FROM shadow_ai_tools t WHERE t.id = m.tool_id AND m.organization_id = :org`,
      { org },
    );
    await q(
      `INSERT INTO shadow_ai_rules (organization_id, name, description, trigger_type, trigger_config, actions, is_active, created_by)
       VALUES (:org, 'New AI tool alert', 'Ours', 'new_tool_detected', '{}', '[]', false, :user)`,
      { org, user },
    );
    const [rule] = await q(
      `INSERT INTO shadow_ai_rules (organization_id, name, trigger_type, trigger_config, actions, is_active, created_by)
       VALUES (:org, 'Our rule', 'new_tool_detected', '{}', '[]', false, :user) RETURNING id`,
      { org, user },
    );
    await realAlert(org, rule.id, id);
    await q(
      `INSERT INTO shadow_ai_rule_notifications (organization_id, rule_id, user_id) VALUES (:org, :rule, :user)`,
      { org, rule: rule.id, user },
    );
    await q(
      `INSERT INTO shadow_ai_api_keys (organization_id, label, key_prefix, key_hash) VALUES (:org, 'proxy', 'vw_', :hash)`,
      { org, hash: `hash-${org}` },
    );
    await q(
      `INSERT INTO shadow_ai_syslog_config (organization_id, source_identifier, parser_type) VALUES (:org, 'fw1', 'zscaler')`,
      { org },
    );

    await seed(org, user); // skips: tools here have traffic
    const before = await snapshot(org);
    await remove(org);

    expect(await snapshot(org)).toEqual(before);
  });

  it("removes every seeded row, and only in the organization that asked", async () => {
    const a = await newOrg("seeded-a");
    const b = await newOrg("seeded-b");
    await seed(a.org, a.user);
    await seed(b.org, b.user);
    const otherBefore = await snapshot(b.org);

    await remove(a.org);

    expect(await counts(a.org)).toEqual(NOTHING);
    expect(await snapshot(b.org)).toEqual(otherBefore);
  });

  it("keeps real traffic, links and alerts on demo tools and rules, also on a second delete", async () => {
    const { org, user } = await newOrg("mixed");
    await seed(org, user);
    const chatgpt = (await toolId(org, "ChatGPT"))!;
    // Ingestion upserts by name, so real traffic lands on the demo row
    await ensureTenantTool(org, { name: "ChatGPT", domains: ["chatgpt.com"] } as any);
    await realUsage(org, chatgpt);

    await q(
      `UPDATE shadow_ai_tools SET governance_owner_id = :user WHERE organization_id = :org AND name = 'Cursor'`,
      { org, user },
    );
    await q(
      `UPDATE shadow_ai_tools SET model_inventory_id = 1 WHERE organization_id = :org AND name = 'Midjourney'`,
      { org },
    );
    await q(
      `UPDATE shadow_ai_tools SET risk_entry_id = 1 WHERE organization_id = :org AND name = 'DALL-E'`,
      { org },
    );
    for (const [name, isDemo] of [
      ["Gemini", false],
      ["Perplexity", true],
    ] as const) {
      await q(
        `INSERT INTO ai_apps (organization_id, name, shadow_ai_tool_id, is_demo) VALUES (:org, :name, :tool, :isDemo)`,
        { org, name, tool: await toolId(org, name), isDemo },
      );
    }

    // Real traffic whose events, or events and daily rollups, were purged since
    const claude = (await toolId(org, "Claude AI"))!;
    await realUsage(org, claude);
    await q(
      `DELETE FROM shadow_ai_events WHERE detected_tool_id = :claude AND user_email = :email`,
      {
        claude,
        email: "real.person@customer.test",
      },
    );
    await updateToolCounters(org, (await toolId(org, "GitHub Copilot"))!, 3, new Set(["x@y.test"]));

    const enabled = (await ruleId(org, "risk_score_exceeded"))!;
    const quiet = (await ruleId(org, "sensitive_department"))!;
    await q(`UPDATE shadow_ai_rules SET is_active = true WHERE id IN (:ids)`, {
      ids: [enabled, quiet],
    });
    await realAlert(org, enabled, chatgpt);

    await remove(org);

    const tools = await q(
      `SELECT name, total_events, total_users, sso_support, encryption_at_rest, data_residency
       FROM shadow_ai_tools WHERE organization_id = :org ORDER BY name`,
      { org },
    );
    expect(tools.map((t) => t.name)).toEqual([
      "ChatGPT",
      "Claude AI",
      "Cursor",
      "DALL-E",
      "Gemini",
      "GitHub Copilot",
      "Midjourney",
    ]);
    const facts = { sso_support: null, encryption_at_rest: null, data_residency: null };
    expect(tools[0]).toEqual({ name: "ChatGPT", total_events: 1, total_users: 1, ...facts });
    expect(tools[1]).toEqual({ name: "Claude AI", total_events: 1, total_users: 1, ...facts });
    expect(tools[2]).toEqual({ name: "Cursor", total_events: 0, total_users: 0, ...facts });
    expect(tools[5]).toMatchObject({ name: "GitHub Copilot", total_events: 3 });

    const after = await snapshot(org);
    expect(after.shadow_ai_events).toEqual([
      expect.objectContaining({ user_email: "real.person@customer.test" }),
    ]);
    expect(after.shadow_ai_daily_rollups).toEqual([
      expect.objectContaining({ tool_id: chatgpt, user_email: "real.person@customer.test" }),
      expect.objectContaining({ tool_id: claude, user_email: "real.person@customer.test" }),
    ]);
    expect(after.shadow_ai_monthly_rollups).toEqual([
      expect.objectContaining({ tool_id: chatgpt, department: "Sales" }),
      expect.objectContaining({ tool_id: claude, department: "Sales" }),
    ]);
    expect(after.shadow_ai_rules.map((r: any) => r.id)).toEqual(
      [enabled, quiet].sort((x, y) => x - y),
    );
    expect(after.shadow_ai_alert_history).toEqual([expect.objectContaining({ rule_id: enabled })]);

    await remove(org);
    expect(await snapshot(org)).toEqual(after);
  });

  it("can be seeded again when a demo tool with an owner and an enabled demo rule stayed", async () => {
    const { org, user } = await newOrg("reseed");
    const kept = () =>
      q(
        `SELECT total_events, total_users, sso_support, encryption_at_rest, data_residency
         FROM shadow_ai_tools WHERE organization_id = :org AND name = 'Claude AI'`,
        { org },
      );
    await seed(org, user);
    const seeded = { rows: await counts(org), kept: await kept() };
    await q(
      `UPDATE shadow_ai_tools SET governance_owner_id = :user WHERE organization_id = :org AND name = 'Claude AI'`,
      { org, user },
    );
    await q(`UPDATE shadow_ai_rules SET is_active = true WHERE id = :rule`, {
      rule: (await ruleId(org, "risk_score_exceeded"))!,
    });
    // The monthly job rewrote one of its rows, so that one is no longer as old as the tool
    await q(
      `UPDATE shadow_ai_monthly_rollups SET created_at = created_at + INTERVAL '1 day'
       WHERE id = (SELECT MIN(id) FROM shadow_ai_monthly_rollups WHERE tool_id = :tool)`,
      { tool: (await toolId(org, "Claude AI"))! },
    );
    await remove(org);

    await seed(org, user);

    expect({ rows: await counts(org), kept: await kept() }).toEqual(seeded);
    await remove(org);
    expect(await counts(org)).toEqual({
      ...NOTHING,
      shadow_ai_tools: 1,
      shadow_ai_monthly_rollups: 1,
      shadow_ai_rules: 1,
    });
    expect(await kept()).toEqual([
      {
        total_events: 0,
        total_users: 0,
        sso_support: null,
        encryption_at_rest: null,
        data_residency: null,
      },
    ]);
  });

  it("keeps a switched-off demo rule that already sent a real alert or has recipients", async () => {
    const { org, user } = await newOrg("used-rules");
    await seed(org, user);
    const alerted = (await ruleId(org, "risk_score_exceeded"))!;
    const notifying = (await ruleId(org, "new_tool_detected"))!;
    await realAlert(org, alerted, (await toolId(org, "DALL-E"))!);
    await q(
      `INSERT INTO shadow_ai_rule_notifications (organization_id, rule_id, user_id) VALUES (:org, :notifying, :user)`,
      { org, notifying, user },
    );

    await remove(org);

    const after = await snapshot(org);
    expect(after.shadow_ai_rules.map((r: any) => r.id)).toEqual(
      [notifying, alerted].sort((x, y) => x - y),
    );
    expect(after.shadow_ai_alert_history).toEqual([expect.objectContaining({ rule_id: alerted })]);
    expect(after.shadow_ai_rule_notifications).toHaveLength(1);
    expect(after.shadow_ai_tools).toEqual([]);
  });
});
