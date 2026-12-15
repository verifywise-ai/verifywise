jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import { z, ZodError } from "zod";
import logger from "../../../utils/logger/fileLogger";
import { callModelOnce } from "../modelCall";

const call = (generate: any, extra: { privateContent?: boolean; timeoutMs?: number } = {}) =>
  callModelOnce({
    model: {},
    schema: z.object({ a: z.number() }),
    system: "s",
    prompt: "p",
    timeoutMs: 1000,
    logLabel: "label",
    generate,
    ...extra,
  });
const failing = (error: unknown) => async () => {
  throw error;
};
const lines = () => (logger.warn as jest.Mock).mock.calls;

beforeEach(() => jest.clearAllMocks());

// What privateContent itself guarantees is pinned in copilot-usage's recognition.privacy test.
describe("callModelOnce without privateContent", () => {
  it("returns and logs the error's own message", async () => {
    await expect(call(failing(new Error("provider says no")))).resolves.toEqual({
      ok: false,
      error: "provider says no",
    });
    expect(lines()).toEqual([["label: model call failed: provider says no"]]);
  });

  it("names a schema mismatch and the deadline in words", async () => {
    await expect(call(async () => ({ object: { a: "x" } }))).resolves.toEqual({
      ok: false,
      error: "Model output did not match the schema",
    });
    await expect(call(() => new Promise(() => undefined), { timeoutMs: 5 })).resolves.toEqual({
      ok: false,
      error: "Timed out waiting for the model",
    });
    expect(lines()).toEqual([
      ["label: model output did not match the schema"],
      ["label: model call failed: Timed out waiting for the model"],
    ]);
  });

  it("leaves the helper's own log lines on", async () => {
    await call(failing(new ZodError([])));
    expect(lines()[0][0]).toContain("[llmSelfCorrect]");
  });
});

it("returns the data the same way with privateContent", async () => {
  const generate = async () => ({ object: { a: 1 } });
  await expect(call(generate, { privateContent: true })).resolves.toEqual({
    ok: true,
    data: { a: 1 },
  });
  expect(lines()).toEqual([]);
});
