import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const on = jest.fn<(...args: unknown[]) => Promise<boolean>>();
const append = jest.fn<(...args: unknown[]) => Promise<void>>();
const save = jest.fn<(...args: unknown[]) => Promise<void>>();
const cancel = jest.fn<(...args: unknown[]) => Promise<void>>();
const restartFailing = jest.fn<(...args: unknown[]) => Promise<void>>();
const fanOut = jest.fn<(...args: unknown[]) => Promise<void>>();

const tx = { id: "own" };
const inTransaction = (_organizationId: number, work: (transaction: unknown) => unknown) =>
  work(tx);
jest.mock("../../../utils/rlsScope.utils", () => ({
  withOrganizationScope: inTransaction,
  withDeadlockRetry: inTransaction,
}));
jest.mock("../../../utils/webhookSwitch.utils", () => ({
  areWebhooksOn: (...args: unknown[]) => on(...args),
}));
jest.mock("../../../utils/featureSettings.utils", () => ({
  lockFeatureSettings: async () => {},
  updateFeatureSettingsQuery: (...args: unknown[]) => save(...args),
}));
jest.mock("../../../utils/webhookEndpoint.utils", () => ({
  lockAllWebhookEndpoints: async () => {},
  restartFailingPeriods: (...args: unknown[]) => restartFailing(...args),
}));
jest.mock("../../../utils/webhookDelivery.utils", () => ({
  cancelPendingDeliveries: (...args: unknown[]) => cancel(...args),
  fanOutWebhookEvents: (...args: unknown[]) => fanOut(...args),
}));
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => append(...args),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
}));

import logger from "../../../utils/logger/fileLogger";
import { saveSettings } from "../webhookSettings.service";

const ADMIN = { organizationId: 7, userId: 5 } as Parameters<typeof saveSettings>[0];

beforeEach(() => {
  jest.clearAllMocks();
  on.mockResolvedValue(false);
  for (const mock of [append, save, cancel, fanOut]) mock.mockResolvedValue(undefined);
});

describe("turning webhooks on or off for an organization", () => {
  it("is saved with who did it, for the own organization only", async () => {
    await expect(saveSettings(ADMIN, { enabled: true })).resolves.toEqual({ enabled: true });
    expect(save).toHaveBeenCalledWith(7, { webhooks_enabled: true, updated_by: 5 }, tx);
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 7, userId: 5, newValue: "true" }),
    );
  });

  it("stays when the audit ledger can't record it, which is logged", async () => {
    append.mockRejectedValue(new Error("no ledger"));
    await expect(saveSettings(ADMIN, { enabled: true })).resolves.toEqual({ enabled: true });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("is not recorded when it could not be saved", async () => {
    on.mockResolvedValue(true);
    cancel.mockRejectedValue(new Error("connection lost"));
    await expect(saveSettings(ADMIN, { enabled: false })).rejects.toThrow("connection lost");
    expect(append).not.toHaveBeenCalled();
  });

  it("does nothing when nothing changes", async () => {
    await expect(saveSettings(ADMIN, { enabled: false })).resolves.toEqual({ enabled: false });
    for (const mock of [fanOut, save, cancel, append]) expect(mock).not.toHaveBeenCalled();
  });

  it("refuses anything but true or false before it reads", async () => {
    await expect(saveSettings(ADMIN, { enabled: "true" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(on).not.toHaveBeenCalled();
  });
});
