import { EventEmitter } from "node:events";

const openConnection = jest.fn();
const mockAdd = jest.fn();
jest.mock("bullmq", () => ({
  Queue: class {
    add = mockAdd;
    on = jest.fn();
    waitUntilReady = jest.fn().mockResolvedValue(undefined);
    close = jest.fn().mockResolvedValue(undefined);
  },
}));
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

  it("logs a later outage too when the connection was never lost", async () => {
    (logger.error as jest.Mock).mockClear();
    const client = Object.assign(new EventEmitter(), { disconnect: jest.fn() });
    openConnection.mockImplementation(() => client);
    const nudge = async (result: "added" | "timed out") => {
      if (result === "added") mockAdd.mockResolvedValueOnce({});
      else mockAdd.mockRejectedValueOnce(new Error("Command timed out"));
      nudgeWebhookDelivery(1);
      await new Promise((resolve) => setImmediate(resolve));
    };
    await nudge("added");
    client.emit("ready");

    await nudge("timed out");
    await nudge("timed out");
    expect(logger.error).toHaveBeenCalledTimes(1);

    await nudge("added");
    await nudge("timed out");
    expect(logger.error).toHaveBeenCalledTimes(2);
    await closeWebhookQueue();
  });
});
