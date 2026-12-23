/**
 * What employees type must never leave memory. Runs go through the real parts, with a marker
 * phrase in everything that carries their text: the sync engine, the Graph client on a fake
 * fetch, callModelOnce, llmSelfCorrect and the AI SDK on a fake provider, and the database.
 * After runs that succeed and that fail in each way, the phrase is in no table, no Redis
 * command and no log line.
 */

const mockLogged: unknown[][] = [];
jest.mock("../../utils/logger/fileLogger", () => {
  const record = (...args: unknown[]) => void mockLogged.push(args);
  // Every method there is or will be: whatever is called on a logger is recorded.
  const logger = new Proxy({}, { get: () => record });
  return {
    __esModule: true,
    default: logger,
    logStructured: record,
    logStructuredError: record,
    getTenantAwareLogger: () => logger,
  };
});
const mockProvider = jest.fn();
jest.mock("../../advisor/llmModelFactory", () => ({
  ...jest.requireActual("../../advisor/llmModelFactory"),
  createModelFromKey: () => ({
    specificationVersion: "v4",
    provider: "test",
    modelId: "test-model",
    supportedUrls: {},
    doGenerate: (params: unknown) => mockProvider(params),
    doStream: (params: unknown) => mockProvider(params),
  }),
}));

import { inspect } from "util";
import { APICallError } from "ai";
import IORedis from "ioredis";
import redisClient from "../../database/redis";
import { createGraphClient } from "../../extensions/copilot-usage/graphClient";
import * as saving from "../../extensions/copilot-usage/saveStep";
import * as statistics from "../../extensions/copilot-usage/stats.service";
import { registerAllSyncProviders } from "../../extensions/sync-engine/providers";
import { decrypt } from "../../utils/encryption.utils";
import logger from "../../utils/logger/fileLogger";
import {
  Clock,
  TENANT,
  exec,
  rows,
  runSync,
  seedReadyOrganization,
  setCopilotEnvironment,
  user,
  type Row,
} from "./copilotUsage.syncFixtures";
import { cleanupDatabase } from "./helpers";

jest.setTimeout(120_000);

const PHRASE = "purple-walrus-phrase";
const TEAM = "Violet otter team";
const USE = "Violet otter use";
const CONSOLE_METHODS = ["log", "error", "warn", "info", "debug", "trace"] as const;
const PEOPLE = [1, 2, 3, 4, 5, 6].map(user);
const ROLES = ["AiEnterpriseInteraction.Read.All", "GroupMember.ReadBasic.All"];

const tokenWith = (roles: string[]) =>
  `h.${Buffer.from(JSON.stringify({ roles })).toString("base64url")}.s`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
/** An error as Microsoft sends one, quoting the prompt. */
const refusal = (status: number) =>
  json({ error: { code: PHRASE, message: `Refused: ${PHRASE}` } }, status);

describe("copilot usage sync privacy", () => {
  let org: number;
  let purpose: number;
  let clock: Clock;
  let redisCommands: unknown[];
  let roles: string[];
  /** Microsoft's answer about the prompts of somebody, when it is not the usual one. */
  let refuse: (userId: string) => Response | undefined;
  let refuseGroup: () => Response | undefined;
  let refuseName: () => Response | undefined;

  const interactions = (userId: string) => ({
    value: ["userPrompt", "aiResponse"].flatMap((interactionType) =>
      [1, 2].map((n) => ({
        id: `${userId}-${interactionType}-${n}`,
        interactionType,
        createdDateTime: `2026-03-10T11:0${n}:00Z`,
        appClass: "Word",
        sessionId: `session-${userId}`,
        body: { contentType: "text", content: `${PHRASE} ${n}` },
        attachments: [{ name: PHRASE, content: PHRASE }],
        contexts: [{ displayName: PHRASE }],
        mentions: [{ mentionText: PHRASE }],
      })),
    ),
  });

  const fetchMicrosoft = async (url: string): Promise<Response> => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.includes("/transitiveMembers")) {
      return (
        refuseGroup() ??
        json({ value: PEOPLE.map((id) => ({ "@odata.type": "#microsoft.graph.user", id })) })
      );
    }
    const [, userId] = /\/users\/([0-9a-f-]{36})/.exec(pathname) as RegExpExecArray;
    if (pathname.includes("/interactionHistory/")) {
      // The first run covers people from its own time on, so it finds nothing.
      const [, from, to] = /gt (\S+) and createdDateTime lt (\S+)/.exec(
        searchParams.get("$filter") ?? "",
      ) as RegExpExecArray;
      const value = interactions(userId).value.filter(
        ({ createdDateTime: at }) =>
          Date.parse(at) > Date.parse(from) && Date.parse(at) < Date.parse(to),
      );
      return refuse(userId) ?? json({ value });
    }
    return (
      refuseName() ?? json({ displayName: "Sample Person", mail: "sample.person@contoso.test" })
    );
  };

  const run = (started?: Parameters<typeof runSync>[2]) =>
    runSync(
      org,
      {
        graph: createGraphClient(org, TENANT, {
          fetch: fetchMicrosoft,
          sleep: async () => undefined,
          getToken: async () => tokenWith(roles),
        }),
        now: clock.now,
      },
      started,
    );

  /** A model answer, with the phrase wherever a model could put it. */
  const says = (text: string) => ({
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
    warnings: [],
  });
  const flagsAll = () =>
    says(
      JSON.stringify({
        note: PHRASE,
        answers: [1, 2].map((position) => ({
          position,
          purpose_id: purpose,
          clear: true,
          about_real_people: "yes",
          reason: "states_purpose",
          explanation: PHRASE,
        })),
      }),
    );
  const providerError = (statusCode = 400) =>
    new APICallError({
      message: `Content refused: ${PHRASE}`,
      url: "https://provider.test",
      requestBodyValues: { prompt: PHRASE },
      statusCode,
      responseBody: JSON.stringify({ error: { message: `Refused: ${PHRASE}` } }),
      isRetryable: false,
    });

  /** The tables of the schema with a row that holds one of these texts anywhere. */
  async function tablesWith(...texts: string[]): Promise<string[]> {
    const tables = await rows(
      `SELECT table_name AS name FROM information_schema.tables
        WHERE table_schema = 'verifywise' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    expect(tables.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const { name } of tables) {
      const [{ n }] = await rows(
        `SELECT count(*)::int AS n FROM verifywise."${name}" t
          WHERE EXISTS (SELECT 1 FROM unnest(ARRAY[:texts]) AS x(text)
                         WHERE position(lower(x.text) IN lower(t::text)) > 0)`,
        { texts },
      );
      if (n > 0) found.push(name);
    }
    return found;
  }

  /** Everything that was logged, printed or sent to Redis, with hidden properties of errors. */
  const said = () =>
    inspect(
      [
        mockLogged,
        redisCommands,
        ...CONSOLE_METHODS.map((method) => (console[method] as jest.Mock).mock.calls),
        (process.stdout.write as jest.Mock).mock.calls,
        (process.stderr.write as jest.Mock).mock.calls,
        (process.emitWarning as unknown as jest.Mock).mock.calls,
      ],
      { depth: Infinity, showHidden: true, maxArrayLength: null, maxStringLength: null },
    );

  async function expectNoLeak(): Promise<void> {
    // Names of teams and uses are stored, but no log line may hold one.
    for (const text of [PHRASE, TEAM, USE]) expect(said()).not.toContain(text);
    expect(await tablesWith(PHRASE)).toEqual([]);
    // Also not behind the encryption, where the search above cannot look.
    const encrypted = [
      ...(await rows(`SELECT user_id_encrypted AS a, name_encrypted AS b, email_encrypted AS c
                        FROM copilot_usage_people`)),
      ...(await rows(`SELECT interaction_id_encrypted AS a FROM copilot_usage_occurrences`)),
    ].flatMap((row) => Object.values(row).filter(Boolean));
    expect(encrypted.map((value) => decrypt(value)).join()).not.toContain(PHRASE);
    // Microsoft's ids of people are stored only encrypted or as a hash.
    expect(await tablesWith(...PEOPLE)).toEqual([]);
    for (const id of PEOPLE) expect(said()).not.toContain(id);
  }

  beforeAll(() => {
    setCopilotEnvironment();
    registerAllSyncProviders();
  });

  beforeEach(async () => {
    ({ org, purpose } = await seedReadyOrganization());
    clock = new Clock();
    roles = [...ROLES, "User.ReadBasic.All"];
    refuse = () => undefined;
    refuseGroup = () => undefined;
    refuseName = () => undefined;
    await exec(`UPDATE copilot_usage_teams SET name = :name`, { name: TEAM });
    await exec(`UPDATE copilot_usage_purposes SET name = :name`, { name: USE });
    redisCommands = [];
    mockProvider.mockReset().mockImplementation(async () => flagsAll());
    for (const method of CONSOLE_METHODS) jest.spyOn(console, method).mockImplementation();
    jest.spyOn(process, "emitWarning").mockImplementation();
    // Passed on, because Jest's own reporter writes there too.
    jest.spyOn(process.stdout, "write");
    jest.spyOn(process.stderr, "write");
    const send = IORedis.prototype.sendCommand;
    jest.spyOn(IORedis.prototype, "sendCommand").mockImplementation(function (
      this: IORedis,
      ...args: any[]
    ) {
      redisCommands.push([args[0].name, args[0].args]);
      return (send as any).apply(this, args);
    } as any);

    expect(await run()).toMatchObject({ status: "completed", code: null });
    mockLogged.length = 0;
    clock.set("2026-03-10T12:00:00Z");
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await cleanupDatabase();
    redisClient.disconnect();
  });

  it("sees the phrase in a table, a log line, the console and a Redis command", async () => {
    expect(await tablesWith(PHRASE)).toEqual([]);
    await exec(`UPDATE extension_sync_runs SET message = :text`, { text: `x ${PHRASE}` });
    expect(await tablesWith(PHRASE)).toEqual(["extension_sync_runs"]);
    expect(said()).not.toContain(PHRASE);
    (logger as any).anything(new Error(PHRASE));
    expect(said()).toContain(PHRASE);
    mockLogged.length = 0;
    void redisClient.echo(PHRASE).catch(() => undefined);
    expect(said()).toContain(PHRASE);
    redisCommands.length = 0;
    console.warn(PHRASE);
    expect(said()).toContain(PHRASE);
  });

  it("keeps it out when everything works and every prompt is flagged", async () => {
    expect(await run()).toMatchObject({
      status: "completed",
      code: null,
      counts: { prompts_read: 12, prompts_checked: 12, prompts_not_checked: 0 },
    });
    const occurrences = await rows(`SELECT * FROM copilot_usage_occurrences`);
    expect(occurrences).toHaveLength(12);
    expect(JSON.stringify(mockProvider.mock.calls)).toContain(PHRASE);
    expect((await rows(`SELECT name_encrypted FROM copilot_usage_people`))[0]).toEqual({
      name_encrypted: expect.any(String),
    });
    await expectNoLeak();
  });

  it.each([
    ["works", async () => flagsAll()],
    ["refuses it", () => Promise.reject(providerError())],
    ["is busy", () => Promise.reject(providerError(429))],
  ])("keeps the text of earlier prompts out when the model %s", async (_name, provider) => {
    mockProvider.mockImplementation(provider);
    // As if everybody had been covered only after their prompts.
    await exec(`UPDATE copilot_usage_connections SET earlier_days = 30`);
    await exec(
      `UPDATE copilot_usage_people
          SET covered_since = :at, watermark = :at, earlier_before = :at`,
      { at: "2026-03-10T11:30:00Z" },
    );
    clock.set("2026-03-11T12:00:00Z");
    expect(await run()).toMatchObject({ status: "completed", code: null });
    expect(JSON.stringify(mockProvider.mock.calls)).toContain(PHRASE);
    await expectNoLeak();
  });

  const modelFailures: Array<[string, () => unknown]> = [
    ["a provider error", () => Promise.reject(providerError())],
    ["something thrown that is not an error", () => Promise.reject(PHRASE)],
    ["an answer that is not JSON", async () => says(PHRASE)],
    ["an answer of the wrong shape", async () => says(`{"answers":"${PHRASE}"}`)],
  ];
  it.each(modelFailures)("keeps it out with %s at every call", async (_name, provider) => {
    mockProvider.mockImplementation(provider);
    const row = await run();
    expect(row).toMatchObject({ status: "failed", code: "model_unavailable" });
    expect(row.message).toMatch(/^The language model did not answer/);
    await expectNoLeak();
  });

  it("keeps it out when some calls fail and the steps are saved as not checked", async () => {
    let calls = 0;
    mockProvider.mockImplementation(async () => {
      calls += 1;
      if (calls <= 4) throw providerError();
      return flagsAll();
    });
    const row = await run();
    expect(row).toMatchObject({ status: "completed", counts: { prompts_read: 12 } });
    expect(row.counts.prompts_not_checked).toBeGreaterThan(0);
    await expectNoLeak();
  });

  it.each([
    [403, "completed", null],
    [404, "completed", null],
    [400, "failed", "microsoft_error"],
    [401, "failed", "microsoft_error"],
    [429, "failed", "microsoft_unavailable"],
    [500, "failed", "microsoft_unavailable"],
  ])("keeps it out when Microsoft answers %i about everybody", async (status, ended, code) => {
    refuse = () => refusal(status);
    expect(await run()).toMatchObject({ status: ended, code });
    await expectNoLeak();
  });

  it.each([400, 401, 403, 404, 500])(
    "keeps it out when Microsoft answers %i about a name",
    async (status) => {
      const asked = jest.fn(() => refusal(status));
      refuseName = asked;
      expect(await run()).toMatchObject({ status: "completed", code: null });
      expect(asked).toHaveBeenCalled();
      expect(await rows(`SELECT id FROM copilot_usage_occurrences`)).toHaveLength(12);
      await expectNoLeak();
    },
  );

  it("keeps it out when Microsoft's answer is not JSON or links elsewhere", async () => {
    refuse = (id) =>
      id === PEOPLE[0]
        ? new Response(`<html>${PHRASE}</html>`)
        : id === PEOPLE[1]
          ? json({ value: [], "@odata.nextLink": `https://elsewhere.test/${PHRASE}` })
          : undefined;
    expect(await run()).toMatchObject({ status: "completed", code: null });
    const results = await rows(`SELECT last_result FROM copilot_usage_people ORDER BY last_result`);
    expect(results.map(({ last_result }) => last_result)).toEqual([
      "failed",
      "failed",
      ...Array(4).fill("read"),
    ]);
    await expectNoLeak();
  });

  it("keeps it out when consent was withdrawn or a group cannot be read", async () => {
    refuseGroup = () => refusal(500);
    expect(await run()).toMatchObject({ status: "failed", code: "microsoft_unavailable" });
    refuseGroup = () => refusal(404);
    expect(await run()).toMatchObject({ status: "completed", code: "group_not_found" });
    roles = ROLES;
    expect(await run()).toMatchObject({ status: "failed", code: "consent_withdrawn" });
    await expectNoLeak();
  });

  it.each([
    ["a step", () => jest.spyOn(saving, "saveStep")],
    ["the statistics", () => jest.spyOn(statistics, "setPeopleStats")],
  ])("keeps it out when saving %s fails with an error that quotes it", async (_name, spy) => {
    const error = Object.assign(new Error(`insert failed: ${PHRASE}`), {
      code: PHRASE,
      sql: `INSERT INTO x VALUES ('${PHRASE}')`,
      parent: { code: "XX000", detail: PHRASE },
    });
    (spy() as jest.SpyInstance).mockRejectedValue(error);
    expect(await run()).toMatchObject({ status: "failed" });
    await expectNoLeak();
    const [row] = await rows(`SELECT code, message FROM extension_sync_runs ORDER BY id DESC`);
    expect(row).toEqual({
      code: "unexpected",
      message: "The sync stopped because of an unexpected error",
    });
  });

  it("keeps it out when the run stops in the middle of a model call", async () => {
    const deadline = new AbortController();
    const late: Array<(error: unknown) => void> = [];
    mockProvider.mockImplementation(() => {
      setImmediate(() => deadline.abort(new Error(PHRASE)));
      return new Promise((_, reject) => late.push(reject));
    });
    const row: Row = await run((ctx) =>
      Object.defineProperty(ctx, "signal", { value: deadline.signal }),
    );
    expect(row).toMatchObject({ status: "completed", code: "time_limit" });
    // The calls under way end after the run.
    for (const reject of late) reject(providerError());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(late.length).toBeGreaterThan(0);
    await expectNoLeak();
  });

  it("keeps it out when the claim is lost", async () => {
    mockProvider.mockImplementation(async () => {
      await exec(`UPDATE extension_sync_runs SET status = 'abandoned', completed_at = now()
                   WHERE status = 'started'`);
      return flagsAll();
    });
    expect(await run()).toMatchObject({ status: "abandoned" });
    expect(await rows(`SELECT id FROM copilot_usage_occurrences`)).toEqual([]);
    await expectNoLeak();
  });
});
