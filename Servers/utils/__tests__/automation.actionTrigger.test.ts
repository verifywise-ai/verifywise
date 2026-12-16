/**
 * An automation may only hold actions its trigger offers
 * (automation_triggers_actions), whatever the caller sends: the editor, the
 * API or the Advisor.
 */
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { sequelize } from "../../database/db";
import { createAutomationQuery, updateAutomationByIdQuery } from "../automation.utils";

const query = sequelize.query as jest.Mock;
const EMAIL = 1;
const TEAMS = 7;
const SCHEDULED_REPORT = 20;
const RISK_UPDATED = 5;
const LINKS: Record<number, number[]> = {
  [RISK_UPDATED]: [EMAIL, TEAMS],
  [SCHEDULED_REPORT]: [EMAIL],
};
const transaction = {} as any;

let savedActions: { action_type_id: number }[] = [];

beforeEach(() => {
  query.mockReset();
  savedActions = [];
  query.mockImplementation(async (sql: string, options: any = {}) => {
    const r = options.replacements ?? {};
    if (sql.includes("FROM automation_triggers_actions")) {
      return (LINKS[r.triggerId] ?? [])
        .filter((id) => r.wanted.includes(id))
        .map((action_id) => ({ action_id }));
    }
    if (sql.includes("FROM automation_actions WHERE key")) return [{ id: TEAMS }];
    if (sql.includes("INSERT INTO automations")) return [[{ id: 3, trigger_id: r.trigger_id }], 1];
    if (/UPDATE automations SET (?!legacy)/.test(sql))
      return [[{ id: 3, trigger_id: r.trigger_id }], 1];
    if (sql.includes("SELECT action_type_id") && options.type) return savedActions;
    return [[], 0];
  });
});

const teamsAction = {
  action_type_id: TEAMS,
  params: { webhook_url: "https://prod-1.westus.logic.azure.com/workflows/x?sig=s" },
};

describe("actions allowed for the trigger", () => {
  it("creates an automation whose actions the trigger offers", async () => {
    await expect(
      createAutomationQuery(
        { name: "A", trigger_id: RISK_UPDATED },
        [teamsAction],
        1,
        1,
        transaction,
      ),
    ).resolves.toMatchObject({ id: 3 });
  });

  it("refuses a Teams message on a scheduled report", async () => {
    await expect(
      createAutomationQuery(
        { name: "A", trigger_id: SCHEDULED_REPORT },
        [{ action_type_id: EMAIL }, teamsAction],
        1,
        1,
        transaction,
      ),
    ).rejects.toThrow("This action cannot be used with this trigger");
    expect(
      query.mock.calls.some(([sql]) => sql.includes("INSERT INTO automation_actions_data")),
    ).toBe(false);
  });

  it("refuses an update that sends such an action", async () => {
    await expect(
      updateAutomationByIdQuery(
        3,
        { name: "A", trigger_id: SCHEDULED_REPORT },
        [teamsAction],
        1,
        transaction,
      ),
    ).rejects.toThrow("This action cannot be used with this trigger");
  });

  it("refuses moving an automation with a saved Teams action to a scheduled report", async () => {
    savedActions = [{ action_type_id: EMAIL }, { action_type_id: TEAMS }];
    await expect(
      updateAutomationByIdQuery(3, { trigger_id: SCHEDULED_REPORT }, [], 1, transaction),
    ).rejects.toThrow("This action cannot be used with this trigger");
  });

  it("lets the switch alone change without looking at actions", async () => {
    await expect(
      updateAutomationByIdQuery(3, { is_active: false }, [], 1, transaction),
    ).resolves.toBeDefined();
    expect(query.mock.calls.some(([sql]) => sql.includes("automation_triggers_actions"))).toBe(
      false,
    );
  });
});
