const mockLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: (...args: unknown[]) => mockLog(...args),
  logStructuredError: (...args: unknown[]) => mockLog(...args),
}));
jest.mock("../../../database/db", () => ({ sequelize: {} }));
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (_org: number, work: () => unknown) => work(),
}));
const mockAudit = jest.fn();
const mockLedgerOn = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockAudit(...args),
  isAuditLedgerEnabled: (...args: unknown[]) => mockLedgerOn(...args),
}));
const mockConnection = jest.fn();
jest.mock("../connection.service", () => ({
  ...jest.requireActual("../connection.service"),
  loadConnection: (...args: unknown[]) => mockConnection(...args),
}));
const mockTeams = jest.fn();
jest.mock("../teams.service", () => ({ listTeams: (...args: unknown[]) => mockTeams(...args) }));
const mockSettings = jest.fn();
jest.mock("../settings.service", () => ({
  ...jest.requireActual("../settings.service"),
  readSettings: (...args: unknown[]) => mockSettings(...args),
}));
const mockResults = jest.fn();
jest.mock("../results.service", () => ({
  readPromptResults: (...args: unknown[]) => mockResults(...args),
}));
const graph = {
  getGroupMembers: jest.fn(),
  getUserPrompts: jest.fn(),
  getPerson: jest.fn(),
  checkAccess: jest.fn(),
};
jest.mock("../graphClient", () => ({
  ...jest.requireActual("../graphClient"),
  createGraphClient: () => graph,
}));

import {
  MICROSOFT_INTERACTIVE_LIMIT_MS,
  PROMPT_PREVIEW_MAX_PEOPLE,
  PROMPT_PREVIEW_MAX_PROMPTS,
} from "../copilotUsage.constants";
import { GraphError } from "../graphClient";
import { MicrosoftAuthError } from "../microsoftAuth";
import { previewPrompts } from "../prompts.service";

const team = (id: number) => ({ id, group_id: `g${id}`, name: `Team ${id}`, position: id });
const prompt = (id: string, minute = 0) => ({
  id,
  createdAt: new Date(Date.UTC(2026, 11, 12, 10, minute)).toISOString(),
  appClass: "X.Word",
  sessionId: `session ${id}`,
  text: `typed ${id}`,
});

/** Members by group, prompts by person. */
function microsoft(
  groups: Record<string, string[]>,
  prompts: Record<string, ReturnType<typeof prompt>[]>,
) {
  graph.getGroupMembers.mockImplementation(async (id: string) => groups[id]);
  graph.getUserPrompts.mockImplementation(async (id: string) => prompts[id] ?? []);
  graph.getPerson.mockImplementation(async (id: string) => ({ name: `Name ${id}`, email: null }));
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env.COPILOT_USAGE_PROMPT_PREVIEW = "true";
  mockAudit.mockResolvedValue(true);
  mockLedgerOn.mockResolvedValue(true);
  mockConnection.mockResolvedValue({ id: 5, status: "active", tenant_id: "t" });
  mockTeams.mockResolvedValue([team(1), team(2)]);
  mockSettings.mockResolvedValue({ show_employee_names: true });
  microsoft(
    { g1: ["ann", "bob"], g2: ["bob", "cy"] },
    { ann: [prompt("a", 1)], bob: [prompt("b", 3)], cy: [prompt("c", 2)] },
  );
});
afterAll(() => {
  delete process.env.COPILOT_USAGE_PROMPT_PREVIEW;
});

it("answers newest first, with each person once in their first team", async () => {
  const preview = await previewPrompts(1, 9);
  expect(preview.prompts.map((p) => [p.text, p.employee?.name, p.team])).toEqual([
    ["typed b", "Name bob", "Team 1"],
    ["typed c", "Name cy", "Team 2"],
    ["typed a", "Name ann", "Team 1"],
  ]);
  expect(preview).toMatchObject({
    total: 3,
    people_covered: 3,
    people_read: 3,
    people_not_readable: 0,
  });
  expect(graph.getUserPrompts).toHaveBeenCalledTimes(3);
});

it("describes every prompt found for the charts, with no text and no person", async () => {
  const many = Array.from({ length: PROMPT_PREVIEW_MAX_PROMPTS + 5 }, (_, i) => prompt(`x${i}`));
  microsoft({ g1: ["ann"], g2: [] }, { ann: many });
  const preview = await previewPrompts(1, 9);
  expect(preview.activity).toHaveLength(PROMPT_PREVIEW_MAX_PROMPTS + 5);
  expect(preview.activity[0]).toEqual({
    created_at: many[0].createdAt,
    app_class: "X.Word",
    team: "Team 1",
  });
  expect(preview.people_active).toBe(1);
});

it("adds the results in the order of the prompts, for a viewer who may open them", async () => {
  mockResults.mockImplementation(async (_org, _tenant, asked: Array<{ id: string }>) =>
    asked.map(({ id }) => ({ status: "finding", purpose: `use of ${id}` })),
  );
  const preview = await previewPrompts(1, 9, undefined, true);
  expect(preview.prompts.map((p) => [p.id, p.result?.purpose])).toEqual([
    ["b", "use of b"],
    ["c", "use of c"],
    ["a", "use of a"],
  ]);
  expect(mockResults).toHaveBeenCalledWith(1, "t", [
    { userId: "bob", id: "b", createdAt: prompt("b", 3).createdAt },
    { userId: "cy", id: "c", createdAt: prompt("c", 2).createdAt },
    { userId: "ann", id: "a", createdAt: prompt("a", 1).createdAt },
  ]);
  expect(mockAudit.mock.calls[0][0].description).toContain("3 Copilot prompts and their results");
});

it("neither looks up nor answers results for anybody else", async () => {
  const preview = await previewPrompts(1, 9);
  expect(mockResults).not.toHaveBeenCalled();
  expect(preview.prompts.some((p) => "result" in p)).toBe(false);
});

it("does not pass on which conversation a prompt belongs to", async () => {
  microsoft({ g1: ["a"], g2: [] }, { a: [prompt("1")] });
  expect(JSON.stringify(await previewPrompts(1, 9))).not.toContain("session");
});

it.each([
  [0, 0],
  [4, null],
  [5, 5],
])("with names off, %j active people read as %j", async (count, shown) => {
  mockSettings.mockResolvedValue({ show_employee_names: false });
  const people = ["a", "b", "c", "d", "e"];
  microsoft(
    { g1: people, g2: [] },
    Object.fromEntries(people.slice(0, count).map((person) => [person, [prompt(person)]])),
  );
  await expect(previewPrompts(1, 9)).resolves.toMatchObject({ people_active: shown });
});

it("with names off, does not tell that fewer than five people were read", async () => {
  mockSettings.mockResolvedValue({ show_employee_names: false });
  graph.getUserPrompts.mockImplementation(async (id: string) => {
    if (id !== "ann") throw new GraphError("forbidden", 403);
    return [prompt("a")];
  });
  await expect(previewPrompts(1, 9)).resolves.toMatchObject({
    people_covered: 3,
    people_left_out: 0,
    people_active: null,
    people_read: null,
    people_not_readable: null,
  });
});

it("records the view without any prompt text, and gives no answer when it cannot", async () => {
  await previewPrompts(1, 9);
  expect(mockAudit).toHaveBeenCalledWith(
    expect.objectContaining({ organizationId: 1, userId: 9, entityId: 5 }),
  );
  expect(JSON.stringify([mockAudit.mock.calls, mockLog.mock.calls])).not.toContain("typed");
  mockAudit.mockRejectedValue(new Error("ledger down"));
  await expect(previewPrompts(1, 9)).rejects.toThrow("ledger down");
  // The ledger was turned off after the first check.
  mockAudit.mockResolvedValue(false);
  await expect(previewPrompts(1, 9)).rejects.toMatchObject({ code: "audit_ledger_off" });
});

it("asks for and returns no names when they are off, nor a small team's name", async () => {
  mockSettings.mockResolvedValue({ show_employee_names: false });
  microsoft(
    { g1: ["ann"], g2: ["b1", "b2", "b3", "b4", "b5"] },
    {
      ann: [prompt("a", 2)],
      b1: [prompt("b", 1)],
    },
  );
  const preview = await previewPrompts(1, 9);
  expect(preview.prompts.map((p) => [p.employee, p.team])).toEqual([
    [null, null],
    [null, "Team 2"],
  ]);
  expect(graph.getPerson).not.toHaveBeenCalled();
});

it("counts a person Microsoft refuses and reads the others", async () => {
  graph.getUserPrompts.mockImplementation(async (id: string) => {
    if (id === "ann") throw new GraphError("forbidden", 403);
    if (id === "bob") throw new GraphError("not_found", 404);
    return [prompt("c")];
  });
  await expect(previewPrompts(1, 9)).resolves.toMatchObject({
    total: 1,
    people_read: 1,
    people_not_readable: 2,
  });
});

it("tells a missing permission from missing licences when nobody can be read", async () => {
  graph.getUserPrompts.mockRejectedValue(new GraphError("forbidden", 403));
  await expect(previewPrompts(1, 9)).resolves.toMatchObject({ people_not_readable: 3 });
  graph.checkAccess.mockRejectedValue(new GraphError("forbidden"));
  await expect(previewPrompts(1, 9)).rejects.toMatchObject({ code: "permission_missing" });
});

it("does not name a large team when fewer than five of its people count in it", async () => {
  mockSettings.mockResolvedValue({ show_employee_names: false });
  microsoft({ g1: ["a", "b", "c", "d"], g2: ["a", "b", "c", "d", "e"] }, { e: [prompt("e")] });
  const preview = await previewPrompts(1, 9);
  expect(preview.prompts.map((p) => p.team)).toEqual([null]);
});

it("reads from every team when there are more people than it can read", async () => {
  const many = Array.from({ length: PROMPT_PREVIEW_MAX_PEOPLE + 10 }, (_, i) => `p${i}`);
  microsoft({ g1: many, g2: ["legal1", "legal2"] }, {});
  await previewPrompts(1, 9);
  const read = graph.getUserPrompts.mock.calls.map(([person]) => person);
  expect(read).toHaveLength(PROMPT_PREVIEW_MAX_PEOPLE);
  expect(read).toEqual(expect.arrayContaining(["legal1", "legal2"]));
});

it("stops the other reads once one fails", async () => {
  let other: AbortSignal | undefined;
  graph.getUserPrompts.mockImplementation((id: string, _period: unknown, signal: AbortSignal) => {
    if (id === "ann") return Promise.reject(new GraphError("throttled"));
    other = signal;
    return new Promise(() => undefined);
  });
  await expect(previewPrompts(1, 9)).rejects.toMatchObject({ code: "microsoft_unavailable" });
  expect(other?.aborted).toBe(true);
});

it("stops at the limits and says how much there is", async () => {
  const many = Array.from({ length: PROMPT_PREVIEW_MAX_PEOPLE + 3 }, (_, i) => `p${i}`);
  microsoft(
    { g1: many, g2: [] },
    {
      p0: Array.from({ length: PROMPT_PREVIEW_MAX_PROMPTS + 10 }, (_, i) => prompt(`x${i}`, i)),
    },
  );
  const preview = await previewPrompts(1, 9);
  expect(preview.prompts).toHaveLength(PROMPT_PREVIEW_MAX_PROMPTS);
  expect(preview).toMatchObject({
    total: PROMPT_PREVIEW_MAX_PROMPTS + 10,
    people_covered: PROMPT_PREVIEW_MAX_PEOPLE + 3,
    people_left_out: 3,
    people_read: PROMPT_PREVIEW_MAX_PEOPLE,
  });
});

it.each([
  ["throttled", "microsoft_unavailable"],
  ["unauthorized", "microsoft_error"],
] as const)("fails as a whole on %s", async (code, expected) => {
  graph.getUserPrompts.mockRejectedValue(new GraphError(code));
  await expect(previewPrompts(1, 9)).rejects.toMatchObject({ code: expected });
  expect(mockAudit).not.toHaveBeenCalled();
});

it.each([
  ["prompt_preview_off", () => delete process.env.COPILOT_USAGE_PROMPT_PREVIEW],
  ["not_connected", () => mockConnection.mockResolvedValue({ id: 5, status: "pending" })],
  ["audit_ledger_off", () => mockLedgerOn.mockResolvedValue(false)],
  ["no_teams", () => mockTeams.mockResolvedValue([])],
])("refuses with %s before asking Microsoft", async (code, arrange) => {
  arrange();
  await expect(previewPrompts(1, 9)).rejects.toMatchObject({ code });
  expect(graph.getGroupMembers).not.toHaveBeenCalled();
});

describe("the period", () => {
  const HOUR = 60 * 60 * 1000;
  const NOW = new Date("2026-12-13T10:20:30.000Z");
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => jest.useRealTimers());

  it.each([
    [undefined, "7d", NOW.getTime() - 7 * 24 * HOUR, "last 7 days"],
    [{}, "7d", NOW.getTime() - 7 * 24 * HOUR, "last 7 days"],
    [{ period: "24h" }, "24h", NOW.getTime() - 24 * HOUR, "last 24 hours"],
    [{ period: "7d" }, "7d", NOW.getTime() - 7 * 24 * HOUR, "last 7 days"],
    [{ period: "30d" }, "30d", NOW.getTime() - 30 * 24 * HOUR, "last 30 days"],
    [{ period: "all" }, "all", Date.UTC(2023, 0, 1), "all time"],
  ])("of %j is %s, asked for with both bounds", async (body, period, start, recorded) => {
    const from = new Date(start);
    const preview = await previewPrompts(1, 9, body);
    expect(graph.getUserPrompts).toHaveBeenCalledTimes(3);
    for (const [, asked] of graph.getUserPrompts.mock.calls) {
      expect(asked).toEqual({ from, to: NOW });
    }
    expect(preview).toMatchObject({ period, from: from.toISOString(), to: NOW.toISOString() });
    expect(preview).not.toHaveProperty("days");
    expect(mockAudit.mock.calls[0][0].description).toBe(
      `Viewed 3 Copilot prompts in the preview (period: ${recorded}, teams: g1, g2)`,
    );
  });

  it.each([
    [{ period: "90d" }],
    [{ period: "toString" }],
    [{ period: "" }],
    [{ period: null }],
    [{ period: 7 }],
    [{ period: ["7d"] }],
    [{ period: "7d", days: 7 }],
    [{ days: 7 }],
    [[]],
    [null],
    ["7d"],
  ])("is refused before anything is read or recorded: %j", async (body) => {
    await expect(previewPrompts(1, 9, body)).rejects.toMatchObject({
      code: "invalid_period",
      status: 400,
    });
    expect(graph.getGroupMembers).not.toHaveBeenCalled();
    expect(graph.getUserPrompts).not.toHaveBeenCalled();
    expect(mockAudit).not.toHaveBeenCalled();
  });

  /** Group members read by the real client, over a connection that answers as `fetch` does. */
  const membersOver = (fetch: () => Promise<Response>) => {
    const { createGraphClient } = jest.requireActual("../graphClient");
    const client = createGraphClient("11111111-2222-3333-4444-555555555555", {
      fetch,
      getToken: async () => "token",
    });
    graph.getGroupMembers.mockImplementation((_group: string, signal: AbortSignal) =>
      client.getGroupMembers("22222222-2222-3333-4444-555555555555", signal),
    );
  };
  const hang = () => new Promise<never>(() => undefined);

  describe.each([
    ["24h", "read_too_slow"],
    ["7d", "period_too_long"],
    ["30d", "period_too_long"],
    ["all", "period_too_long"],
  ])("%s ended by our own time limit says only that: %s", (period, code) => {
    it.each<[string, () => void]>([
      ["the members hang", () => graph.getGroupMembers.mockImplementation(hang)],
      [
        // Part of a period must not pass for all of it.
        "one person's prompts hang",
        () =>
          graph.getUserPrompts.mockImplementation((id: string) =>
            id === "ann" ? Promise.resolve([prompt("a")]) : hang(),
          ),
      ],
      [
        "Microsoft asks to wait longer than the limit",
        () =>
          membersOver(
            async () => new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
          ),
      ],
    ])("when %s", async (_case, arrange) => {
      arrange();
      const failed = expect(previewPrompts(1, 9, { period })).rejects.toMatchObject({
        code,
        status: 502,
      });
      await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS);
      await failed;
      expect(mockAudit).not.toHaveBeenCalled();
    });
  });

  describe.each(["24h", "all"])("%s keeps the outage message", (period) => {
    it.each([
      new GraphError("unavailable"),
      new GraphError("throttled"),
      new MicrosoftAuthError("unavailable"),
    ])("for an outage of Microsoft's own (%s)", async (outage) => {
      graph.getUserPrompts.mockRejectedValue(outage);
      await expect(previewPrompts(1, 9, { period })).rejects.toMatchObject({
        code: "microsoft_unavailable",
      });
    });

    it("for a connection that keeps failing before the limit", async () => {
      const fetch = jest.fn().mockRejectedValue(new TypeError("fetch failed"));
      membersOver(fetch);
      const failed = expect(previewPrompts(1, 9, { period })).rejects.toMatchObject({
        code: "microsoft_unavailable",
      });
      await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS - 1);
      await failed;
      expect(fetch).toHaveBeenCalledTimes(5);
    });
  });

  it("hides counts of fewer than five people for the chosen period alone", async () => {
    mockSettings.mockResolvedValue({ show_employee_names: false });
    const people = ["a", "b", "c", "d", "e"];
    microsoft({ g1: people, g2: [] }, {});
    graph.getUserPrompts.mockImplementation(async (id: string, { from }: { from: Date }) =>
      id === "a" || from.getTime() < NOW.getTime() - 24 * HOUR ? [prompt(id)] : [],
    );
    await expect(previewPrompts(1, 9, { period: "24h" })).resolves.toMatchObject({
      people_active: null,
    });
    await expect(previewPrompts(1, 9, { period: "30d" })).resolves.toMatchObject({
      people_active: 5,
    });
  });
});
