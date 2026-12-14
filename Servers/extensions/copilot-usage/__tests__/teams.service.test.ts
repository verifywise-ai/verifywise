const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));

const mockLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: (...args: unknown[]) => mockLog(...args),
  logStructuredError: (...args: unknown[]) => mockLog(...args),
}));

const mockMembers = jest.fn();
jest.mock("../graphClient", () => ({
  ...jest.requireActual("../graphClient"),
  createGraphClient: () => ({ getGroupMembers: mockMembers }),
}));

import { MICROSOFT_INTERACTIVE_LIMIT_MS } from "../copilotUsage.constants";
import { GraphError } from "../graphClient";
import { CopilotUsageError } from "../copilotUsage.errors";
import { checkTeam, normalizeGroupId, saveTeams } from "../teams.service";

const TENANT = "11111111-2222-3333-4444-555555555555";
const G1 = "abcdef12-0000-4000-8000-000000000001";
const G2 = "abcdef12-0000-4000-8000-000000000002";

const CONNECTION = { id: 5, status: "active", tenant_id: TENANT };

/** The database answers: the locked connection row, and the rows of every write. */
function database(connection: Record<string, unknown> | null = CONNECTION) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM copilot_usage_connections/.test(sql)) return connection ? [connection] : [];
    if (/^\s*SELECT/.test(sql)) return [];
    return [[], 0];
  });
}

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}

const writes = () =>
  mockQuery.mock.calls.filter(([sql]) => /^\s*(INSERT|DELETE|UPDATE)/.test(sql as string));

beforeEach(() => {
  jest.resetAllMocks();
  database();
});

describe("normalizeGroupId", () => {
  it("trims, drops braces and lower-cases", () => {
    expect(normalizeGroupId(" {ABCDEF12-0000-4000-8000-000000000001} ")).toBe(G1);
    expect(normalizeGroupId(G1.toUpperCase())).toBe(G1);
  });

  it.each(["", "not-a-uuid", "{abcdef12-0000-4000-8000-000000000001", `${G1}x`, "   "])(
    "gives null for %j",
    (raw) => {
      expect(normalizeGroupId(raw)).toBeNull();
    },
  );

  it("gives null for a value that is not a string", () => {
    expect(normalizeGroupId(undefined as never)).toBeNull();
    expect(normalizeGroupId(5 as never)).toBeNull();
  });
});

describe("saveTeams validation", () => {
  const team = (i: number) => ({
    group_id: `abcdef12-0000-4000-8000-${String(i).padStart(12, "0")}`,
    name: `Team ${i}`,
  });

  it.each([
    [[{ group_id: "nope", name: "A" }], "invalid_group_id"],
    [[{ group_id: 7, name: "A" }], "invalid_group_id"],
    [
      [
        { group_id: G1, name: "A" },
        { group_id: `{${G1.toUpperCase()}}`, name: "B" },
      ],
      "duplicate_group",
    ],
    [[{ group_id: G1, name: "   " }], "invalid_team_name"],
    [[{ group_id: G1, name: "x".repeat(121) }], "invalid_team_name"],
    [[{ group_id: G1, name: 5 }], "invalid_team_name"],
    [[{ group_id: G1, name: "a\u0000b" }], "invalid_team_name"],
    [[{ group_id: G1 }], "invalid_team_name"],
    [Array.from({ length: 21 }, (_, i) => team(i + 1)), "too_many_teams"],
    ["nope", "invalid_teams"],
    [null, "invalid_teams"],
    [{ 0: team(1) }, "invalid_teams"],
    [[null], "invalid_teams"],
    [["a string"], "invalid_teams"],
  ])("rejects %j with 400 %s and touches nothing", async (input, code) => {
    const error = await failure(saveTeams(1, input as never));
    expect(error).toMatchObject({ status: 400, code });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("accepts 20 teams and a 120 character name once trimmed", async () => {
    const input = Array.from({ length: 20 }, (_, i) => team(i + 1));
    input[0].name = `  ${"x".repeat(120)}  `;
    await expect(saveTeams(1, input)).resolves.toEqual({ before: [], after: [] });
    expect(writes().length).toBeGreaterThan(0);
  });

  it("stores the normalized id and the trimmed name, in order", async () => {
    await saveTeams(1, [
      { group_id: ` {${G2.toUpperCase()}} `, name: "  Second  " },
      { group_id: G1, name: "First" },
    ]);
    const upserts = writes().filter(([sql]) => /INSERT/.test(sql as string));
    expect(
      upserts.map(([, o]) => (o as { replacements: Record<string, unknown> }).replacements),
    ).toEqual([
      expect.objectContaining({ groupId: G2, name: "Second", position: 0 }),
      expect.objectContaining({ groupId: G1, name: "First", position: 1 }),
    ]);
  });
});

describe("saveTeams connection", () => {
  const input = [{ group_id: G1, name: "A" }];

  it.each([
    ["no connection row", null],
    ["pending", { ...CONNECTION, status: "pending" }],
    ["needs attention", { ...CONNECTION, status: "needs_attention" }],
    ["not connected", { ...CONNECTION, status: "not_connected", tenant_id: null }],
  ])("is 409 not_connected with %s, and writes nothing", async (_label, row) => {
    database(row as never);
    expect(await failure(saveTeams(1, input))).toMatchObject({
      status: 409,
      code: "not_connected",
    });
    expect(writes()).toHaveLength(0);
  });

  it("locks the connection row before it writes", async () => {
    await saveTeams(1, input);
    const first = mockQuery.mock.calls[0][0] as string;
    expect(first).toMatch(/FOR UPDATE/);
    expect(first).toMatch(/copilot_usage_connections/);
  });

  it("clears the list when given an empty one", async () => {
    await expect(saveTeams(1, [])).resolves.toEqual({ before: [], after: [] });
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toMatch(/^\s*DELETE FROM copilot_usage_teams/);
  });
});

describe("checkTeam", () => {
  it("returns the member count of the normalized group", async () => {
    mockMembers.mockResolvedValue(["a", "b", "c"]);
    await expect(checkTeam(1, ` {${G1.toUpperCase()}} `)).resolves.toEqual({ members: 3 });
    expect(mockMembers).toHaveBeenCalledWith(G1, expect.any(AbortSignal));
    expect(writes()).toHaveLength(0);
  });

  it("is a 502 after 30 seconds without an answer, and tells the count to stop", async () => {
    jest.useFakeTimers();
    try {
      mockMembers.mockImplementation(() => new Promise(() => undefined));
      let error: unknown;
      checkTeam(1, G1).catch((e) => (error = e));
      await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS - 1);
      expect(error).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);
      expect(error).toMatchObject({ status: 502, code: "microsoft_unavailable" });
      expect((mockMembers.mock.calls[0][1] as AbortSignal).aborted).toBe(true);
      expect(writes()).toHaveLength(0);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("rejects a bad id with 400 before any query", async () => {
    expect(await failure(checkTeam(1, "nope"))).toMatchObject({
      status: 400,
      code: "invalid_group_id",
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(["pending", "needs_attention", "not_connected"])(
    "is 409 when the connection is %s",
    async (status) => {
      database({ ...CONNECTION, status });
      expect(await failure(checkTeam(1, G1))).toMatchObject({ status: 409, code: "not_connected" });
      expect(mockMembers).not.toHaveBeenCalled();
    },
  );

  it("is 409 without a connection row", async () => {
    database(null);
    expect(await failure(checkTeam(1, G1))).toMatchObject({ status: 409, code: "not_connected" });
  });

  it.each([
    [new GraphError("not_found"), 404, "group_not_found"],
    [new GraphError("unavailable"), 502, "microsoft_unavailable"],
    [new GraphError("throttled"), 502, "microsoft_unavailable"],
    [new GraphError("forbidden"), 502, "microsoft_error"],
    [new GraphError("bad_response"), 502, "microsoft_error"],
    [new Error("provider text secret"), 502, "microsoft_error"],
  ])("maps %s to %s %s without leaking text", async (thrown, status, code) => {
    mockMembers.mockRejectedValue(thrown);
    const error = await failure(checkTeam(1, G1));
    expect(error).toMatchObject({ status, code });
    expect(error.message).not.toContain("provider text");
    expect(JSON.stringify(mockLog.mock.calls)).not.toMatch(/secret|provider text/);
    expect(writes()).toHaveLength(0);
  });
});
