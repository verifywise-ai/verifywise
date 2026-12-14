/**
 * The sync against a real database, through the sync engine, with stand-ins for Microsoft and
 * the model: what is read and asked, the daily limit, outages, stopping early and what each
 * leaves behind. Run with RLS_ENFORCEMENT_ENABLED=true and DB_APP_USER set to check the
 * row-level security policies too.
 */

import { sequelize } from "../../database/db";
import { ExtensionEnablementModel } from "../../domain.layer/models/extension/extensionEnablement.model";
import {
  disconnect,
  lockConnection,
  markNeedsAttention,
} from "../../extensions/copilot-usage/connection.service";
import { listPeopleToRead } from "../../extensions/copilot-usage/people.service";
import { getCoverage } from "../../extensions/copilot-usage/stats.service";
import * as saving from "../../extensions/copilot-usage/saveStep";
import { saveSettings } from "../../extensions/copilot-usage/settings.service";
import { readEnabledAt } from "../../extensions/copilot-usage/syncPerson";
import { saveTeams } from "../../extensions/copilot-usage/teams.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { runCopilotUsageRetention } from "../../services/automations/actions/copilotUsageRetention";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import {
  Clock,
  FakeGraph,
  FakeModel,
  G1,
  G2,
  TENANT,
  copilotPrompt,
  exec,
  graphError,
  people,
  rows,
  runSync,
  seedReadyOrganization,
  serves,
  setCopilotEnvironment,
  stats,
  user,
} from "./copilotUsage.syncFixtures";
import { cleanupDatabase } from "./helpers";

jest.setTimeout(60_000);

const [U1, U2, U3] = [user(1), user(2), user(3)];
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** When the people are first covered. */
const START = new Date("2026-03-10T10:00:00Z");
const after = (ms: number) => new Date(START.getTime() + ms);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("copilot usage sync", () => {
  let org: number;
  let userId: number;
  let extensionId: number;
  let purpose: number;
  let graph: FakeGraph;
  let model: FakeModel;
  let clock: Clock;

  const run = (started?: Parameters<typeof runSync>[2]) =>
    runSync(org, { graph, generate: model.generate, now: clock.now }, started);
  /** The first run: it covers the people from START on and reads nothing. */
  const cover = async (...userIds: string[]) => {
    graph.groups[G1] = userIds;
    clock.set(START);
    expect(await run()).toMatchObject({ status: "completed", code: null });
    graph.reads = [];
  };
  /** Prompts one second apart, named 1, 2, 3 and so on. */
  const series = (count: number, from: Date, name = "prompt", sessionId = "session-a") =>
    Array.from({ length: count }, (_, i) =>
      copilotPrompt(new Date(from.getTime() + i * 1000), `${name} ${i + 1}`, { sessionId }),
    );
  const turnOff = () => ExtensionEnablementModel.disable(extensionId, org);
  const occurrences = () => rows(`SELECT * FROM copilot_usage_occurrences ORDER BY id`);

  beforeAll(() => {
    setCopilotEnvironment();
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    ({ org, userId, extensionId, purpose } = await seedReadyOrganization());
    graph = new FakeGraph();
    model = new FakeModel();
    clock = new Clock();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  afterAll(cleanupDatabase);

  describe("reading", () => {
    it("starts with the first coverage, then a day before the watermark, and asks once", async () => {
      graph.prompts[U1] = [
        copilotPrompt(after(-HOUR), "before"),
        copilotPrompt(after(HOUR), "first"),
        copilotPrompt(after(40 * HOUR), "second"),
      ];
      graph.groups[G1] = [U1];
      clock.set(START);
      await run();
      expect(graph.reads).toEqual([
        { userId: U1, from: START.toISOString(), to: START.toISOString() },
      ]);
      expect(model.texts).toEqual([]);

      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        code: null,
        message: null,
        counts: { prompts_read: 1, prompts_checked: 1, prompts_not_checked: 0 },
      });
      expect(graph.reads[1].from).toBe(START.toISOString());
      expect((await people(org))[U1]).toMatchObject({
        watermark: after(2 * HOUR),
        last_result: "read",
      });

      clock.set(after(2 * DAY));
      await run();
      clock.set(after(2 * DAY + HOUR));
      expect((await run()).counts.prompts_read).toBe(0);
      expect(graph.reads[2].from).toBe(START.toISOString());
      expect(graph.reads[3].from).toBe(after(DAY).toISOString());
      expect(model.texts).toEqual(["first", "second"]);
      expect((await people(org))[U1].last_result).toBe("no_activity");
    });

    it("checks a prompt that Microsoft delivers late", async () => {
      await cover(U1);
      clock.set(after(5 * HOUR));
      await run();
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "late")];
      clock.set(after(6 * HOUR));
      await run();
      expect(model.texts).toEqual(["late"]);
    });

    it("saves 250 prompts in three steps and keeps a conversation whole across them", async () => {
      await cover(U1);
      const saves = jest.spyOn(saving, "saveStep");
      graph.prompts[U1] = series(250, after(HOUR));
      clock.set(after(2 * HOUR));
      expect((await run()).counts.prompts_checked).toBe(250);
      expect(saves.mock.calls.map(([, step]) => step.handled.length)).toEqual([100, 100, 50]);
      expect(saves.mock.calls.map(([, step]) => step.watermark)).toEqual([
        after(HOUR + 99_000),
        after(HOUR + 199_000),
        after(2 * HOUR),
      ]);
      const step2 = model.asked.find(({ prompts }) => prompts[0] === "prompt 101");
      expect(step2?.context).toEqual([96, 97, 98, 99, 100].map((n) => `prompt ${n}`));

      graph.prompts[U1].push(copilotPrompt(after(3 * HOUR), "next day"));
      clock.set(after(4 * HOUR));
      await run();
      expect(model.asked[model.asked.length - 1]).toEqual({
        context: [246, 247, 248, 249, 250].map((n) => `prompt ${n}`),
        prompts: ["next day"],
      });
      expect(new Set(model.texts).size).toBe(model.texts.length);
    });

    it("stores what is flagged, and the names of those people only", async () => {
      await cover(U1, U2);
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "read the mood")];
      graph.prompts[U2] = [copilotPrompt(after(HOUR), "a recipe")];
      model.answer = (text) => (text === "read the mood" ? serves(purpose) : {});
      graph.names[U1] = graphError("unavailable");
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "completed", code: null });
      expect(await occurrences()).toEqual([
        expect.objectContaining({ purpose_id: purpose, certainty: "likely", team_name: "One" }),
      ]);
      expect(graph.namesAsked).toEqual([U1]);
      expect((await people(org))[U1].name_encrypted).toBeNull();

      delete graph.names[U1];
      clock.set(after(3 * HOUR));
      await run();
      expect(graph.namesAsked).toEqual([U1, U1]);
      const stored = await people(org);
      expect(stored[U1].name_encrypted).not.toBeNull();
      expect(stored[U2].name_encrypted).toBeNull();
    });

    it("reads nothing from the time the extension was off", async () => {
      // enabled_at comes from the database's clock, so this test uses the real time.
      const real = new Date();
      const at = (ms: number) => new Date(real.getTime() + ms);
      graph.groups[G1] = [U1];
      clock.set(at(-11 * DAY));
      await run();
      await turnOff();
      graph.prompts[U1] = [
        copilotPrompt(at(-2 * HOUR), "while off"),
        copilotPrompt(at(HOUR), "after"),
      ];
      await ExtensionEnablementModel.enable(extensionId, org, userId, {});
      clock.set(at(2 * HOUR));
      expect((await run()).counts.prompts_read).toBe(1);
      const { from } = graph.reads[graph.reads.length - 1];
      expect(Date.parse(from)).toBeGreaterThanOrEqual(real.getTime() - 5000);
      expect(model.texts).toEqual(["after"]);
    });

    it("starts again from the day somebody returns to a team", async () => {
      await cover(U1);
      graph.groups[G1] = [];
      clock.set(after(DAY));
      await run();
      graph.groups[G1] = [U1];
      graph.prompts[U1] = [copilotPrompt(after(29 * DAY), "away")];
      clock.set(after(30 * DAY));
      await run();
      clock.set(after(31 * DAY));
      await run();
      expect(graph.reads[graph.reads.length - 1].from).toBe(after(30 * DAY).toISOString());
      expect(model.texts).toEqual([]);
    });
  });

  it("takes the time the extension was turned on as the database means it", async () => {
    await inOrganizationQueryScope(org, () =>
      sequelize.transaction(async (transaction) => {
        await sequelize.query(`SET LOCAL TIME ZONE 'Asia/Tokyo';`, { transaction });
        await sequelize.query(
          `UPDATE extension_enablements SET enabled_at = NOW() WHERE organization_id = :org;`,
          { replacements: { org }, transaction },
        );
        const enabledAt = await readEnabledAt(org, transaction);
        expect(Math.abs((enabledAt as Date).getTime() - Date.now())).toBeLessThan(60_000);
      }),
    );
  });

  describe("the daily limit", () => {
    beforeEach(() => saveSettings(org, { daily_limit: 100 }));

    it("sends the oldest prompts, and the rest once on the next day", async () => {
      await cover(U1);
      graph.prompts[U1] = series(150, after(HOUR));
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        code: "daily_limit",
        counts: { prompts_read: 100, prompts_checked: 100, prompts_not_checked: 0 },
      });
      expect(model.texts).toEqual(series(100, after(HOUR)).map(({ text }) => text));
      expect((await people(org))[U1].watermark).toEqual(after(HOUR + 99_000));

      // Again on the same day: nobody is read.
      graph.reads = [];
      clock.set(after(3 * HOUR));
      expect(await run()).toMatchObject({ code: "daily_limit", counts: { prompts_read: 0 } });
      expect(graph.reads).toEqual([]);

      clock.set(after(DAY));
      expect(await run()).toMatchObject({ code: null, counts: { prompts_read: 50 } });
      expect(model.texts).toHaveLength(150);
      expect(new Set(model.texts).size).toBe(150);
      expect((await stats(org)).map((day) => day.prompts_sent)).toEqual([100, 50]);
    });

    it("takes what an earlier run of the day left, and gives the others their turn", async () => {
      await cover(U1, U2);
      graph.prompts[U1] = series(40, after(HOUR), "early");
      clock.set(after(2 * HOUR));
      await run();
      graph.prompts[U1] = series(80, after(3 * HOUR), "one");
      graph.prompts[U2] = [];
      clock.set(after(4 * HOUR));
      expect((await run()).counts.prompts_read).toBe(60);

      // 20 of one person are left, and the other one gets a turn on the next day.
      graph.prompts[U2] = series(100, after(5 * HOUR), "two");
      clock.set(after(DAY));
      await run();
      expect((await stats(org))[1].prompts_sent).toBe(100);
      expect(model.texts.filter((text) => text.startsWith("two")).length).toBeGreaterThanOrEqual(
        80,
      );
      clock.set(after(2 * DAY));
      await run();
      expect(model.texts).toHaveLength(40 + 80 + 100);
      expect(new Set(model.texts).size).toBe(model.texts.length);
    });

    it("is never passed by three people at once", async () => {
      await cover(U1, U2, U3);
      for (const id of [U1, U2, U3]) graph.prompts[id] = series(60, after(HOUR), id, id);
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ code: "daily_limit", counts: { prompts_read: 100 } });
      expect(model.texts).toHaveLength(100);
      expect((await stats(org))[0].prompts_sent).toBe(100);
    });

    it("does not count prompts that waited longer than 7 days, which are not checked", async () => {
      await cover(U1);
      graph.prompts[U1] = [
        ...series(120, after(HOUR), "old"),
        ...series(100, after(9 * DAY), "new"),
      ];
      clock.set(after(10 * DAY));
      expect(await run()).toMatchObject({
        code: null,
        counts: { prompts_read: 220, prompts_checked: 100, prompts_not_checked: 120 },
      });
      expect(model.texts.every((text) => text.startsWith("new"))).toBe(true);
      const days = await stats(org);
      expect(days[days.length - 1]).toMatchObject({ prompts_sent: 100, prompts_not_checked: 120 });
    });

    it("starts again when a run passes midnight UTC", async () => {
      await cover(U1);
      graph.prompts[U1] = series(150, after(HOUR));
      clock.set("2026-03-10T23:59:00Z");
      const save = saving.saveStep;
      jest.spyOn(saving, "saveStep").mockImplementation(async (...args) => {
        const saved = await save(...args);
        clock.set("2026-03-11T00:01:00Z");
        return saved;
      });
      expect(await run()).toMatchObject({ code: null, counts: { prompts_read: 150 } });
      const days = await stats(org);
      expect(days.map(({ day, prompts_sent }) => [day, prompts_sent])).toEqual([
        ["2026-03-10", 100],
        ["2026-03-11", 50],
      ]);
      // The people belong to the day the run started.
      expect(days.map(({ people_read }) => people_read)).toEqual([1, null]);
    });
  });

  describe("a slow model", () => {
    /** Every call takes this long. */
    const takes = (ms: number) => {
      model.beforeAnswer = () => clock.set(new Date(clock.time.getTime() + ms));
    };
    /** Prompts one second apart, each of a conversation of its own. */
    const conversations = (count: number, from: Date) =>
      Array.from({ length: count }, (_, i) =>
        copilotPrompt(new Date(from.getTime() + i * 1000), `prompt ${i + 1}`, {
          sessionId: `session-${i}`,
        }),
      );

    it("cuts a step after five minutes and goes on with the rest in the next", async () => {
      await cover(U1);
      const saves = jest.spyOn(saving, "saveStep");
      graph.prompts[U1] = [
        ...conversations(6, after(HOUR)),
        // Of the first conversation, but typed after all the others.
        copilotPrompt(after(HOUR + MINUTE), "prompt 7", { sessionId: "session-0" }),
      ];
      takes(2 * MINUTE);
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        code: null,
        counts: { prompts_read: 7, prompts_checked: 7, prompts_not_checked: 0 },
      });
      expect(model.asked.map(({ prompts }) => prompts)).toEqual([
        ["prompt 1", "prompt 7"],
        ["prompt 2"],
        ["prompt 3"],
        ["prompt 4"],
        ["prompt 5"],
        ["prompt 6"],
      ]);
      expect(saves.mock.calls.map(([, step]) => step.handled.length)).toEqual([4, 3]);
      // Before prompt 4, which was not asked about yet.
      expect(saves.mock.calls[0][1].watermark!.getTime()).toBeLessThan(
        after(HOUR + 3000).getTime(),
      );
      expect((await people(org))[U1].watermark).toEqual(after(2 * HOUR));
    });

    it("starts no conversation shortly before the deadline, and the next run goes on", async () => {
      await cover(U1);
      graph.prompts[U1] = conversations(10, after(HOUR));
      takes(4 * MINUTE);
      clock.set(after(2 * HOUR));
      // 28 minutes: the last step is cut although it took only four.
      expect(await run()).toMatchObject({
        status: "completed",
        code: "time_limit",
        counts: { prompts_read: 7, prompts_checked: 7 },
      });
      expect((await people(org))[U1].watermark.getTime()).toBeLessThan(
        after(HOUR + 7000).getTime(),
      );
      clock.set(after(4 * HOUR));
      expect(await run()).toMatchObject({ code: null, counts: { prompts_read: 3 } });
      expect(model.texts).toEqual(graph.prompts[U1].map(({ text }) => text));
    });

    it("gives the daily limit back what a cut step did not send", async () => {
      await saveSettings(org, { daily_limit: 100 });
      await cover(U1);
      graph.prompts[U1] = Array.from({ length: 10 }, (_, i) =>
        series(10, after(HOUR + i * MINUTE), `talk ${i}`, `session-${i}`),
      ).flat();
      takes(2 * MINUTE);
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ code: null, counts: { prompts_checked: 100 } });
      expect((await stats(org))[0].prompts_sent).toBe(100);
      expect(new Set(model.texts).size).toBe(100);
    });
  });

  describe("the turn of people whose step was thrown away", () => {
    const all = Array.from({ length: 10 }, (_, i) => user(i + 1));
    /** Who comes first in the next run. Several are read at once, so the reads do not tell. */
    const order = async () => (await listPeopleToRead(org)).map(({ userId }) => userId);

    it("comes after the others when the run reached its deadline", async () => {
      await cover(...all.slice(0, 5));
      for (const id of all) graph.prompts[id] = [copilotPrompt(after(HOUR), id)];
      const deadline = new AbortController();
      model.answer = () => {
        if (model.asked.length === 3) setTimeout(() => deadline.abort(), 0);
        return new Promise(() => undefined);
      };
      clock.set(after(2 * HOUR));
      expect(
        await run((ctx) => Object.defineProperty(ctx, "signal", { value: deadline.signal })),
      ).toMatchObject({ code: "time_limit", counts: { prompts_read: 0 } });
      const first = graph.reads.map(({ userId }) => userId);
      expect(first).toHaveLength(3);
      expect((await people(org))[first[0]]).toMatchObject({
        last_tried_at: after(2 * HOUR),
        watermark: START,
      });

      expect((await order()).slice(0, 2)).toEqual(
        all.slice(0, 5).filter((id) => !first.includes(id)),
      );
      model.answer = () => ({});
      clock.set(after(3 * HOUR));
      expect((await run()).counts.prompts_checked).toBe(5);
    });

    it("comes after the others when the model was down", async () => {
      await cover(...all);
      for (const id of all) graph.prompts[id] = [copilotPrompt(after(HOUR), id)];
      model.answer = () => new Error("down");
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "failed", code: "model_unavailable" });
      const asked = new Set(model.texts);
      expect(asked.size).toBeGreaterThanOrEqual(5);
      const stored = await people(org);
      const tried = all.filter((id) => stored[id].last_tried_at > START);
      expect(tried).toEqual(expect.arrayContaining([...asked]));
      const waiting = all.filter((id) => !tried.includes(id));
      expect(waiting.length).toBeGreaterThan(0);

      expect((await order()).slice(0, waiting.length)).toEqual(waiting);
      model.answer = () => ({});
      clock.set(after(3 * HOUR));
      expect((await run()).counts.prompts_checked).toBe(10);
    });
  });

  describe("a team removed during a run", () => {
    const removeTeam = () => saveTeams(org, [{ group_id: G2, name: "Two" }]);

    it("has none of its people read or asked about any more", async () => {
      await cover(...[1, 2, 3, 4, 5].map(user));
      for (const n of [1, 2, 3, 4, 5]) graph.prompts[user(n)] = series(2, after(HOUR));
      let removed: Promise<unknown> | undefined;
      graph.beforeRead = () => (removed ??= removeTeam());
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "completed", code: null });
      expect(graph.reads.length).toBeLessThanOrEqual(3);
      expect(model.texts).toEqual([]);
      const stored = Object.values(await people(org));
      // The removal took the result of the run before, and this run gave none.
      expect(stored.map(({ last_result }) => last_result)).toEqual(Array(5).fill(null));
    });

    it("ends somebody between two steps", async () => {
      await cover(U1);
      graph.prompts[U1] = series(120, after(HOUR));
      const save = saving.saveStep;
      jest.spyOn(saving, "saveStep").mockImplementation(async (...args) => {
        const saved = await save(...args);
        await removeTeam();
        return saved;
      });
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        code: null,
        counts: { prompts_read: 100 },
      });
      expect(model.texts).toHaveLength(100);
    });
  });

  describe("when Microsoft refuses", () => {
    it("fails when somebody could not be read and nobody else was", async () => {
      await cover(U1, U2);
      graph.prompts[U1] = graphError("unavailable");
      graph.prompts[U2] = graphError("forbidden");
      clock.set(after(HOUR));
      expect(await run()).toMatchObject({ status: "failed", code: "microsoft_unavailable" });
      graph.prompts[U1] = graphError("not_found");
      expect(await run()).toMatchObject({ status: "completed", code: null });
      graph.prompts[U1] = graphError("unavailable");
      graph.prompts[U2] = [];
      expect(await run()).toMatchObject({ status: "completed", code: null });
    });

    it.each(["forbidden", "not_found"] as const)(
      "%s for one person leaves them not readable and reads the others",
      async (code) => {
        await cover(U1, U2);
        graph.prompts[U1] = graphError(code);
        graph.prompts[U2] = [copilotPrompt(after(HOUR), "hello")];
        clock.set(after(2 * HOUR));
        expect(await run()).toMatchObject({ status: "completed", code: null });
        const stored = await people(org);
        expect(stored[U1]).toMatchObject({ last_result: "not_readable", watermark: START });
        expect(stored[U2].last_result).toBe("read");
        const [today] = await stats(org);
        expect(today).toMatchObject({
          people_covered: 2,
          people_read: 1,
          people_not_readable: 1,
          purpose_ids: [purpose],
        });
      },
    );

    it("marks the connection when consent was withdrawn", async () => {
      await cover(U1);
      graph.access = graphError("forbidden");
      expect(await run()).toMatchObject({ status: "failed", code: "consent_withdrawn" });
      const [connection] = await rows(
        `SELECT status, status_reason, tenant_id FROM copilot_usage_connections
          WHERE organization_id = :org`,
        { org },
      );
      expect(connection).toMatchObject({
        status: "needs_attention",
        status_reason: "consent_withdrawn",
      });
      expect(graph.reads).toEqual([]);
      graph.access = null;
      expect(await run()).toMatchObject({ status: "failed", code: "not_ready" });
    });

    it("does not mark a connection that holds another tenant by now", async () => {
      const status = () =>
        rows(`SELECT status, status_reason FROM copilot_usage_connections`).then(([row]) => row);
      await markNeedsAttention(org, "bbbbbbbb-2222-4222-8222-222222222222", "consent_withdrawn");
      expect(await status()).toEqual({ status: "active", status_reason: null });
      await markNeedsAttention(org, TENANT, "consent_withdrawn");
      expect((await status()).status).toBe("needs_attention");
    });

    it("leaves the people of a group that is gone alone and reads the others", async () => {
      await saveTeams(org, [
        { group_id: G1, name: "One" },
        { group_id: G2, name: "Two" },
      ]);
      graph.groups = { [G1]: [U1], [G2]: [U2] };
      clock.set(START);
      await run();
      const before = (await people(org))[U1];
      graph.reads = [];
      graph.groups[G1] = graphError("not_found");
      clock.set(after(HOUR));
      expect(await run()).toMatchObject({ status: "completed", code: "group_not_found" });
      expect(graph.reads.map((read) => read.userId)).toEqual([U2]);
      expect((await people(org))[U1]).toEqual(before);
    });

    it("gives up after five people in a row, and the next run reads the same time", async () => {
      const all = Array.from({ length: 12 }, (_, i) => user(i + 1));
      await cover(...all);
      for (const id of all) graph.prompts[id] = graphError("unavailable");
      clock.set(after(HOUR));
      expect(await run()).toMatchObject({ status: "failed", code: "microsoft_unavailable" });
      const stored = Object.values(await people(org));
      expect(stored.every(({ watermark }) => watermark.getTime() === START.getTime())).toBe(true);
      // Five, and at most the two others who were being read at that moment.
      const failed = stored.filter(({ last_result }) => last_result === "failed").length;
      expect([5, 6, 7]).toContain(failed);
      // Somebody being read when the run gives up is not noted as failed.
      expect(graph.reads.length).toBeLessThanOrEqual(7);

      for (const id of all) graph.prompts[id] = [copilotPrompt(after(HOUR / 2), id)];
      clock.set(after(2 * HOUR));
      expect((await run()).counts.prompts_checked).toBe(12);
    });
  });

  describe("when the model is down", () => {
    it("fails without using the prompts up", async () => {
      await cover(U1, U2);
      for (const id of [U1, U2]) graph.prompts[id] = series(2, after(HOUR), id, id);
      model.answer = () => new Error("down");
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "failed", code: "model_unavailable" });
      expect(await rows(`SELECT * FROM copilot_usage_processed`)).toEqual([]);
      expect((await people(org))[U1].watermark).toEqual(START);

      model.answer = () => ({});
      clock.set(after(3 * HOUR));
      expect((await run()).counts.prompts_checked).toBe(4);
    });

    it("saves a prompt it always refuses as not checked once it answers another", async () => {
      await cover(U1, U2);
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "refused")];
      graph.prompts[U2] = [copilotPrompt(after(HOUR), "fine")];
      model.answer = (text) => (text === "refused" ? new Error("no") : {});
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        counts: { prompts_read: 2, prompts_checked: 1, prompts_not_checked: 1 },
      });
      expect((await people(org))[U1].watermark).toEqual(after(2 * HOUR));
      clock.set(after(3 * HOUR));
      expect((await run()).counts.prompts_read).toBe(0);
    });

    it("goes on with a person whose step was held once the model answers", async () => {
      await cover(U1, U2);
      graph.prompts[U1] = series(101, after(HOUR), "one");
      graph.prompts[U2] = [copilotPrompt(after(HOUR), "two")];
      let released = false;
      model.answer = async (text) => {
        if (text === "two") {
          // The first step of the other one has failed by then.
          while (model.asked.filter(({ prompts }) => prompts[0] !== "two").length < 10) {
            await pause(5);
          }
          await pause(50);
          released = true;
          return {};
        }
        return released ? {} : new Error("down");
      };
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        counts: { prompts_read: 102, prompts_checked: 2, prompts_not_checked: 100 },
      });
      expect((await people(org))[U1].watermark).toEqual(after(2 * HOUR));
    });
  });

  describe("stopping", () => {
    it("reads nobody else once it is turned off", async () => {
      await cover(...[1, 2, 3, 4, 5].map(user));
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "hello")];
      let off: Promise<unknown> | undefined;
      graph.beforeRead = () => (off ??= turnOff());
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "completed", code: "turned_off" });
      expect(graph.reads.length).toBeLessThanOrEqual(3);
      expect(model.texts).toEqual([]);
    });

    it("asks for no names once it is turned off", async () => {
      await cover(U1);
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "read the mood")];
      model.answer = async () => {
        await turnOff();
        return serves(purpose);
      };
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "completed" });
      expect(await occurrences()).toHaveLength(1);
      expect(graph.namesAsked).toEqual([]);
    });

    it("throws away the step under way at the deadline", async () => {
      await cover(U1);
      graph.prompts[U1] = series(120, after(HOUR));
      clock.set(after(2 * HOUR));
      const deadline = new AbortController();
      let hung = false;
      model.answer = (text) => {
        if (text !== "prompt 101") return {};
        hung = true;
        setTimeout(() => deadline.abort(), 0);
        return new Promise(() => undefined);
      };
      const row = await run((ctx) =>
        Object.defineProperty(ctx, "signal", { value: deadline.signal }),
      );
      expect(hung).toBe(true);
      expect(row).toMatchObject({
        status: "completed",
        code: "time_limit",
        counts: { prompts_read: 100 },
      });
      expect((await people(org))[U1].watermark).toEqual(after(HOUR + 99_000));
      expect((await stats(org))[0]).toMatchObject({ people_covered: 1, people_read: 1 });
    });

    it("writes nothing once the claim is lost", async () => {
      await cover(U1);
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "read the mood")];
      model.answer = async () => {
        await exec(
          `UPDATE extension_sync_runs SET status = 'abandoned', completed_at = now()
            WHERE status = 'started'`,
        );
        return serves(purpose);
      };
      const before = [await people(org), await stats(org)];
      clock.set(after(2 * HOUR));
      expect(await run()).toMatchObject({ status: "abandoned", code: null });
      expect([await people(org), await stats(org)]).toEqual(before);
      expect(await occurrences()).toEqual([]);
      expect(graph.namesAsked).toEqual([]);
    });

    it("survives a heartbeat that meets the lock of a long step", async () => {
      await cover(U1);
      graph.prompts[U1] = [copilotPrompt(after(HOUR), "hello")];
      clock.set(after(2 * HOUR));
      // The heartbeat gives up after 10 seconds. Here it does after a moment.
      const query = sequelize.query.bind(sequelize) as (...args: any[]) => Promise<any>;
      const refused: string[] = [];
      jest.spyOn(sequelize, "query").mockImplementation((async (sql: any, options: any) => {
        const fast =
          typeof sql === "string"
            ? sql.replace("lock_timeout = '10s'", "lock_timeout = '50ms'")
            : sql;
        try {
          return await query(fast, options);
        } catch (error) {
          if (/SET heartbeat_at/.test(String(sql))) refused.push((error as any).parent?.code);
          throw error;
        }
      }) as any);
      // Only the run's own interval is faked; the database needs the other timers.
      const beats: Array<() => void> = [];
      const interval = jest
        .spyOn(global, "setInterval")
        .mockImplementation(((beat: () => void) => beats.push(beat)) as any);
      jest.spyOn(global, "clearInterval").mockImplementation(() => undefined);

      let running: Promise<unknown> | undefined;
      await inOrganizationQueryScope(org, () =>
        sequelize.transaction(async (transaction) => {
          let asked!: () => void;
          const reached = new Promise<void>((resolve) => (asked = resolve));
          model.answer = async () => {
            // Held from here on, so the step waits for it while it holds the run's row.
            await lockConnection(org, transaction);
            asked();
            return {};
          };
          running = run();
          await reached;
          for (let i = 0; i < 200 && refused.length === 0; i++) {
            await pause(25);
            for (const beat of beats) beat();
          }
        }),
      );
      expect(refused[0]).toBe("55P03");
      expect(await running).toMatchObject({ status: "completed", code: null });
      expect(interval).toHaveBeenCalled();
      expect((await people(org))[U1].watermark).toEqual(after(2 * HOUR));
    });
  });

  describe("earlier prompts", () => {
    const setDays = (days: 0 | 7 | 30) =>
      saveSettings(
        org,
        days ? { earlier_days: days, confirm_earlier_prompts: true } : { earlier_days: 0 },
      );
    const left = async () => (await getCoverage(org, clock.now())).earlier_left;

    it("of somebody covered since yesterday are checked once the setting is on", async () => {
      graph.prompts[U1] = [
        copilotPrompt(after(-31 * DAY), "too old"),
        copilotPrompt(after(-29 * DAY), "month"),
        copilotPrompt(after(-2 * DAY), "days"),
        copilotPrompt(after(-HOUR), "hour"),
      ];
      await cover(U1);
      clock.set(after(DAY));
      await run();
      expect(model.texts).toEqual([]);
      expect(await getCoverage(org, clock.now())).toMatchObject({
        earlier_days: 0,
        earlier_left: false,
        earlier_read: false,
      });

      await setDays(30);
      expect(await left()).toBe(true);
      graph.prompts[U1].push(copilotPrompt(after(DAY + HOUR), "new"));
      model.answer = (text) => (text === "month" ? serves(purpose) : {});
      clock.set(after(DAY + 2 * HOUR));
      expect(await run()).toMatchObject({
        status: "completed",
        code: null,
        counts: { prompts_read: 4, prompts_checked: 4, prompts_not_checked: 0 },
      });
      expect(model.texts[0]).toBe("new");
      expect(model.texts.slice(1)).toEqual(["month", "days", "hour"]);
      // They count under the day of the check, like all others.
      const counted = await stats(org);
      expect(counted[counted.length - 1]).toMatchObject({ prompts_read: 4, prompts_sent: 4 });
      expect(await occurrences()).toEqual([
        expect.objectContaining({
          occurred_at: after(-29 * DAY),
          kept_from: after(DAY + 2 * HOUR),
        }),
      ]);
      expect((await people(org))[U1]).toMatchObject({
        covered_since: START,
        earlier_before: after(-30 * DAY),
        earlier_handled: [],
      });
      expect(await getCoverage(org, clock.now())).toMatchObject({
        earlier_days: 30,
        earlier_left: false,
        earlier_read: true,
      });

      // With every hash gone, as after some days, nothing is asked again.
      await exec(`DELETE FROM copilot_usage_processed`);
      clock.set(after(20 * DAY));
      expect((await run()).counts.prompts_read).toBe(0);
      expect(model.texts).toHaveLength(4);
    });

    it("take several days within half of the limit, newest first, without the old hashes", async () => {
      await saveSettings(org, { daily_limit: 100 });
      graph.prompts[U1] = series(120, after(-10 * DAY), "old");
      await cover(U1);
      await setDays(30);
      const asked: string[][] = [];
      for (const day of [1, 12, 24]) {
        const before = model.texts.length;
        clock.set(after(day * DAY));
        expect(await run()).toMatchObject({ status: "completed", code: null });
        // A second run of the day finds no room for more.
        clock.set(after(day * DAY + HOUR));
        await run();
        asked.push(model.texts.slice(before));
        await exec(`DELETE FROM copilot_usage_processed`);
      }
      const names = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => `old ${from + i}`);
      expect(asked).toEqual([names(71, 120), names(21, 70), names(1, 20)]);
      expect((await stats(org)).reduce((sum, day) => sum + day.prompts_read, 0)).toBe(120);
    });

    it("stop when the setting is turned off, and 30 days read only what 7 did not", async () => {
      graph.prompts[U1] = [
        copilotPrompt(after(-20 * DAY), "far"),
        copilotPrompt(after(-3 * DAY), "near"),
      ];
      await cover(U1);
      await setDays(7);
      clock.set(after(DAY + HOUR));
      await run();
      expect(model.texts).toEqual(["near"]);
      await setDays(0);
      clock.set(after(DAY + 2 * HOUR));
      await run();
      await setDays(30);
      graph.reads = [];
      clock.set(after(DAY + 3 * HOUR));
      await run();
      expect(model.texts).toEqual(["near", "far"]);
      expect(graph.reads[1]).toEqual({
        userId: U1,
        from: new Date(after(-30 * DAY).getTime() - 1).toISOString(),
        to: after(-7 * DAY).toISOString(),
      });
      // Results that exist stay when it goes down again.
      await setDays(0);
      clock.set(after(DAY + 4 * HOUR));
      await run();
      expect((await people(org))[U1].earlier_before).toEqual(after(-30 * DAY));
    });

    it("are those before the own coverage of somebody who joins a team later", async () => {
      await cover(U1);
      await setDays(7);
      graph.groups[G1] = [U1, U2];
      graph.prompts[U2] = [
        copilotPrompt(after(2 * DAY), "too old"),
        copilotPrompt(after(4 * DAY), "before joining"),
      ];
      clock.set(after(10 * DAY));
      await run();
      expect(model.texts).toEqual([]);
      clock.set(after(11 * DAY));
      await run();
      expect(model.texts).toEqual(["before joining"]);
    });

    it.each([
      ["right away", false],
      ["after the cleanup deleted them", true],
    ])("are none for somebody who left and returns %s", async (_name, cleaned) => {
      graph.prompts[U1] = [
        copilotPrompt(after(-HOUR), "earlier"),
        copilotPrompt(after(5 * DAY), "away"),
      ];
      await cover(U1);
      graph.groups[G1] = [];
      clock.set(after(DAY));
      await run();
      await setDays(30);
      if (cleaned) {
        expect((await runCopilotUsageRetention(org, after(2 * DAY))).people).toBe(1);
        expect(await people(org)).toEqual({});
      }
      graph.groups[G1] = [U1];
      clock.set(after(6 * DAY));
      await run();
      clock.set(after(7 * DAY));
      await run();
      expect(model.texts).toEqual([]);
      expect(await left()).toBe(false);
      expect((await people(org))[U1].earlier_before).toBeNull();
    });

    it("are not read from before the extension was turned on again", async () => {
      // enabled_at comes from the database's clock, so this test uses the real time.
      const real = new Date();
      const at = (ms: number) => new Date(real.getTime() + ms);
      graph.groups[G1] = [U1];
      clock.set(at(-5 * DAY));
      await run();
      await exec(`UPDATE copilot_usage_daily_stats SET created_at = now() - interval '5 days'`);
      await turnOff();
      await ExtensionEnablementModel.enable(extensionId, org, userId, {});
      await setDays(30);
      graph.groups[G1] = [U1, U2];
      graph.prompts[U2] = [
        copilotPrompt(at(-2 * HOUR), "while off"),
        copilotPrompt(at(HOUR), "after"),
      ];
      clock.set(at(2 * HOUR));
      await run();
      clock.set(at(27 * HOUR));
      await run();
      expect(model.texts).toEqual(["after"]);
      expect(await getCoverage(org, clock.now())).toMatchObject({
        earlier_left: false,
        earlier_cut: true,
      });
    });

    it("are not read twice after a disconnect, which clears all progress", async () => {
      graph.prompts[U1] = [copilotPrompt(new Date(Date.now() - 2 * DAY), "once")];
      graph.groups[G1] = [U1];
      await setDays(30);
      clock.set(new Date());
      await run();
      clock.set(new Date(Date.now() + 25 * HOUR));
      await run();
      expect(model.texts).toEqual(["once"]);
      await disconnect(org, userId);
      expect(await people(org)).toEqual({});
      expect(await rows(`SELECT id FROM copilot_usage_former_people`)).toEqual([]);

      await exec(
        `UPDATE copilot_usage_connections
            SET status = 'active', tenant_id = :TENANT, connected_at = now()`,
        { TENANT },
      );
      await saveTeams(org, [{ group_id: G1, name: "One" }]);
      for (const hours of [26, 51]) {
        clock.set(new Date(Date.now() + hours * HOUR));
        await run();
      }
      expect(model.texts).toEqual(["once"]);
      expect(await left()).toBe(false);
    });

    it("stay for the next run when they cannot be read, without failing this one", async () => {
      graph.prompts[U1] = [copilotPrompt(after(-HOUR), "old")];
      await cover(U1);
      await setDays(7);
      const read = graph.getUserPrompts.bind(graph);
      graph.getUserPrompts = async (userIdOf, period) => {
        if (period.to.getTime() <= START.getTime()) throw graphError("unavailable");
        return read(userIdOf, period);
      };
      clock.set(after(DAY));
      expect(await run()).toMatchObject({ status: "completed", code: null });
      expect((await people(org))[U1]).toMatchObject({
        earlier_before: START,
        last_result: "no_activity",
      });
      graph.getUserPrompts = read;
      clock.set(after(DAY + HOUR));
      await run();
      expect(model.texts).toEqual(["old"]);
    });

    it("wait for a day after the coverage began, and take what came late until then", async () => {
      await cover(U1);
      await setDays(7);
      clock.set(after(DAY - 1));
      await run();
      expect(graph.reads).toHaveLength(1);
      expect(await left()).toBe(true);
      graph.prompts[U1] = [copilotPrompt(after(-1000), "late")];
      clock.set(after(DAY));
      await run();
      expect(model.texts).toEqual(["late"]);
      expect(await left()).toBe(false);
    });

    it("stay for the next run when the model is down after the new ones", async () => {
      graph.prompts[U1] = [copilotPrompt(after(-HOUR), "old")];
      await cover(U1);
      await setDays(7);
      graph.prompts[U1].push(copilotPrompt(after(HOUR), "new"));
      let down = true;
      model.answer = (text) => (down && text !== "new" ? new Error("down") : {});
      clock.set(after(DAY));
      expect(await run()).toMatchObject({
        status: "completed",
        code: null,
        counts: { prompts_read: 1, prompts_checked: 1 },
      });
      expect((await people(org))[U1].earlier_before).toEqual(START);
      const days = await stats(org);
      expect(days[days.length - 1]).toMatchObject({ people_covered: 1, people_read: 1 });

      down = false;
      clock.set(after(DAY + HOUR));
      expect((await run()).counts).toMatchObject({ prompts_read: 1, prompts_checked: 1 });
      expect(await left()).toBe(false);
    });
  });

  describe("earlier prompts the model fails for", () => {
    const failedRuns = async () => (await people(org))[U1].earlier_failed_runs;

    it("count as not checked in the fifth run in a row, if the model works otherwise", async () => {
      graph.prompts[U1] = [copilotPrompt(after(-HOUR), "large")];
      await cover(U1);
      await saveSettings(org, { earlier_days: 7, confirm_earlier_prompts: true });
      model.answer = (text) => (text === "large" ? new Error("busy") : {});
      for (let failed = 1; failed <= 4; failed++) {
        clock.set(after(DAY + failed * HOUR));
        expect(await run()).toMatchObject({
          status: "completed",
          code: null,
          counts: { prompts_read: 0 },
        });
        expect(await failedRuns()).toBe(failed);
        expect((await people(org))[U1].earlier_before).toEqual(START);
      }
      // With the model down for everybody nothing is given up.
      const answer = model.answer;
      model.answer = () => new Error("down");
      clock.set(after(DAY + 5 * HOUR));
      await run();
      expect(await failedRuns()).toBe(4);
      expect((await people(org))[U1].earlier_before).toEqual(START);

      model.answer = answer;
      clock.set(after(DAY + 6 * HOUR));
      expect((await run()).counts).toMatchObject({ prompts_read: 1, prompts_not_checked: 1 });
      expect(await failedRuns()).toBe(0);
      expect((await people(org))[U1].earlier_before).toEqual(after(-7 * DAY));
    });
  });

  it("lists as checked only the sensitive uses that are still on at the end", async () => {
    await cover(U1);
    graph.prompts[U1] = [copilotPrompt(after(HOUR), "read the mood")];
    model.answer = async () => {
      await exec(`UPDATE copilot_usage_purposes SET enabled = false WHERE id = :purpose`, {
        purpose,
      });
      return serves(purpose);
    };
    clock.set(after(2 * HOUR));
    expect(await run()).toMatchObject({
      status: "completed",
      counts: { prompts_checked: 0, prompts_not_checked: 1 },
    });
    expect((await stats(org))[0].purpose_ids).toEqual([]);
    expect(await occurrences()).toEqual([]);
  });
});
