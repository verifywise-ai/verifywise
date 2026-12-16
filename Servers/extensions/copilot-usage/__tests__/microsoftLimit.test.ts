const mockFetch = jest.fn();
jest.mock("../../../utils/safeOutboundUrl", () => ({
  safeFetch: (...args: unknown[]) => mockFetch(...args),
  UnsafeOutboundUrlError: class extends Error {},
}));

import { MICROSOFT_INTERACTIVE_LIMIT_MS } from "../copilotUsage.constants";
import { createGraphClient } from "../graphClient";
import { MicrosoftAuthError } from "../microsoftAuth";
import { withinMicrosoftLimit } from "../microsoftLimit";

const TENANT = "11111111-2222-3333-4444-555555555555";
const GROUP = "22222222-2222-3333-4444-555555555555";
const NEXT = `https://graph.microsoft.com/v1.0/groups/${GROUP}/transitiveMembers?p=1`;

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => ({
  ok: status === 200,
  status,
  headers: { get: (name: string) => headers[name] ?? null },
  json: async () => body,
  body: { cancel: async () => undefined },
});
const never = () => new Promise<never>(() => undefined);

/** What the promise did so far, without waiting for it. */
function watch(promise: Promise<unknown>) {
  const seen: { error?: unknown; settled: boolean } = { settled: false };
  promise.then(
    () => (seen.settled = true),
    (error) => Object.assign(seen, { settled: true, error }),
  );
  return seen;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockFetch.mockReset();
});
afterEach(() => jest.useRealTimers());

/** Settles at the limit, not before, as an outage, with no timer left. */
async function expectLimit(promise: Promise<unknown>) {
  const seen = watch(promise);
  await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS - 1);
  expect(seen.settled).toBe(false);
  await jest.advanceTimersByTimeAsync(1);
  expect(seen.error).toBeInstanceOf(MicrosoftAuthError);
  expect(seen.error).toMatchObject({ code: "unavailable" });
  expect(jest.getTimerCount()).toBe(0);
}

describe("withinMicrosoftLimit", () => {
  it("is 30 seconds", () => expect(MICROSOFT_INTERACTIVE_LIMIT_MS).toBe(30_000));

  it("ends a call that cannot be aborted", () => expectLimit(withinMicrosoftLimit(never)));

  it("passes an answer and a failure on, and leaves no timer", async () => {
    await expect(withinMicrosoftLimit(async () => "answer")).resolves.toBe("answer");
    const refused = new MicrosoftAuthError("not_admin");
    await expect(withinMicrosoftLimit(() => Promise.reject(refused))).rejects.toBe(refused);
    const thrown = () => {
      throw refused;
    };
    await expect(withinMicrosoftLimit(thrown)).rejects.toBe(refused);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("handles a rejection that comes after the limit", async () => {
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    try {
      let rejectLate!: (error: unknown) => void;
      const late = new Promise((_resolve, reject) => (rejectLate = reject));
      await expectLimit(withinMicrosoftLimit(() => late));
      rejectLate(new Error("late"));
      jest.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

describe("a Graph call within the limit", () => {
  const client = (getToken: () => Promise<string> = async () => "token") =>
    createGraphClient(1, TENANT, { getToken });
  const members = () => withinMicrosoftLimit((signal) => client().getGroupMembers(GROUP, signal));

  it("ends while it waits to retry", async () => {
    mockFetch.mockResolvedValue(json(429, {}, { "Retry-After": "60" }));
    await expectLimit(members());
    await jest.advanceTimersByTimeAsync(120_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("ends between pages that each answer in time", async () => {
    mockFetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 7_000));
      return json(200, { value: [], "@odata.nextLink": NEXT });
    });
    const seen = watch(members());
    await jest.advanceTimersByTimeAsync(MICROSOFT_INTERACTIVE_LIMIT_MS);
    expect(seen.error).toMatchObject({ code: "unavailable" });
    await jest.advanceTimersByTimeAsync(120_000);
    // Sent at 0, 7, 14, 21 and 28 seconds.
    expect(mockFetch).toHaveBeenCalledTimes(5);
  });

  it("ends the access check's token call", async () => {
    const getToken = jest.fn(never);
    await expectLimit(withinMicrosoftLimit((signal) => client(getToken).checkAccess(signal)));
    await jest.advanceTimersByTimeAsync(120_000);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("is not limited in the client itself", async () => {
    mockFetch.mockResolvedValueOnce(json(429, {}, { "Retry-After": "60" }));
    mockFetch.mockResolvedValueOnce(json(200, { value: [] }));
    const call = client().getGroupMembers(GROUP);
    await jest.advanceTimersByTimeAsync(60_000);
    await expect(call).resolves.toEqual([]);
  });
});
