const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
}));

import { CopilotUsageError } from "../copilotUsage.errors";
import { getOverview, saveSettings } from "../settings.service";

const DEFAULTS = {
  ai_app: null,
  llm_key: null,
  daily_limit: 5000,
  retention_days: 90,
  show_employee_names: true,
  earlier_days: 0,
  notify_owner: true,
  notify_user_ids: null,
};
const ROW = {
  ai_app_id: 3,
  ai_app_name: "Copilot",
  llm_key_id: 4,
  llm_key_provider: "OpenAI",
  llm_key_model: "gpt-4o",
  daily_limit: 700,
  retention_days: 45,
  show_employee_names: false,
  earlier_days: 7,
  notify_owner: false,
  notify_user_ids: [1],
};

/** The database answers: the settings row, owned apps and keys, and the Admins asked for. */
let settingsRow: Record<string, unknown> | null;
let owned: { ai_apps: number[]; llm_keys: number[]; admins: number[] };

type Replacements = Record<string, any>;

beforeEach(() => {
  jest.resetAllMocks();
  settingsRow = ROW;
  owned = { ai_apps: [3], llm_keys: [4], admins: [1, 2] };
  mockQuery.mockImplementation(async (sql: string, options: { replacements: Replacements }) => {
    const { id, userIds } = options.replacements;
    if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql)) return [[], 0];
    if (/SELECT id FROM ai_apps/.test(sql)) return owned.ai_apps.includes(id) ? [{ id }] : [];
    if (/SELECT id FROM llm_keys/.test(sql)) return owned.llm_keys.includes(id) ? [{ id }] : [];
    if (/m\.user_id IN/.test(sql)) {
      return owned.admins.filter((m) => userIds.includes(m)).map((user_id) => ({ user_id }));
    }
    if (/daily_limit/.test(sql)) return settingsRow ? [settingsRow] : [];
    return [];
  });
});

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

const writes = (pattern: RegExp): Array<[string, Replacements]> =>
  mockQuery.mock.calls
    .filter(([sql]) => pattern.test((sql as string).trim()))
    .map(([sql, options]) => [sql, options.replacements]);

describe("getOverview", () => {
  it("answers the table's defaults when nothing is stored", async () => {
    settingsRow = null;
    expect(await getOverview(1)).toEqual({
      connection: expect.objectContaining({ status: "not_connected", tenant_id: null }),
      teams: [],
      settings: DEFAULTS,
      admins: [],
    });
  });

  it("names the AI app and describes the LLM key without its value", async () => {
    const { settings } = await getOverview(1);
    expect(settings).toEqual({
      ai_app: { id: 3, name: "Copilot" },
      llm_key: { id: 4, provider: "OpenAI", model: "gpt-4o" },
      daily_limit: 700,
      retention_days: 45,
      show_employee_names: false,
      earlier_days: 7,
      notify_owner: false,
      notify_user_ids: [1],
    });
    for (const [sql] of mockQuery.mock.calls) expect(sql).not.toMatch(/\bk\.(key|\*)/);
  });

  it("answers null for an app and a key that are gone", async () => {
    settingsRow = { ...ROW, ai_app_id: null, ai_app_name: null, llm_key_id: null };
    expect((await getOverview(1)).settings).toMatchObject({ ai_app: null, llm_key: null });
  });
});

describe("saveSettings validation", () => {
  it.each([
    [{ daily_limit: 99 }, "invalid_daily_limit"],
    [{ daily_limit: 50001 }, "invalid_daily_limit"],
    [{ daily_limit: "500" }, "invalid_daily_limit"],
    [{ daily_limit: 500.5 }, "invalid_daily_limit"],
    [{ daily_limit: null }, "invalid_daily_limit"],
    [{ retention_days: 29 }, "invalid_retention_days"],
    [{ retention_days: 366 }, "invalid_retention_days"],
    [{ retention_days: "90" }, "invalid_retention_days"],
    [{ retention_days: 90.5 }, "invalid_retention_days"],
    [{ show_employee_names: "true" }, "invalid_show_employee_names"],
    [{ show_employee_names: 1 }, "invalid_show_employee_names"],
    [{ show_employee_names: null }, "invalid_show_employee_names"],
    [{ earlier_days: 14, confirm_earlier_prompts: true }, "invalid_earlier_days"],
    [{ earlier_days: "7", confirm_earlier_prompts: true }, "invalid_earlier_days"],
    [{ earlier_days: null }, "invalid_earlier_days"],
    [{ earlier_days: 7 }, "earlier_prompts_not_confirmed"],
    [{ earlier_days: 30, confirm_earlier_prompts: false }, "earlier_prompts_not_confirmed"],
    [{ earlier_days: 30, confirm_earlier_prompts: "true" }, "earlier_prompts_not_confirmed"],
    [{ confirm_earlier_prompts: true }, "invalid_settings"],
    [{ notify_owner: 1 }, "invalid_notify_owner"],
    [{ notify_owner: null }, "invalid_notify_owner"],
    [{ notify_user_ids: "1" }, "invalid_notify_users"],
    [{ notify_user_ids: ["1"] }, "invalid_notify_users"],
    [{ notify_user_ids: [1, 1] }, "invalid_notify_users"],
    [{ notify_user_ids: [2 ** 31] }, "invalid_notify_users"],
    [{ ai_app_id: "3" }, "invalid_ai_app"],
    [{ ai_app_id: 0 }, "invalid_ai_app"],
    [{ ai_app_id: 2 ** 31 }, "invalid_ai_app"],
    [{ llm_key_id: 4.5 }, "invalid_llm_key"],
    [{ llm_key_id: true }, "invalid_llm_key"],
    [{}, "invalid_settings"],
    [[], "invalid_settings"],
    [null, "invalid_settings"],
    ["daily_limit", "invalid_settings"],
    [{ daily_limit: 500, tenant_id: "x" }, "invalid_settings"],
    [{ constructor: 1 }, "invalid_settings"],
    [JSON.parse('{"__proto__": 1}'), "invalid_settings"],
  ])("refuses %j with 400 %s and touches nothing", async (input, code) => {
    expect(await failure(saveSettings(1, input))).toMatchObject({ status: 400, code });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([
    { daily_limit: 100 },
    { daily_limit: 50000 },
    { retention_days: 30 },
    { retention_days: 365 },
    { show_employee_names: false },
    { earlier_days: 0 },
    { earlier_days: 7, confirm_earlier_prompts: true },
    { earlier_days: 30, confirm_earlier_prompts: true },
  ])("accepts %j", async (input) => {
    await expect(saveSettings(1, input)).resolves.toBeDefined();
  });

  it.each([
    [{ ai_app_id: 9 }, "invalid_ai_app"],
    [{ llm_key_id: 9 }, "invalid_llm_key"],
  ])("refuses %j of another organization like one that does not exist", async (input, code) => {
    expect(await failure(saveSettings(1, input))).toMatchObject({ status: 400, code });
    expect(writes(/^(INSERT|UPDATE|DELETE)/)).toHaveLength(0);
  });
});

describe("saveSettings", () => {
  it("writes only the fields sent, for the organization", async () => {
    await saveSettings(7, { daily_limit: 900 });
    const [[sql, replacements], ...others] = writes(/^UPDATE/);
    expect(others).toHaveLength(0);
    expect(sql).toMatch(/SET daily_limit = :daily_limit, updated_at = now\(\)/);
    expect(sql).toMatch(/WHERE organization_id = :orgId/);
    expect(replacements).toEqual({ orgId: 7, daily_limit: 900 });
  });

  it("does not store the confirmation of earlier prompts", async () => {
    await saveSettings(7, { earlier_days: 30, confirm_earlier_prompts: true });
    const [[sql, replacements]] = writes(/^UPDATE/);
    expect(sql).toMatch(/SET earlier_days = :earlier_days, updated_at = now\(\)/);
    expect(replacements).toEqual({ orgId: 7, earlier_days: 30 });
  });

  it("clears the app and the key with null, without looking them up", async () => {
    await saveSettings(1, { ai_app_id: null, llm_key_id: null });
    expect(writes(/^UPDATE/)[0][1]).toEqual({ orgId: 1, ai_app_id: null, llm_key_id: null });
    expect(writes(/^SELECT id FROM/)).toHaveLength(0);
  });

  it("creates the row when there is none, and answers the settings before and after", async () => {
    const result = await saveSettings(1, { ai_app_id: 3 });
    expect(writes(/^INSERT/)[0][0]).toMatch(/ON CONFLICT \(organization_id\) DO NOTHING/);
    expect(result.before).toEqual(result.after);
    expect(result.after.ai_app).toEqual({ id: 3, name: "Copilot" });
  });
});

describe("who is notified", () => {
  it("is stored as an array, also when nobody is chosen", async () => {
    await saveSettings(7, { notify_owner: false, notify_user_ids: [2, 1] });
    await saveSettings(7, { notify_user_ids: [] });
    expect(writes(/^UPDATE/).map(([, replacements]) => replacements)).toEqual([
      { orgId: 7, notify_owner: false, notify_user_ids: "{2,1}" },
      { orgId: 7, notify_user_ids: "{}" },
    ]);
  });

  it("is every Admin again with null", async () => {
    await saveSettings(7, { notify_user_ids: null });
    expect(writes(/^UPDATE/)[0][1]).toEqual({ orgId: 7, notify_user_ids: null });
  });

  it("cannot be somebody who is not an Admin, and then nothing is written", async () => {
    const error = await failure(saveSettings(1, { notify_user_ids: [1, 99] }));
    expect(error).toMatchObject({ status: 400, code: "invalid_notify_users" });
    expect(writes(/^(INSERT|UPDATE|DELETE)/)).toHaveLength(0);
  });
});
