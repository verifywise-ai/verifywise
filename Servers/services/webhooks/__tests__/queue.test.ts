const openConnection = jest.fn();
jest.mock("ioredis", () => ({
  __esModule: true,
  default: jest.fn((...args: unknown[]) => openConnection(...args)),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import logger from "../../../utils/logger/fileLogger";
import { closeWebhookQueue, nudgeWebhookDelivery } from "../queue";

// The behavior against a real Redis is in tests/integration/webhookDelivery.test.ts.
describe("the webhook queue", () => {
  it("opens no connection until it is used", async () => {
    await closeWebhookQueue();
    expect(openConnection).not.toHaveBeenCalled();
  });

  it("does not throw when the connection cannot be opened", () => {
    openConnection.mockImplementation(() => {
      throw new Error("bad address");
    });
    expect(nudgeWebhookDelivery(1)).toBeUndefined();
    expect(openConnection).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
