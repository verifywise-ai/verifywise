jest.setTimeout(120000);

/**
 * Shadow AI rule recipients are members of the rule's organization: a user of
 * another organization is never stored as a recipient, and a recipient who is
 * no longer a member is not read back (so the alert is not sent to them).
 * Recipients are written in one statement however many there are.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createRuleQuery,
  getActiveRulesQuery,
  getAllRulesQuery,
  updateRuleQuery,
} from "../../utils/shadowAiRules.utils";

let seq = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++seq}@shadow.test`;

function countQueries() {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  (sequelize as any).query = (...args: any[]) => {
    counter.count++;
    return origQuery(...(args as [any]));
  };
  return {
    counter,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

const ruleInput = (createdBy: number, notification_user_ids: unknown[]) => ({
  name: "New tool alert",
  is_active: true,
  trigger_type: "new_tool_detected",
  trigger_config: {},
  actions: [{ type: "send_alert" }],
  created_by: createdBy,
  notification_user_ids: notification_user_ids as number[],
});

afterEach(async () => {
  await cleanupDatabase();
});

describe("Shadow AI rule recipients", () => {
  async function setup() {
    const orgA = await createTestOrganization();
    const orgB = await createTestOrganization();
    const adminA = await createTestUser(orgA, 1, email("a"), "Password123!");
    const memberA = await createTestUser(orgA, 3, email("m"), "Password123!");
    const userB = await createTestUser(orgB, 1, email("b"), "Password123!");
    return { orgA, orgB, adminA, memberA, userB };
  }

  const storedRecipients = async (ruleId: number) => {
    const [rows] = await sequelize.query(
      `SELECT organization_id, user_id FROM shadow_ai_rule_notifications
        WHERE rule_id = :ruleId ORDER BY user_id`,
      { replacements: { ruleId } },
    );
    return rows as { organization_id: number; user_id: number }[];
  };

  it("stores only members of the organization, in one statement", async () => {
    const s = await setup();

    const { counter, restore } = countQueries();
    let rule: any;
    try {
      rule = await createRuleQuery(
        s.orgA,
        ruleInput(s.adminA, [s.memberA, s.userB, "not-an-id", s.memberA, s.adminA, 0]),
      );
    } finally {
      restore();
    }

    expect(rule.notification_user_ids).toEqual([s.memberA, s.adminA]);
    expect(await storedRecipients(rule.id)).toEqual(
      [s.adminA, s.memberA]
        .sort((x, y) => x - y)
        .map((user_id) => ({ organization_id: s.orgA, user_id })),
    );
    // rule insert + one recipients insert (one per recipient before)
    expect(counter.count).toBe(2);
  });

  it("replaces recipients on update with members only", async () => {
    const s = await setup();
    const rule = await createRuleQuery(s.orgA, ruleInput(s.adminA, [s.adminA]));

    const updated = await updateRuleQuery(s.orgA, rule.id!, {
      notification_user_ids: [s.userB, s.memberA],
    });

    expect(updated!.notification_user_ids).toEqual([s.memberA]);
    expect((await storedRecipients(rule.id!)).map((r) => r.user_id)).toEqual([s.memberA]);
  });

  it("does not read back a recipient who is not, or no longer, a member", async () => {
    const s = await setup();
    const rule = await createRuleQuery(s.orgA, ruleInput(s.adminA, [s.adminA, s.memberA]));
    // a row written before recipients were checked
    await sequelize.query(
      `INSERT INTO shadow_ai_rule_notifications (organization_id, rule_id, user_id)
       VALUES (:orgA, :ruleId, :userB)`,
      { replacements: { orgA: s.orgA, ruleId: rule.id, userB: s.userB } },
    );
    // and a member who has left the organization (a user keeps at least one
    // membership, so they move to org B)
    await sequelize.query(
      `INSERT INTO organization_members (organization_id, user_id, role_id) VALUES (:orgB, :memberA, 3)`,
      { replacements: { orgB: s.orgB, memberA: s.memberA } },
    );
    await sequelize.query(
      `DELETE FROM organization_members WHERE organization_id = :orgA AND user_id = :memberA`,
      { replacements: { orgA: s.orgA, memberA: s.memberA } },
    );

    const [active] = await getActiveRulesQuery(s.orgA);
    const [all] = await getAllRulesQuery(s.orgA);

    expect(active.notification_user_ids).toEqual([s.adminA]);
    expect(all.notification_user_ids).toEqual([s.adminA]);
  });
});
