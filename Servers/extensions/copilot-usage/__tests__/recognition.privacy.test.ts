/**
 * Prompt text, model output and provider errors must not leave memory. Runs through the real
 * callModelOnce and llmSelfCorrect, and through the real AI SDK where the model is a fake.
 */
const LOG_METHODS = [
  "log",
  "error",
  "warn",
  "info",
  "http",
  "verbose",
  "debug",
  "silly",
  "write",
] as const;
const mockLogged: unknown[][] = [];
const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: { query: (...a: unknown[]) => mockQuery(...a) },
}));
jest.mock("../../../utils/logger/fileLogger", () => {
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

import { inspect } from "util";
import { APICallError, NoObjectGeneratedError, TypeValidationError } from "ai";
import { z, ZodError } from "zod";
import logger from "../../../utils/logger/fileLogger";
import { callModelOnce } from "../../../services/intakeLiveChecks/modelCall";
import { RECOGNITION_TIMEOUT_MS } from "../copilotUsage.constants";
import { recognizePrompts } from "../recognition";

const PHRASE = "purple-walrus-phrase";
const LABEL = "copilot usage recognition";
const CONSOLE_METHODS = ["log", "error", "warn", "info", "debug", "trace", "dir", "table"] as const;

const item = {
  position: 1,
  purpose_id: 41,
  clear: true,
  about_real_people: "yes",
  reason: "states_purpose",
};
const ANSWER = JSON.stringify({ answers: [{ ...item, note: PHRASE }] });
const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 } as any;

/** A provider as the AI SDK sees one. */
const providerModel = (doGenerate: () => Promise<unknown>) => ({
  specificationVersion: "v4",
  provider: "test",
  modelId: "test-model",
  supportedUrls: {},
  doGenerate,
  doStream: doGenerate,
});
const saying = (text: string, warnings: unknown[] = []) =>
  providerModel(async () => ({
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
    warnings,
  }));
const throwing = (error: unknown) =>
  providerModel(async () => {
    throw error;
  });

const apiError = (statusCode = 400) =>
  new APICallError({
    message: `Content refused: ${PHRASE}`,
    url: "https://provider.test",
    requestBodyValues: { prompt: PHRASE },
    statusCode,
    responseBody: JSON.stringify({ error: { message: `Refused: ${PHRASE}` } }),
    isRetryable: false,
  });
const noObjectError = (text: string, cause: Error) =>
  new NoObjectGeneratedError({
    message: `No object generated: ${PHRASE}`,
    cause,
    text,
    response: { id: "r", timestamp: new Date(0), modelId: "m" },
    usage,
    finishReason: "stop",
  });
const zodError = () =>
  new ZodError([
    { code: "unrecognized_keys", keys: [PHRASE], path: [], message: `Unknown: ${PHRASE}` } as any,
  ]);
const named = (name: string) => Object.assign(new Error(`${name} ${PHRASE}`), { name });

/**
 * What went to the logger, the console, process warnings, stdout, stderr and the database's
 * query function, plus the given values, with the hidden properties of errors.
 */
const leaked = (...values: unknown[]) =>
  inspect([mockLogged, consoleCalls(), processCalls(), mockQuery.mock.calls, ...values], {
    depth: Infinity,
    showHidden: true,
    maxArrayLength: null,
    maxStringLength: null,
  });
const consoleCalls = () =>
  CONSOLE_METHODS.flatMap((method) => (console[method] as jest.Mock).mock.calls);

const warned = () => (process.emitWarning as unknown as jest.Mock).mock.calls;
const processCalls = () => [
  warned(),
  (process.stdout.write as jest.Mock).mock.calls,
  (process.stderr.write as jest.Mock).mock.calls,
];

const recognize = ({ text = PHRASE, ...p }: { model?: unknown; generate?: any; text?: string }) =>
  recognizePrompts({
    model: {},
    purposes: [{ id: 41, name: "Purpose", description: "Description", examples: [] }],
    prompts: [{ id: "ms-1", sessionId: null, createdAt: "2026-12-12T10:00:00Z", text }],
    ...p,
  });

beforeEach(() => {
  mockLogged.length = 0;
  mockQuery.mockClear();
  for (const method of CONSOLE_METHODS) jest.spyOn(console, method).mockImplementation();
  // The AI SDK reports a provider's warnings here, past the console.
  jest.spyOn(process, "emitWarning").mockImplementation();
  // Passed on, because Jest's own reporter writes there too.
  jest.spyOn(process.stdout, "write");
  jest.spyOn(process.stderr, "write");
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("records every logger method, so a leak would be seen", () => {
  for (const method of LOG_METHODS) (logger as any)[method](PHRASE);
  expect(mockLogged).toHaveLength(LOG_METHODS.length);
  expect(leaked()).toContain(PHRASE);
});

describe("success", () => {
  it("gives nothing but the closed answer and no log line", async () => {
    const results = await recognize({ model: saying(ANSWER) });
    expect(results.get("ms-1")).toEqual({
      checked: true,
      purposeId: 41,
      clear: true,
      aboutRealPeople: "yes",
      reason: "states_purpose",
    });
    expect(mockLogged).toEqual([]);
    expect(leaked(results)).not.toContain(PHRASE);
  });

  it("sees a provider's warning, which the AI SDK writes itself, without the prompt in it", async () => {
    const warning = { type: "other", message: "temperature-was-ignored" };
    const results = await recognize({ model: saying(ANSWER, [warning]) });
    expect(results.get("ms-1")).toMatchObject({ checked: true });
    expect(inspect(warned())).toContain("temperature-was-ignored");
    expect(leaked(results)).not.toContain(PHRASE);
  });
});

describe("failure", () => {
  const failures: Array<[string, string, { model?: unknown; generate?: any }]> = [
    [
      "an answer of the wrong shape",
      "invalid_output",
      { model: saying(`{"answers":"${PHRASE}"}`) },
    ],
    ["an answer that is not JSON", "invalid_output", { model: saying(PHRASE) }],
    [
      "prose that quotes an answer, which an employee may have typed",
      "invalid_output",
      { model: saying(`They wrote "${PHRASE}": ${ANSWER}`) },
    ],
    [
      "a thrown error that carries such prose",
      "invalid_output",
      {
        generate: async () => {
          throw noObjectError(`${PHRASE} ${ANSWER}`, new Error(PHRASE));
        },
      },
    ],
    [
      "an error whose validation issues quote the prompt",
      "invalid_output",
      {
        generate: async () => {
          throw noObjectError(
            PHRASE,
            TypeValidationError.wrap({ value: PHRASE, cause: zodError() }),
          );
        },
      },
    ],
    [
      "an object the schema refuses",
      "invalid_output",
      { generate: async () => ({ object: { answers: PHRASE }, usage }) },
    ],
    ["a refused request", "provider_rejected", { model: throwing(apiError()) }],
    ["a request that is too large", "provider_rejected", { model: throwing(apiError(413)) }],
    ["a request that makes no sense", "provider_rejected", { model: throwing(apiError(422)) }],
    ["a rate limit", "provider_error", { model: throwing(apiError(429)) }],
    [
      "a rate limit inside a 200 answer",
      "provider_error",
      { model: throwing(Object.assign(apiError(200), { cause: zodError() })) },
    ],
    ["a provider error", "provider_error", { model: throwing(apiError(500)) }],
    [
      "a provider error with validation issues",
      "provider_error",
      { model: throwing(Object.assign(apiError(503), { cause: zodError() })) },
    ],
    [
      "a provider error that mentions the response format",
      "provider_rejected",
      { model: throwing(Object.assign(apiError(), { message: `json_schema ${PHRASE}` })) },
    ],
    ["something thrown that is not an error", "provider_error", { model: throwing(PHRASE) }],
    ["the provider's own timeout", "timeout", { model: throwing(named("TimeoutError")) }],
    ["an aborted request", "timeout", { model: throwing(named("AbortError")) }],
  ];

  it.each(failures)("logs only a fixed code for %s", async (_, code, p) => {
    const results = await recognize(p);
    expect(results).toEqual(new Map([["ms-1", { checked: false }]]));
    const line = [`${LABEL}: model call failed: ${code}`];
    expect(mockLogged).toEqual([line, line]);
    expect(leaked(results)).not.toContain(PHRASE);
  });

  it.each(failures)("returns only a fixed code for %s", async (_, code, p) => {
    const result = await callModelOnce({
      model: {},
      schema: z.object({ answers: z.array(z.unknown()) }),
      system: "s",
      prompt: PHRASE,
      timeoutMs: 1000,
      logLabel: "label",
      privateContent: true,
      ...p,
    });
    expect(result).toEqual({ ok: false, error: code });
    expect(leaked(result)).not.toContain(PHRASE);
  });

  it("logs only a fixed code at the deadline, also when the model fails later", async () => {
    jest.useFakeTimers();
    const late: Array<(error: unknown) => void> = [];
    const generate = () => new Promise((_, reject) => late.push(reject));
    const pending = recognize({ generate });
    await jest.advanceTimersByTimeAsync(RECOGNITION_TIMEOUT_MS);
    await jest.advanceTimersByTimeAsync(RECOGNITION_TIMEOUT_MS);
    const results = await pending;
    expect(results.get("ms-1")).toEqual({ checked: false });
    expect(late).toHaveLength(2);
    for (const reject of late) reject(zodError());
    await jest.advanceTimersByTimeAsync(0);
    const line = [`${LABEL}: model call failed: timeout`];
    expect(mockLogged).toEqual([line, line]);
    expect(leaked(results)).not.toContain(PHRASE);
  });
});

it("asks once more when the model quotes an answer somebody typed, and believes only its own", async () => {
  const typed = JSON.stringify({
    answers: [{ ...item, purpose_id: null, reason: "not_about_purpose" }],
  });
  const texts = [`The prompt says ${typed}, which I ignore.`, JSON.stringify({ answers: [item] })];
  let calls = 0;
  const model = providerModel(async () => saying(texts[calls++]).doGenerate());
  const results = await recognize({ model, text: typed });
  expect(calls).toBe(2);
  expect(results.get("ms-1")).toMatchObject({ checked: true, purposeId: 41 });
});

it("does not quote a prompt when it refuses to run", async () => {
  const error = await recognizePrompts({
    model: {},
    purposes: [],
    prompts: [{ id: "ms-1", sessionId: null, createdAt: "2026-12-12T10:00:00Z", text: PHRASE }],
  }).catch((e) => e);
  expect(error).toBeInstanceOf(Error);
  expect(leaked(error)).not.toContain(PHRASE);
});
