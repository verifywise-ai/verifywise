import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../auditLedger.utils", () => ({
  appendToAuditLedger: jest.fn(),
}));
jest.mock("../rlsScope.utils", () => ({
  inOrganizationQueryScope: jest.fn((_organizationId: number, work: () => unknown) => work()),
}));
jest.mock("../logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import { appendToAuditLedger } from "../auditLedger.utils";
import logger from "../logger/fileLogger";
import { inOrganizationQueryScope } from "../rlsScope.utils";
import {
  notificationErrorText,
  pendingLedgerQueueCount,
  recordNotificationSent,
} from "../notificationAudit.utils";

const append = appendToAuditLedger as unknown as jest.Mock<(...a: any[]) => Promise<any>>;

const base = {
  organizationId: 3,
  channel: "email" as const,
  recipient: "a@b.co",
  subject: "Task assigned",
  ok: true,
};

describe("recordNotificationSent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    append.mockResolvedValue(true);
  });

  it("appends a notification entry", async () => {
    await recordNotificationSent({ ...base, entityType: "task", entityId: 12 });
    expect(append).toHaveBeenCalledWith({
      organizationId: 3,
      entryType: "notification",
      userId: null,
      eventType: "email",
      action: "sent",
      entityType: "task",
      entityId: 12,
      description: "Email to a@b.co: Task assigned",
    });
  });

  it("records failures with the error", async () => {
    await recordNotificationSent({ ...base, ok: false, error: "SMTP 550" });
    const arg = append.mock.calls[0][0];
    expect(arg.action).toBe("failed");
    expect(arg.description).toBe("Email to a@b.co: Task assigned (failed: SMTP 550)");
  });

  it("uses the channel labels", async () => {
    await recordNotificationSent({ ...base, channel: "in_app" });
    await recordNotificationSent({ ...base, channel: "slack" });
    await recordNotificationSent({ ...base, channel: "teams" });
    const d = append.mock.calls.map((c) => c[0].description);
    expect(d[0]).toMatch(/^In-app notification to /);
    expect(d[1]).toMatch(/^Slack message to /);
    expect(d[2]).toMatch(/^Teams message to /);
  });

  it("does nothing when the ledger is off", async () => {
    append.mockResolvedValue(false);
    await expect(recordNotificationSent(base)).resolves.toBeUndefined();
  });

  it("never throws when the ledger write fails", async () => {
    append.mockRejectedValue(new Error("db down"));
    await expect(recordNotificationSent(base)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalled();
  });

  it("skips without an organization", async () => {
    await recordNotificationSent({ ...base, organizationId: 0 });
    expect(append).not.toHaveBeenCalled();
  });

  it("trims long subjects to 200 characters", async () => {
    await recordNotificationSent({ ...base, subject: "x".repeat(500) });
    expect(append.mock.calls[0][0].description).toBe(`Email to a@b.co: ${"x".repeat(200)}`);
  });

  it("trims long errors to 200 characters", async () => {
    await recordNotificationSent({ ...base, ok: false, error: "e".repeat(500) });
    expect(append.mock.calls[0][0].description).toBe(
      `Email to a@b.co: Task assigned (failed: ${"e".repeat(200)})`,
    );
  });

  it("appends inside a query scope bound to the input's organization", async () => {
    const scope = inOrganizationQueryScope as unknown as jest.Mock;
    scope.mockImplementationOnce((_organizationId: any, work: any) => {
      expect(append).not.toHaveBeenCalled();
      return work();
    });
    await recordNotificationSent({ ...base, organizationId: 42 });
    expect(scope).toHaveBeenCalledTimes(1);
    expect(scope.mock.calls[0][0]).toBe(42);
    expect(append).toHaveBeenCalledTimes(1);
    expect(append.mock.calls[0][0].organizationId).toBe(42);
  });
});

describe("recordNotificationSent per-organization queue", () => {
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const trackInFlight = () => {
    const state = { inFlight: 0, max: 0, order: [] as string[] };
    append.mockImplementation(async (arg: any) => {
      state.inFlight += 1;
      state.max = Math.max(state.max, state.inFlight);
      await tick();
      state.order.push(`${arg.organizationId}:${arg.description}`);
      state.inFlight -= 1;
      return true;
    });
    return state;
  };

  it("runs one organization's appends one at a time, in call order", async () => {
    const state = trackInFlight();
    const calls = Array.from({ length: 30 }, (_, i) =>
      recordNotificationSent({ ...base, subject: `s${i}` }),
    );
    await Promise.all(calls);
    expect(state.max).toBe(1);
    expect(append).toHaveBeenCalledTimes(30);
    expect(state.order).toEqual(Array.from({ length: 30 }, (_, i) => `3:Email to a@b.co: s${i}`));
  });

  it("lets different organizations append concurrently", async () => {
    const state = trackInFlight();
    await Promise.all([
      recordNotificationSent({ ...base, organizationId: 1 }),
      recordNotificationSent({ ...base, organizationId: 2 }),
      recordNotificationSent({ ...base, organizationId: 1 }),
      recordNotificationSent({ ...base, organizationId: 2 }),
    ]);
    expect(state.max).toBe(2);
    expect(append).toHaveBeenCalledTimes(4);
  });

  it("keeps the queue going after an append rejects", async () => {
    append.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(true);
    const results = await Promise.all([
      recordNotificationSent({ ...base, subject: "first" }),
      recordNotificationSent({ ...base, subject: "second" }),
      recordNotificationSent({ ...base, subject: "third" }),
    ]);
    expect(results).toEqual([undefined, undefined, undefined]);
    expect(append).toHaveBeenCalledTimes(3);
    expect(append.mock.calls.map((c) => c[0].description)).toEqual([
      "Email to a@b.co: first",
      "Email to a@b.co: second",
      "Email to a@b.co: third",
    ]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("forgets an organization once its queue drains", async () => {
    append.mockResolvedValue(true);
    const pending = [
      recordNotificationSent({ ...base, organizationId: 8 }),
      recordNotificationSent({ ...base, organizationId: 9 }),
    ];
    expect(pendingLedgerQueueCount()).toBe(2);
    await Promise.all(pending);
    await tick();
    expect(pendingLedgerQueueCount()).toBe(0);
  });
});

describe("notificationErrorText", () => {
  it("replaces URLs without swallowing a closing bracket", () => {
    expect(notificationErrorText(new Error("failed (https://x.example/a?b=c)"))).toBe(
      "failed ([url])",
    );
    expect(notificationErrorText(new Error("failed [https://x.example/a]"))).toBe("failed [[url]]");
  });
});
