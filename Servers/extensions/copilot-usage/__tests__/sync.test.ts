/**
 * The run without a database: what is missing before a sync, the daily limit, held steps, the
 * heartbeat, and what each error does. What a run reads and leaves behind is tested against a
 * real database in tests/integration/copilotUsage.sync.test.ts.
 */
const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...a: unknown[]) => mockQuery(...a),
    transaction: (work: (t: unknown) => unknown) => work({ id: "t" }),
  },
}));
const mockLogged: unknown[][] = [];
jest.mock("../../../utils/logger/fileLogger", () => {
  const record = (...args: unknown[]) => void mockLogged.push(args);
  return {
    __esModule: true,
    default: { error: record, info: record, warn: record, debug: record },
    logStructured: record,
    logStructuredError: record,
  };
});
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (_org: number, work: () => unknown) => work(),
}));
const mockEnabled = jest.fn();
jest.mock("../../../middleware/requireExtensionEnabled.middleware", () => ({
  isExtensionEnabledForOrganization: () => mockEnabled(),
}));
const mockConnection = jest.fn();
const mockNeedsAttention = jest.fn();
jest.mock("../connection.service", () => ({
  loadConnection: () => mockConnection(),
  lockConnection: jest.fn(),
  markNeedsAttention: (...a: unknown[]) => mockNeedsAttention(...a),
  write: jest.fn(),
}));
// The organization's stored hash key; reading it is credentials.service's concern.
jest.mock("../credentials.service", () => ({
  hashKeyFor: async () => "placeholder-hash-key",
}));
const mockSettings = jest.fn();
jest.mock("../settings.service", () => ({ readSettings: () => mockSettings() }));
const mockTeams = jest.fn();
jest.mock("../teams.service", () => ({ listTeams: () => mockTeams() }));
const mockPurposes = jest.fn();
jest.mock("../purposes.service", () => ({ listPurposes: () => mockPurposes() }));
const mockPeople = jest.fn();
const mockEarlier = jest.fn();
const mockNameless = jest.fn();
const mockStoreName = jest.fn();
jest.mock("../people.service", () => ({
  periodOf: jest.requireActual("../people.service").periodOf,
  refreshPeople: jest.fn(),
  earlierStart: jest.requireActual("../people.service").earlierStart,
  listPeopleToRead: () => mockPeople(),
  listPeopleWithEarlier: (...a: unknown[]) => mockEarlier(...a),
  listPeopleWithoutName: () => mockNameless(),
  storePersonName: (...a: unknown[]) => mockStoreName(...a),
}));
const mockSaveStep = jest.fn();
const mockSaveAttempt = jest.fn();
const mockSaveEarlierFailure = jest.fn();
jest.mock("../saveStep", () => ({
  saveStep: (...a: unknown[]) => mockSaveStep(...a),
  saveAttempt: (...a: unknown[]) => mockSaveAttempt(...a),
  saveEarlierFailure: (...a: unknown[]) => mockSaveEarlierFailure(...a),
}));
const mockSentOn = jest.fn();
const mockPeopleStats = jest.fn();
jest.mock("../stats.service", () => ({
  sentOn: (...a: unknown[]) => mockSentOn(...a),
  setPeopleStats: (...a: unknown[]) => mockPeopleStats(...a),
}));
const mockModel = jest.fn();
jest.mock("../recognition", () => ({
  recognizePrompts: jest.requireActual("../recognition").recognizePrompts,
  loadRecognitionModel: () => mockModel(),
}));

import { APICallError } from "ai";
import crypto from "crypto";
import { inspect } from "util";
import { RunSupersededError } from "../../sync-engine/errors";
import type { RunContext } from "../../sync-engine/types";
import { SYNC_DEADLINE_MS, SYNC_HEARTBEAT_MS, SYNC_MAX_NAMES } from "../copilotUsage.constants";
import { copilotUsageSyncProvider } from "../copilotUsage.syncProvider";
import { GraphError, type CopilotPrompt, type GraphErrorCode } from "../graphClient";
import { MicrosoftAuthError } from "../microsoftAuth";
import { copilotUsageReadiness, runCopilotUsageSync } from "../sync";
import { RunControl } from "../syncControl";
import { CopilotSyncError, toSyncError } from "../syncErrors";
import { HeldSteps, type FinishedStep } from "../syncHeld";
import { DailyLimit } from "../syncLimit";

const NOW = new Date("2026-03-10T10:00:00Z");
const PHRASE = "purple-walrus-phrase";
const NOT_SENSITIVE = {
  purpose_id: null,
  clear: true,
  about_real_people: "no",
  reason: "not_about_purpose",
};

const person = (id: number) => ({
  id,
  userId: `user-${id}`,
  groupId: "group",
  teamName: "One",
  coveredSince: new Date("2026-03-01T00:00:00Z"),
  watermark: new Date("2026-03-09T00:00:00Z"),
});
const prompt = (id: string): CopilotPrompt => ({
  id,
  createdAt: "2026-03-10T09:00:00Z",
  appClass: "Word",
  sessionId: null,
  text: `text of ${id}`,
});

let deadline: AbortController;
let heartbeat: jest.Mock;
let assertOwned: jest.Mock;
const context = () =>
  ({
    orgId: 7,
    runId: 1,
    signal: deadline.signal,
    heartbeat,
    assertOwned,
  }) as unknown as RunContext;

const graph = {
  checkAccess: jest.fn(),
  getGroupMembers: jest.fn(),
  getUserPrompts: jest.fn(),
  getPerson: jest.fn(),
};
/** Answers every prompt: none is sensitive. */
const answerAll = async ({ prompt: asked }: any) => {
  const count = (asked.match(/"position"/g) ?? []).length;
  return {
    object: {
      answers: Array.from({ length: count }, (_, i) => ({ position: i + 1, ...NOT_SENSITIVE })),
    },
  };
};
const generate = jest.fn();

const run = () => runCopilotUsageSync(context(), { graph, generate, now: () => new Date(NOW) });
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => Promise.reject(new Error("expected a rejection")),
    (error) => error,
  );

beforeEach(() => {
  jest.resetAllMocks();
  mockLogged.length = 0;
  deadline = new AbortController();
  heartbeat = jest.fn(async () => undefined);
  assertOwned = jest.fn(async () => undefined);
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes("enabled_at")) return [{ enabled_at: new Date("2026-01-01T00:00:00Z") }];
    if (sql.includes("copilot_usage_purposes")) return [{ id: 41 }];
    if (sql.includes("copilot_usage_people")) return [{ id: 1 }];
    return [];
  });
  mockEnabled.mockResolvedValue(true);
  mockConnection.mockResolvedValue({
    status: "active",
    tenant_id: "tenant",
    notice_confirmed_at: NOW,
  });
  mockSettings.mockResolvedValue({ llm_key: { id: 1 }, daily_limit: 1000 });
  mockTeams.mockResolvedValue([{ id: 1, group_id: "group", name: "One", position: 0 }]);
  mockPurposes.mockResolvedValue([
    { id: 41, name: "Use", description: "About", examples: [], enabled: true },
    { id: 42, name: "Off", description: "About", examples: [], enabled: false },
  ]);
  mockModel.mockResolvedValue({});
  mockPeople.mockResolvedValue([person(1)]);
  mockNameless.mockResolvedValue([]);
  mockSentOn.mockResolvedValue(0);
  mockSaveStep.mockImplementation(async (_ctx, { handled }) => ({
    saved: true,
    counts: { read: handled.length, checked: handled.length, notChecked: 0 },
  }));
  graph.getGroupMembers.mockResolvedValue(["user-1"]);
  graph.getUserPrompts.mockResolvedValue([]);
  graph.getPerson.mockResolvedValue({ name: "Sample Person", email: null });
  generate.mockImplementation(answerAll);
});
afterEach(() => jest.useRealTimers());

it("gives the sync engine the schedule, the deadline and the readiness", () => {
  expect(copilotUsageSyncProvider).toMatchObject({
    scheduledKind: "scheduled",
    runDeadlineMs: SYNC_DEADLINE_MS,
    readiness: copilotUsageReadiness,
    canSchedule: copilotUsageReadiness,
  });
});

describe("readiness", () => {
  const missing: Array<[string, string, () => unknown]> = [
    [
      "Microsoft 365 is not connected",
      "not_connected",
      () =>
        mockConnection.mockResolvedValue({
          status: "needs_attention",
          tenant_id: "tenant",
          notice_confirmed_at: null,
        }),
    ],
    [
      "Confirm the employee notice first",
      "notice_missing",
      () =>
        mockConnection.mockResolvedValue({
          status: "active",
          tenant_id: "tenant",
          notice_confirmed_at: null,
        }),
    ],
    ["Add a team first", "team_missing", () => mockTeams.mockResolvedValue([])],
    [
      "Choose an LLM key first",
      "key_missing",
      () => mockSettings.mockResolvedValue({ llm_key: null, daily_limit: 1000 }),
    ],
    [
      "Turn on at least one sensitive use first",
      "purpose_missing",
      () => mockPurposes.mockResolvedValue([{ id: 42, enabled: false }]),
    ],
  ];

  it.each(missing)("%s (%s)", async (reason, code, change) => {
    change();
    expect(await copilotUsageReadiness(7)).toEqual({ ready: false, status: 400, reason, code });
    expect(await failure(run())).toMatchObject({ code: "not_ready" });
    expect(graph.checkAccess).not.toHaveBeenCalled();
  });

  it("names the first thing that is missing", async () => {
    for (const [, , change] of [...missing].reverse()) change();
    expect(await copilotUsageReadiness(7)).toMatchObject({ reason: missing[0][0] });
  });

  it("is ready with everything in place, and without any connection row it is not", async () => {
    expect(await copilotUsageReadiness(7)).toEqual({ ready: true });
    mockConnection.mockResolvedValue(undefined);
    expect(await copilotUsageReadiness(7)).toMatchObject({ reason: missing[0][0] });
  });
});

describe("toSyncError", () => {
  it.each<[unknown, string]>([
    [new GraphError("throttled"), "microsoft_unavailable"],
    [new GraphError("unavailable"), "microsoft_unavailable"],
    [new GraphError("bad_response"), "microsoft_error"],
    [new MicrosoftAuthError("not_configured"), "microsoft_error"],
    [new CopilotSyncError("model_unavailable"), "model_unavailable"],
    [new Error(PHRASE), "unexpected"],
    [PHRASE, "unexpected"],
    [undefined, "unexpected"],
  ])("turns %s into %s and keeps nothing of it", (error, code) => {
    const result = toSyncError(error);
    expect(result.code).toBe(code);
    expect(inspect(result, { showHidden: true, depth: Infinity })).not.toContain(PHRASE);
  });
});

describe("DailyLimit", () => {
  const DAY_1 = new Date("2026-03-10T23:59:59Z");
  const DAY_2 = new Date("2026-03-11T00:00:00Z");

  it("gives no more than is left, also to several at once", async () => {
    mockSentOn.mockResolvedValue(40);
    const limit = new DailyLimit(7, 100);
    expect(await Promise.all([50, 50, 50].map((n) => limit.take(n, DAY_1)))).toEqual([50, 10, 0]);
    expect(await limit.isUsedUp(DAY_1)).toBe(true);
    expect(mockSentOn.mock.calls).toEqual([[7, "2026-03-10"]]);
  });

  it("starts again after midnight UTC, and never goes back to the day before", async () => {
    const limit = new DailyLimit(7, 100);
    await limit.take(100, DAY_1);
    expect(await limit.take(60, DAY_2)).toBe(60);
    expect(await limit.isUsedUp(DAY_1)).toBe(false);
    expect(await limit.take(60, DAY_2)).toBe(40);
    expect(mockSentOn).toHaveBeenCalledTimes(2);
  });

  it("is used up when the limit was lowered below what was sent", async () => {
    mockSentOn.mockResolvedValue(150);
    expect(await new DailyLimit(7, 100).take(1, DAY_1)).toBe(0);
  });

  it("takes back what was not sent, but not on another day", async () => {
    const limit = new DailyLimit(7, 100);
    await limit.take(100, DAY_1);
    await limit.giveBack(30, DAY_1);
    expect(await limit.take(100, DAY_1)).toBe(30);
    await limit.take(100, DAY_2);
    await limit.giveBack(30, DAY_1);
    expect(await limit.isUsedUp(DAY_2)).toBe(true);
  });

  it("keeps half of the limit for new prompts", async () => {
    mockSentOn.mockResolvedValue(20);
    const limit = new DailyLimit(7, 101);
    expect(await limit.takeForEarlier(100, DAY_1)).toBe(30);
    expect(await limit.hasRoomForEarlier(DAY_1)).toBe(false);
    expect(await limit.takeForEarlier(100, DAY_1)).toBe(0);
    await limit.giveBack(5, DAY_1);
    expect(await limit.takeForEarlier(100, DAY_1)).toBe(5);
    expect(await limit.take(100, DAY_1)).toBe(51);
  });

  it("asks again after it could not read what was sent", async () => {
    mockSentOn.mockRejectedValueOnce(new Error("down"));
    const limit = new DailyLimit(7, 100);
    await expect(limit.take(10, DAY_1)).rejects.toThrow("down");
    expect(await limit.take(10, DAY_1)).toBe(10);
  });
});

describe("HeldSteps", () => {
  const step = (id: number) => ({ person: person(id) }) as FinishedStep;

  it("releases what is held with the next call that works, not with an earlier one", () => {
    const held = new HeldSteps();
    held.onCall(true);
    held.hold(step(1));
    expect(held.nextReleased()).toBeUndefined();
    held.onCall(false);
    expect(held.nextReleased()).toBeUndefined();
    held.onCall(true);
    expect(held.nextReleased()).toEqual(step(1));
    expect(held.nextReleased()).toBeUndefined();
  });

  it("takes the model for down at five held steps, counted anew after a release", () => {
    const held = new HeldSteps();
    for (let i = 1; i <= 4; i++) held.hold(step(i));
    held.onCall(true);
    for (let i = 1; i <= 4; i++) held.hold(step(i));
    expect(() => held.hold(step(5))).toThrow(new CopilotSyncError("model_unavailable"));
  });

  it("lets go of all at the end, but fails when no call ever worked", () => {
    const held = new HeldSteps();
    held.releaseAll();
    held.onCall(false);
    held.hold(step(1));
    expect(() => held.releaseAll()).toThrow(new CopilotSyncError("model_unavailable"));
    held.onCall(true);
    held.hold(step(2));
    held.releaseAll();
    expect([held.nextReleased(), held.nextReleased()]).toEqual([step(1), step(2)]);
  });
});

describe("RunControl", () => {
  beforeEach(() => jest.useFakeTimers());

  it("ignores a heartbeat that fails, and stops at a lost claim", async () => {
    const control = new RunControl(context());
    heartbeat.mockRejectedValueOnce(Object.assign(new Error("lock timeout"), { code: "55P03" }));
    await jest.advanceTimersByTimeAsync(SYNC_HEARTBEAT_MS);
    expect(control.stopped).toBe(false);
    await jest.advanceTimersByTimeAsync(SYNC_HEARTBEAT_MS);
    expect(heartbeat).toHaveBeenCalledTimes(2);

    heartbeat.mockRejectedValueOnce(new RunSupersededError(1));
    await jest.advanceTimersByTimeAsync(SYNC_HEARTBEAT_MS);
    expect(control.signal.aborted).toBe(true);
    expect(() => control.throwIfFailed()).toThrow(RunSupersededError);
    await control.end();
  });

  it("keeps the first reason, and lets steps finish only at the daily limit", async () => {
    const control = new RunControl(context());
    control.stop("daily_limit");
    expect([control.stopped, control.signal.aborted]).toEqual([true, false]);
    deadline.abort();
    expect([control.earlyStop, control.signal.aborted]).toEqual(["daily_limit", true]);
    await control.end();
  });

  it("keeps the first error, unless the claim is lost", async () => {
    const control = new RunControl(context());
    control.fail(new CopilotSyncError("unexpected"));
    control.fail(new CopilotSyncError("microsoft_error"));
    expect(() => control.throwIfFailed()).toThrow(new CopilotSyncError("unexpected"));
    control.fail(new RunSupersededError(1));
    expect(() => control.throwIfFailed()).toThrow(RunSupersededError);
    await control.end();
  });

  it("waits for the heartbeat under way and sends none after the end", async () => {
    let finish!: () => void;
    heartbeat.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const control = new RunControl(context());
    await jest.advanceTimersByTimeAsync(SYNC_HEARTBEAT_MS);
    let ended = false;
    const end = control.end().then(() => (ended = true));
    await jest.advanceTimersByTimeAsync(0);
    expect(ended).toBe(false);
    finish();
    await end;
    await jest.advanceTimersByTimeAsync(5 * SYNC_HEARTBEAT_MS);
    expect(heartbeat).toHaveBeenCalledTimes(1);
  });
});

describe("a run", () => {
  it("goes on with its heartbeat during slow model calls", async () => {
    jest.useFakeTimers();
    // Six conversations, each answered just before the limit of one call.
    graph.getUserPrompts.mockResolvedValue(["a", "b", "c", "d", "e", "f"].map(prompt));
    generate.mockImplementation(
      (params) => new Promise((resolve) => setTimeout(() => resolve(answerAll(params)), 50_000)),
    );
    const running = run();
    await jest.advanceTimersByTimeAsync(299_000);
    expect(mockSaveStep).not.toHaveBeenCalled();
    expect(heartbeat).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1000);
    expect(await running).toMatchObject({ code: null, counts: { prompts_read: 6 } });
  });

  it("gives the model only what is on, and no id of Microsoft's", async () => {
    graph.getUserPrompts.mockResolvedValue([prompt("ms-a")]);
    await run();
    const { prompt: asked } = generate.mock.calls[0][0];
    expect(asked).toContain('"id":41');
    expect(asked).not.toMatch(/"id":42|"ms-a"|user-1/);
    expect(inspect(mockSaveStep.mock.calls[0][1], { depth: Infinity })).not.toContain(
      "text of ms-a",
    );
  });

  describe("errors", () => {
    const code = async () => (await failure(run())).code;
    const people = (count: number) =>
      mockPeople.mockResolvedValue(Array.from({ length: count }, (_, i) => person(i + 1)));

    it("a model that cannot be built is unavailable, and one that is gone not ready", async () => {
      mockModel.mockRejectedValue(new Error(PHRASE));
      expect(await code()).toBe("model_unavailable");
      mockModel.mockResolvedValue(null);
      expect(await code()).toBe("not_ready");
    });

    it.each<[GraphErrorCode, string, number]>([
      ["forbidden", "consent_withdrawn", 1],
      ["unauthorized", "microsoft_error", 0],
      ["throttled", "microsoft_unavailable", 0],
      ["unavailable", "microsoft_unavailable", 0],
    ])("%s at the access check is %s", async (given, expected, marked) => {
      graph.checkAccess.mockRejectedValue(new GraphError(given));
      expect(await code()).toBe(expected);
      expect(mockNeedsAttention).toHaveBeenCalledTimes(marked);
      expect(mockPeopleStats).not.toHaveBeenCalled();
    });

    it("does not mark the connection once the claim is lost", async () => {
      graph.checkAccess.mockRejectedValue(new GraphError("forbidden"));
      assertOwned.mockRejectedValue(new RunSupersededError(1));
      expect(await failure(run())).toBeInstanceOf(RunSupersededError);
      expect(mockNeedsAttention).not.toHaveBeenCalled();
    });

    it("unauthorized for one person fails the run at once", async () => {
      people(20);
      graph.getUserPrompts.mockRejectedValue(new GraphError("unauthorized"));
      expect(await code()).toBe("microsoft_error");
      expect(mockSaveAttempt).not.toHaveBeenCalled();
      expect(graph.getUserPrompts.mock.calls.length).toBeLessThanOrEqual(3);
    });

    it("somebody who worked starts the row of failures anew", async () => {
      people(12);
      graph.getUserPrompts.mockImplementation(async (userId: string) => {
        if (Number(userId.slice(5)) % 2 === 0) return [];
        throw new GraphError("unavailable");
      });
      expect(await run()).toMatchObject({ code: null });
      expect(mockSaveAttempt).toHaveBeenCalledTimes(6);
      mockSaveAttempt.mockClear();
      graph.getUserPrompts.mockRejectedValue(new GraphError("unavailable"));
      expect(await code()).toBe("microsoft_unavailable");
    });

    it("an unexpected error is one person's, and the run's only after five in a row", async () => {
      people(4);
      const save = mockSaveStep.getMockImplementation();
      mockSaveStep.mockImplementation(async (ctx, step) => {
        if (step.person.id !== 2) throw new Error(PHRASE);
        return save?.(ctx, step);
      });
      expect(await run()).toMatchObject({ code: null });
      expect(mockSaveAttempt.mock.calls.map(([, { result }]) => result)).toEqual(
        Array(3).fill("failed"),
      );
      people(9);
      mockSaveStep.mockRejectedValue(new Error(PHRASE));
      const error = await failure(run());
      expect(error).toBeInstanceOf(CopilotSyncError);
      expect(error.code).toBe("unexpected");
      const seen = inspect([error, mockLogged], { showHidden: true, depth: Infinity });
      expect(seen).not.toContain(PHRASE);
    });

    it("fails when nobody could be saved, also somebody whose step was held", async () => {
      people(4);
      mockSaveStep.mockRejectedValue(new Error(PHRASE));
      expect(await code()).toBe("unexpected");
      expect(mockSaveAttempt).toHaveBeenCalledTimes(4);
      expect(mockPeopleStats).not.toHaveBeenCalled();

      people(2);
      graph.getUserPrompts.mockImplementation(async (id: string) => [prompt(`prompt-${id}`)]);
      generate.mockImplementation(async (params) => {
        if (params.prompt.includes("text of prompt-user-1")) throw new Error(PHRASE);
        return answerAll(params);
      });
      expect(await code()).toBe("unexpected");
    });

    it.each<[string, () => unknown]>([
      ["setup", () => mockSettings.mockRejectedValue(new Error(PHRASE))],
      ["access", () => graph.checkAccess.mockRejectedValue(new Error(PHRASE))],
      ["groups", () => graph.getGroupMembers.mockRejectedValue(new Error(PHRASE))],
      ["reading", () => graph.getUserPrompts.mockRejectedValue(new Error(PHRASE))],
      [
        "recognition",
        () => graph.getUserPrompts.mockResolvedValue([prompt("same"), prompt("same")]),
      ],
      ["saving", () => mockSaveStep.mockRejectedValue(new Error(PHRASE))],
      ["statistics", () => mockPeopleStats.mockRejectedValue(new Error(PHRASE))],
    ])("logs that an unexpected error came during %s, and nothing of it", async (phase, fail) => {
      fail();
      const error = await failure(run());
      expect(error.code).toBe("unexpected");
      const seen = inspect([error, mockLogged], { showHidden: true, depth: Infinity });
      expect(seen).toContain(`Copilot usage sync failed: unexpected (${phase})`);
      expect(seen).not.toContain(PHRASE);
    });

    it("an unexpected error outside of one person's reading is unexpected", async () => {
      mockPeopleStats.mockRejectedValue(new Error(PHRASE));
      const error = await failure(run());
      expect(error).toEqual(new CopilotSyncError("unexpected"));
      expect(inspect([error, mockLogged], { showHidden: true })).not.toContain(PHRASE);
    });

    it("a lost claim is never taken for a person's failure", async () => {
      people(6);
      mockSaveStep.mockRejectedValue(new RunSupersededError(1));
      expect(await failure(run())).toBeInstanceOf(RunSupersededError);
      expect(mockSaveAttempt).not.toHaveBeenCalled();
      expect(mockPeopleStats).not.toHaveBeenCalled();
    });

    it("saves the victim of a deadlock once more, without asking the model again", async () => {
      const deadlock = Object.assign(new Error(PHRASE), { parent: { code: "40P01" } });
      graph.getUserPrompts.mockResolvedValue([prompt("a")]);
      mockSaveStep.mockRejectedValueOnce(deadlock);
      expect(await run()).toMatchObject({ counts: { prompts_read: 1 } });
      expect(mockSaveStep.mock.calls[1]).toEqual(mockSaveStep.mock.calls[0]);
      expect(generate).toHaveBeenCalledTimes(1);

      mockSaveStep.mockReset().mockRejectedValue(deadlock);
      expect(await code()).toBe("unexpected");
      expect(mockSaveStep).toHaveBeenCalledTimes(2);
      expect(mockSaveAttempt).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ result: "failed" }),
      );
    });

    it("five steps without an answer fail the run, and the steps are not saved", async () => {
      people(9);
      graph.getUserPrompts.mockImplementation(async (id: string) => [prompt(`prompt-${id}`)]);
      generate.mockRejectedValue(new Error(PHRASE));
      expect(await code()).toBe("model_unavailable");
      expect(mockSaveStep).not.toHaveBeenCalled();
      // Others come first next time.
      const tried = mockSaveAttempt.mock.calls.map(
        ([
          ,
          {
            person: { id },
          },
        ]) => id,
      );
      expect(tried.length).toBeGreaterThanOrEqual(5);
      expect(new Set(tried).size).toBe(tried.length);
    });

    it("a step that a lost claim cut off is not noted", async () => {
      people(2);
      graph.getUserPrompts.mockImplementation(async (id: string) => [prompt(`prompt-${id}`)]);
      generate.mockImplementation((params) =>
        params.prompt.includes("text of prompt-user-1")
          ? new Promise(() => undefined)
          : answerAll(params),
      );
      mockSaveStep.mockRejectedValue(new RunSupersededError(1));
      expect(await failure(run())).toBeInstanceOf(RunSupersededError);
      expect(mockSaveAttempt).not.toHaveBeenCalled();
    });
  });

  it("completes when the deadline comes while groups are read, without names", async () => {
    graph.getGroupMembers.mockImplementation(async (_group, signal: AbortSignal) => {
      deadline.abort();
      throw signal.reason;
    });
    mockNameless.mockResolvedValue([{ id: 1, userId: "user-1" }]);
    expect(await run()).toMatchObject({ code: "time_limit", counts: { prompts_read: 0 } });
    expect(graph.getUserPrompts).not.toHaveBeenCalled();
    expect(graph.getPerson).not.toHaveBeenCalled();
    expect(mockPeopleStats).toHaveBeenCalledWith(7, "2026-03-10", [41], expect.anything());
  });

  describe("names", () => {
    const nameless = (count: number) =>
      mockNameless.mockResolvedValue(
        Array.from({ length: count }, (_, i) => ({ id: i + 1, userId: `user-${i + 1}` })),
      );

    it("are asked for at most 200 at a time, and one that fails is passed over", async () => {
      nameless(SYNC_MAX_NAMES + 5);
      graph.getPerson.mockRejectedValueOnce(new GraphError("not_found"));
      await run();
      expect(graph.getPerson).toHaveBeenCalledTimes(SYNC_MAX_NAMES);
      expect(mockStoreName).toHaveBeenCalledTimes(SYNC_MAX_NAMES - 1);
    });

    it("wait for the next run when Microsoft is down or they cannot be stored", async () => {
      nameless(3);
      graph.getPerson.mockRejectedValue(new GraphError("unavailable"));
      expect(await run()).toMatchObject({ code: null });
      expect(graph.getPerson).toHaveBeenCalledTimes(1);
      graph.getPerson.mockResolvedValue({ name: PHRASE, email: null });
      mockStoreName.mockRejectedValue(new Error(PHRASE));
      expect(await run()).toMatchObject({ code: null });
      expect(inspect(mockLogged)).not.toContain(PHRASE);
      expect(mockPeopleStats).toHaveBeenCalledTimes(2);
    });

    it("stop when Microsoft does not accept the credentials", async () => {
      nameless(3);
      graph.getPerson.mockRejectedValue(new GraphError("unauthorized"));
      expect(await run()).toMatchObject({ code: null });
      expect(graph.getPerson).toHaveBeenCalledTimes(1);
    });

    it("start with somebody else in each run, so that 200 without a name block nobody", async () => {
      nameless(SYNC_MAX_NAMES + 5);
      const start = jest.spyOn(crypto, "randomInt") as unknown as jest.SpyInstance;
      const asked = async (from: number) => {
        graph.getPerson.mockClear();
        start.mockReturnValue(from);
        await run();
        return graph.getPerson.mock.calls.map(([userId]) => Number(userId.slice(5)));
      };
      const first = await asked(0);
      const second = await asked(SYNC_MAX_NAMES);
      start.mockRestore();
      expect(first).not.toContain(SYNC_MAX_NAMES + 5);
      expect(second.slice(0, 6)).toEqual([201, 202, 203, 204, 205, 1]);
      expect(second).toHaveLength(SYNC_MAX_NAMES);
    });

    it("stop at a lost claim", async () => {
      nameless(3);
      mockStoreName.mockRejectedValue(new RunSupersededError(1));
      expect(await failure(run())).toBeInstanceOf(RunSupersededError);
      expect(mockPeopleStats).not.toHaveBeenCalled();
    });
  });
});

describe("earlier prompts", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const COVERED = new Date("2026-03-10T08:00:00Z");
  const daysBefore = (days: number, ms = 0) => new Date(COVERED.getTime() - days * DAY + ms);

  /** What the database would hold of each person's earlier time. */
  let progress: Map<
    number,
    { before: Date; from: Date | null; handled: string[]; failedRuns?: number }
  >;
  let store: Map<string, CopilotPrompt[]>;
  let settings: { llm_key: object; daily_limit: number; earlier_days: number };
  let hashes: Set<string>;
  let clock: Date;
  let asked: string[];

  const covered = (id: number) => ({ ...person(id), coveredSince: COVERED, watermark: COVERED });
  const typed = (id: string, at: Date, sessionId: string | null = null): CopilotPrompt => ({
    ...prompt(id),
    createdAt: at.toISOString(),
    sessionId,
    text: `<${id}>`,
  });
  const start = () =>
    runCopilotUsageSync(context(), { graph, generate, now: () => new Date(clock) });
  const steps = () => mockSaveStep.mock.calls.map(([, step]) => step).filter((s) => s.earlier);

  beforeEach(() => {
    clock = new Date(NOW);
    asked = [];
    hashes = new Set();
    settings = { llm_key: { id: 1 }, daily_limit: 1000, earlier_days: 30 };
    progress = new Map([[1, { before: COVERED, from: null, handled: [] }]]);
    store = new Map();
    mockSettings.mockImplementation(async () => settings);
    mockPeople.mockImplementation(async () => [...progress.keys()].map(covered));
    mockEarlier.mockImplementation(async (_org, days: number) =>
      [...progress]
        .filter(([, { before }]) => before.getTime() > daysBefore(days).getTime())
        .map(([id, earlier]) => ({ ...covered(id), earlier: { failedRuns: 0, ...earlier } })),
    );
    graph.getUserPrompts.mockImplementation(async (userId: string, { from, to }) =>
      (store.get(userId) ?? []).filter(
        ({ createdAt }) => Date.parse(createdAt) > +from && Date.parse(createdAt) < +to,
      ),
    );
    mockSaveStep.mockImplementation(async (_ctx, step) => {
      if (step.earlier) {
        Object.assign(progress.get(step.person.id)!, step.earlier, { failedRuns: 0 });
      }
      const read = step.handled.length;
      return { saved: true, counts: { read, checked: read, notChecked: 0 } };
    });
    mockSaveEarlierFailure.mockImplementation(async (_ctx, { person: { id } }) => {
      const stored = progress.get(id)!;
      stored.failedRuns = (stored.failedRuns ?? 0) + 1;
    });
    generate.mockImplementation(async (params) => {
      const [, block] = /"prompts":(\[.*\])/.exec(params.prompt)!;
      asked.push(...[...block.matchAll(/<([\w-]+)>/g)].map(([, id]) => id));
      return answerAll(params);
    });
  });

  it("are not read without the setting", async () => {
    settings.earlier_days = 0;
    store.set("user-1", [typed("old", daysBefore(1))]);
    await start();
    expect(mockEarlier).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
    expect(steps()).toEqual([]);
  });

  it("come after the new ones of everybody, and are sent however old they are", async () => {
    progress.set(2, { before: COVERED, from: null, handled: [] });
    store.set("user-1", [
      typed("old-1", daysBefore(29)),
      typed("too-old", daysBefore(31)),
      typed("new-1", daysBefore(0, 1000)),
    ]);
    store.set("user-2", [typed("old-2", daysBefore(2)), typed("new-2", daysBefore(0, 1000))]);
    expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 4 } });
    expect(asked.slice(0, 2).sort()).toEqual(["new-1", "new-2"]);
    expect(asked.slice(2).sort()).toEqual(["old-1", "old-2"]);
    expect(steps().flatMap((step) => step.handled.map((one: any) => one.sent))).toEqual([
      true,
      true,
    ]);
    for (const { before } of progress.values()) expect(before).toEqual(daysBefore(30));

    await start();
    expect(asked.filter((id) => id.startsWith("old"))).toHaveLength(2);
    expect(steps()).toHaveLength(2);
  });

  it("are read from the newest to the oldest, until half of the limit is used", async () => {
    settings.daily_limit = 100;
    const all = Array.from({ length: 120 }, (_, i) =>
      typed(`p${i}`, daysBefore(20, i * 60_000), "one"),
    );
    store.set("user-1", all);
    let sent = 0;
    mockSentOn.mockImplementation(async () => sent);
    const runOn = async (day: number) => {
      clock = new Date(NOW.getTime() + day * DAY);
      asked = [];
      sent = 0;
      expect(await start()).toMatchObject({ code: null });
      sent = asked.length;
      return asked;
    };
    const ids = (from: number, to: number) => all.slice(from, to).map(({ id }) => id);
    expect(await runOn(0)).toEqual(ids(70, 120));
    expect(progress.get(1)?.before.getTime()).toBe(Date.parse(all[69].createdAt) + 1);
    // The same day again: nothing is asked, and Microsoft is asked only for new ones.
    graph.getUserPrompts.mockClear();
    asked = [];
    await start();
    expect(asked).toEqual([]);
    expect(graph.getUserPrompts).toHaveBeenCalledTimes(1);
    // Longer than hashes are kept: none is left, and none is needed.
    expect(await runOn(20)).toEqual(ids(20, 70));
    expect(await runOn(40)).toEqual(ids(0, 20));
    expect(progress.get(1)).toMatchObject({ before: daysBefore(30), handled: [] });
  });

  it("gives the older ones of a conversation as context", async () => {
    settings.daily_limit = 4;
    store.set(
      "user-1",
      [1, 2, 3, 4].map((n) => typed(`c${n}`, daysBefore(1, n * 1000), "one")),
    );
    await start();
    expect(asked).toEqual(["c3", "c4"]);
    expect(generate.mock.calls[0][0].prompt).toMatch(/"context":\[[^\]]*c1[^\]]*c2/);
  });

  it("remembers those that were done out of order when the time is up", async () => {
    // Two conversations. The time is up after the first, which holds the oldest and the newest.
    store.set("user-1", [
      typed("a1", daysBefore(3), "a"),
      typed("b1", daysBefore(2), "b"),
      typed("a2", daysBefore(1), "a"),
    ]);
    generate.mockImplementationOnce(async (params) => {
      asked.push("a1", "a2");
      clock = new Date(NOW.getTime() + SYNC_DEADLINE_MS - 2 * 60_000);
      return answerAll(params);
    });
    expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 2 } });
    const stored = progress.get(1)!;
    expect(stored.before).toEqual(daysBefore(2, 1));
    expect(stored.handled).toHaveLength(1);
    expect(stored.handled[0]).toMatch(/^[0-9a-f]{64}$/);

    clock = new Date(NOW.getTime() + 20 * DAY);
    await start();
    expect(asked).toEqual(["a1", "a2", "b1"]);
    expect(progress.get(1)).toMatchObject({ before: daysBefore(30), handled: [] });
  });

  it("reads only the missing part when 7 days become 30, and nothing more when they go down", async () => {
    store.set("user-1", [typed("far", daysBefore(20)), typed("near", daysBefore(3))]);
    settings.earlier_days = 7;
    await start();
    expect(asked).toEqual(["near"]);
    expect(progress.get(1)?.before).toEqual(daysBefore(7));

    settings.earlier_days = 30;
    graph.getUserPrompts.mockClear();
    await start();
    expect(asked).toEqual(["near", "far"]);
    expect(graph.getUserPrompts.mock.calls[1][1]).toEqual({
      from: daysBefore(30, -1),
      to: daysBefore(7),
    });

    settings.earlier_days = 7;
    await start();
    expect(asked).toHaveLength(2);
    expect(progress.get(1)?.before).toEqual(daysBefore(30));
  });

  it("stop with the step under way when the setting is turned off", async () => {
    store.set(
      "user-1",
      Array.from({ length: 150 }, (_, i) => typed(`p${i}`, daysBefore(2, i * 1000), "one")),
    );
    const save = mockSaveStep.getMockImplementation()!;
    mockSaveStep.mockImplementation(async (ctx, step) => {
      if (step.earlier) settings = { ...settings, earlier_days: 0 };
      return save(ctx, step);
    });
    expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 100 } });
    expect(asked).toHaveLength(100);
  });

  it("skips what was handled before and never reads before the person's own limit", async () => {
    progress.get(1)!.from = daysBefore(5);
    store.set("user-1", [typed("off", daysBefore(6)), typed("known", daysBefore(1))]);
    const { interactionHash } = jest.requireActual("../hash");
    hashes.add(interactionHash("placeholder-hash-key", "tenant", "user-1", "known"));
    const query = mockQuery.getMockImplementation()!;
    mockQuery.mockImplementation(async (sql: string, options: unknown) =>
      sql.includes("copilot_usage_processed")
        ? [...hashes].map((interaction_hash) => ({ interaction_hash }))
        : query(sql, options),
    );
    await start();
    expect(asked).toEqual([]);
    expect(progress.get(1)?.before).toEqual(daysBefore(5));
  });

  it("a person who cannot be read does not fail the run, and keeps their place", async () => {
    progress.set(2, { before: COVERED, from: null, handled: [] });
    store.set("user-2", [typed("old", daysBefore(1))]);
    const read = graph.getUserPrompts.getMockImplementation()!;
    graph.getUserPrompts.mockImplementation(async (userId: string, period: any) => {
      if (userId === "user-1" && +period.to <= +COVERED) throw new GraphError("unavailable");
      return read(userId, period);
    });
    expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 1 } });
    expect(progress.get(1)?.before).toEqual(COVERED);
    expect(mockSaveAttempt).not.toHaveBeenCalled();
  });

  describe("with a model that is down", () => {
    const TEST_QUESTION = "recipe for tomato soup";
    /** The model answers while this says so for the call's text. */
    const answersWhile = (
      works: (text: string) => boolean,
      fail: () => unknown = () => {
        throw new Error(PHRASE);
      },
    ) =>
      generate.mockImplementation(async (params) =>
        works(params.prompt) ? answerAll(params) : fail(),
      );
    const httpError = (statusCode: number) => () => {
      throw new APICallError({
        message: PHRASE,
        url: "https://provider.test",
        requestBodyValues: { prompt: PHRASE },
        statusCode,
        responseBody: PHRASE,
      });
    };
    const refuse = httpError(400);
    const busy = httpError(429);
    const handledIds = () => steps().flatMap((step) => step.handled.map(({ id }: any) => id));
    const questions = () =>
      generate.mock.calls.filter(([{ prompt: text }]) => text.includes(TEST_QUESTION)).length;

    it("all along, the run ends as usual and nothing is taken for done", async () => {
      store.set("user-1", [typed("old", daysBefore(1))]);
      answersWhile(() => false);
      expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 0 } });
      expect(steps()).toEqual([]);
      expect(progress.get(1)?.before).toEqual(COVERED);
      expect(questions()).toBe(2);
      expect(mockNameless).toHaveBeenCalled();
      expect(mockPeopleStats).toHaveBeenCalledTimes(1);
      expect(inspect(mockLogged, { showHidden: true, depth: 5 })).not.toContain(PHRASE);
    });

    it("after the new prompts worked, nothing is taken for done", async () => {
      store.set("user-1", [typed("old", daysBefore(1)), typed("new", daysBefore(0, 1000))]);
      answersWhile((text) => text.includes("<new>"));
      expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 1 } });
      expect(steps()).toEqual([]);

      answersWhile(() => true);
      expect(await start()).toMatchObject({ counts: { prompts_read: 2 } });
      expect(progress.get(1)?.before).toEqual(daysBefore(30));
    });

    it("from the middle of a step on, only what came before is done", async () => {
      store.set(
        "user-1",
        [1, 2, 3].map((n) => typed(`p${n}`, daysBefore(n), `session-${n}`)),
      );
      // Conversations are asked about from the oldest, so p3 comes first.
      answersWhile((text) => text.includes("<p3>"));
      expect(await start()).toMatchObject({ counts: { prompts_read: 1, prompts_checked: 1 } });
      expect(progress.get(1)).toMatchObject({ before: daysBefore(1, 1) });
      expect(progress.get(1)?.handled).toHaveLength(1);

      answersWhile(() => true);
      generate.mockClear();
      await start();
      const again = generate.mock.calls.map(([{ prompt: text }]) => text).join();
      expect(again).toContain("<p1>");
      expect(steps().flatMap((step) => step.handled.map(({ id }: any) => id))).toEqual([
        "p3",
        "p2",
        "p1",
      ]);
      expect(progress.get(1)).toMatchObject({ before: daysBefore(30), handled: [] });
    });

    it("for five steps, it goes on to nobody else", async () => {
      for (let id = 1; id <= 20; id++) {
        progress.set(id, { before: COVERED, from: null, handled: [] });
        store.set(`user-${id}`, [typed(`p${id}`, daysBefore(1))]);
      }
      answersWhile(() => false);
      expect(await start()).toMatchObject({ code: null });
      // Two calls each, for at most two steps under way beside the fifth, and the question.
      expect(generate.mock.calls.length).toBeLessThanOrEqual(16);
      expect(steps()).toEqual([]);
    });

    it.each<[string, () => unknown]>([
      ["HTTP 400", refuse],
      ["HTTP 413", httpError(413)],
      ["HTTP 422", httpError(422)],
      ["an answer of no use", () => ({ object: { answers: PHRASE } })],
    ])("only for one prompt, with %s, that one counts as not checked", async (_name, fail) => {
      store.set("user-1", [typed("refused", daysBefore(1))]);
      answersWhile((text) => !text.includes("<refused>"), fail);
      expect(await start()).toMatchObject({ code: null });
      expect(questions()).toBe(1);
      expect(steps()).toMatchObject([{ handled: [{ id: "refused", result: { checked: false } }] }]);
      expect(progress.get(1)?.before).toEqual(daysBefore(30));
      generate.mockClear();
      await start();
      expect(generate).not.toHaveBeenCalled();
    });

    describe("for a moment", () => {
      const timeout = () => {
        throw Object.assign(new Error(PHRASE), { name: "TimeoutError" });
      };

      it.each<[string, () => unknown]>([
        ["a rate limit", busy],
        ["a server error", httpError(503)],
        ["HTTP 408", httpError(408)],
        ["HTTP 401", httpError(401)],
        ["HTTP 403", httpError(403)],
        ["HTTP 404", httpError(404)],
        ["a timeout", timeout],
        [
          "no connection",
          () => {
            throw new TypeError(PHRASE);
          },
        ],
      ])("%s is no refusal, although the question is answered", async (_name, fail) => {
        const giveBack = jest.spyOn(DailyLimit.prototype, "giveBack");
        store.set("user-1", [typed("large", daysBefore(1))]);
        answersWhile((text) => !text.includes("<large>"), fail);
        expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 0 } });
        expect(questions()).toBe(1);
        expect(steps()).toEqual([]);
        expect(progress.get(1)).toMatchObject({ before: COVERED, failedRuns: 1 });
        expect(giveBack.mock.calls.filter(([count]) => count > 0)).toEqual([[1, NOW]]);
        expect(inspect(mockLogged, { showHidden: true, depth: 5 })).not.toContain(PHRASE);
        giveBack.mockRestore();

        answersWhile(() => true);
        expect(await start()).toMatchObject({ counts: { prompts_read: 1 } });
        expect(progress.get(1)).toMatchObject({ before: daysBefore(30), failedRuns: 0 });
      });

      it("in the middle of a step, what got an answer is done and the rest waits", async () => {
        store.set(
          "user-1",
          [1, 2, 3, 4].map((n) => typed(`p${n}`, daysBefore(n), `session-${n}`)),
        );
        answersWhile((text) => !/<p[23]>/.test(text), busy);
        expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 2 } });
        expect(handledIds().sort()).toEqual(["p1", "p4"]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(2, 1), failedRuns: 0 });
        expect(progress.get(1)?.handled).toHaveLength(1);
        expect(mockSaveEarlierFailure).not.toHaveBeenCalled();

        answersWhile(() => true);
        mockSaveStep.mockClear();
        await start();
        expect(handledIds().sort()).toEqual(["p2", "p3"]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(30), handled: [] });
      });

      it("only the last call of a prompt counts", async () => {
        store.set("user-1", [
          typed("first", daysBefore(2), "a"),
          typed("second", daysBefore(1), "b"),
        ]);
        const fails = [busy, refuse, refuse, busy];
        answersWhile(
          (text) => text.includes(TEST_QUESTION),
          () => fails.shift()!(),
        );
        await start();
        // Refused in the end, so done once the question was answered. The other one waits.
        expect(handledIds()).toEqual(["first"]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(1, 1), failedRuns: 0 });
        expect(mockSaveEarlierFailure).not.toHaveBeenCalled();
      });

      it("ends the person's part, and after five in a row everybody's", async () => {
        for (let id = 1; id <= 20; id++) {
          progress.set(id, { before: COVERED, from: null, handled: [] });
          store.set(`user-${id}`, [typed(`p${id}`, daysBefore(1))]);
        }
        answersWhile((text) => text.includes(TEST_QUESTION), busy);
        expect(await start()).toMatchObject({ code: null });
        // Two calls each, for at most two people under way beside the fifth, and the question.
        expect(generate.mock.calls.length).toBeLessThanOrEqual(15);
        expect(steps()).toEqual([]);
      });

      it("in the fifth run what fails counts as not checked, and the count starts anew", async () => {
        store.set("user-1", [typed("large", daysBefore(1))]);
        answersWhile((text) => !text.includes("<large>"), busy);
        for (let failed = 1; failed <= 4; failed++) {
          await start();
          expect(progress.get(1)).toMatchObject({ before: COVERED, failedRuns: failed });
        }
        expect(steps()).toEqual([]);
        expect(await start()).toMatchObject({ code: null });
        // Not sent: the daily limit got it back.
        expect(steps()).toMatchObject([
          { handled: [{ id: "large", result: { checked: false }, sent: false }] },
        ]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(30), failedRuns: 0 });
        expect(mockSaveEarlierFailure).toHaveBeenCalledTimes(4);
      });

      it("people without earlier prompts do not hide that the model is down", async () => {
        for (let id = 1; id <= 40; id++) {
          progress.set(id, { before: COVERED, from: null, handled: [] });
          if (id % 2) store.set(`user-${id}`, [typed(`p${id}`, daysBefore(1))]);
        }
        answersWhile(() => false, busy);
        expect(await start()).toMatchObject({ code: null });
        expect(generate.mock.calls.length).toBeLessThanOrEqual(16);
      });

      it("nothing is passed over once the setting is off", async () => {
        progress.get(1)!.failedRuns = 4;
        store.set("user-1", [typed("large", daysBefore(1))]);
        answersWhile((text) => {
          if (text.includes(TEST_QUESTION)) settings = { ...settings, earlier_days: 0 };
          return !text.includes("<large>");
        }, busy);
        await start();
        expect(questions()).toBe(1);
        expect(steps()).toEqual([]);
        expect(progress.get(1)).toMatchObject({ before: COVERED, failedRuns: 4 });
      });

      it("a run in which nothing worked does not count, not even as the fifth", async () => {
        progress.get(1)!.failedRuns = 4;
        store.set("user-1", [typed("old", daysBefore(1)), typed("new", daysBefore(0, 1000))]);
        answersWhile((text) => text.includes("<new>"), busy);
        await start();
        expect(questions()).toBe(2);
        expect(steps()).toEqual([]);
        expect(mockSaveEarlierFailure).not.toHaveBeenCalled();
        expect(progress.get(1)).toMatchObject({ before: COVERED, failedRuns: 4 });
      });

      it("in the fifth run refused ones that are released are done, and the others wait", async () => {
        progress.get(1)!.failedRuns = 4;
        store.set("user-1", [typed("bad", daysBefore(2), "a"), typed("large", daysBefore(1), "b")]);
        answersWhile(
          (text) => text.includes(TEST_QUESTION),
          () => (/<bad>/.test(generate.mock.lastCall![0].prompt) ? refuse() : busy()),
        );
        await start();
        expect(handledIds()).toEqual(["bad"]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(1, 1), failedRuns: 0 });
      });

      it("in the fifth run refused ones that are not released are not passed over", async () => {
        progress.set(1, { before: COVERED, from: null, handled: [], failedRuns: 4 });
        progress.set(2, { before: COVERED, from: null, handled: [] });
        store.set("user-1", [typed("bad", daysBefore(2), "a"), typed("large", daysBefore(1), "b")]);
        store.set("user-2", [typed("fine", daysBefore(1))]);
        // The other person's call works before the refusal, and none does after it.
        let answered!: () => void;
        const fine = new Promise<void>((resolve) => (answered = resolve));
        generate.mockImplementation(async (params) => {
          if (params.prompt.includes("<fine>")) {
            setTimeout(answered, 20);
            return answerAll(params);
          }
          await fine;
          return /<bad>/.test(params.prompt) ? refuse() : busy();
        });
        await start();
        expect(handledIds().sort()).toEqual(["fine", "large"]);
        expect(progress.get(1)).toMatchObject({ before: daysBefore(2, 1), failedRuns: 0 });
      });

      it("new prompts count as not checked once a later call works, as before", async () => {
        settings.earlier_days = 0;
        store.set("user-1", [
          typed("new-1", daysBefore(0, 1000), "a"),
          typed("new-2", daysBefore(0, 2000), "b"),
        ]);
        answersWhile((text) => !text.includes("<new-1>"), busy);
        expect(await start()).toMatchObject({ code: null, counts: { prompts_read: 2 } });
        expect(mockSaveStep.mock.calls[0][1].handled).toMatchObject([
          { id: "new-1", result: { checked: false } },
          { id: "new-2", result: { checked: true } },
        ]);
        expect(mockSaveEarlierFailure).not.toHaveBeenCalled();
      });
    });

    it("asks no question once the extension is off", async () => {
      store.set("user-1", [typed("old", daysBefore(1))]);
      generate.mockImplementation(async () => {
        mockEnabled.mockResolvedValue(false);
        throw new Error(PHRASE);
      });
      expect(await start()).toMatchObject({ code: "turned_off" });
      expect(questions()).toBe(0);
      expect(steps()).toEqual([]);
    });
  });

  it("wait while new prompts are left at the daily limit", async () => {
    settings.daily_limit = 2;
    store.set("user-1", [
      typed("old", daysBefore(1)),
      ...[1, 2, 3].map((n) => typed(`new${n}`, daysBefore(0, n * 1000))),
    ]);
    expect(await start()).toMatchObject({ code: "daily_limit" });
    expect(asked).toEqual(["new1", "new2"]);
    expect(mockEarlier).not.toHaveBeenCalled();
  });

  it("stop at a lost claim", async () => {
    store.set("user-1", [typed("old", daysBefore(1))]);
    mockSaveStep.mockImplementation(async (_ctx, step) => {
      if (step.earlier) throw new RunSupersededError(1);
      return { saved: true, counts: { read: 0, checked: 0, notChecked: 0 } };
    });
    expect(await failure(start())).toBeInstanceOf(RunSupersededError);
    expect(mockPeopleStats).not.toHaveBeenCalled();
  });
});
