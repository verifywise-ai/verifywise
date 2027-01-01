/**
 * The process that carries out the background jobs: every queue has a worker here, or its jobs wait
 * for ever. A worker that is made and not listed would not be told of errors or shut down.
 */
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

const mockWorker = (name: string) => ({
  name,
  on: jest.fn().mockReturnThis(),
  close: jest.fn().mockResolvedValue(undefined),
});

jest.mock("../../services/slack/slackWorker", () => ({
  createNotificationWorker: jest.fn(() => mockWorker("slack-notifications")),
}));
jest.mock("../../services/automations/automationWorker", () => ({
  createAutomationWorker: jest.fn(() => mockWorker("automation-actions")),
}));
jest.mock("../../services/vendorResearch/worker", () => ({
  createVendorResearchWorker: jest.fn(() => mockWorker("vendor-research")),
}));
jest.mock("../../services/vendorResearch/vrdb/worker", () => ({
  createVrdbWorker: jest.fn(() => mockWorker("vendor-risk-database")),
}));
jest.mock("../../services/webhooks/worker", () => ({
  createWebhookWorker: jest.fn(() => mockWorker("webhooks")),
}));

import { createAutomationWorker } from "../../services/automations/automationWorker";
import { createNotificationWorker } from "../../services/slack/slackWorker";
import { createVrdbWorker } from "../../services/vendorResearch/vrdb/worker";
import { createVendorResearchWorker } from "../../services/vendorResearch/worker";
import { createWebhookWorker } from "../../services/webhooks/worker";

const asMock = (fn: unknown) => fn as jest.Mock;

/** The worker a factory made, with the functions the process called on it. */
const madeBy = (factory: unknown) => asMock(factory).mock.results[0].value;

describe("the worker process", () => {
  let signalHandlers: Record<string, () => Promise<void>>;
  let exit: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    signalHandlers = {};
    // The process must not get the handler of a test, and must not stop.
    jest.spyOn(process, "on").mockImplementation(((event: string, handler: () => Promise<void>) => {
      signalHandlers[event] = handler;
      return process;
    }) as never);
    exit = jest.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    jest.isolateModules(() => {
      require("../worker");
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["notifications", createNotificationWorker],
    ["automations", createAutomationWorker],
    ["vendor research", createVendorResearchWorker],
    ["vendor risk database", createVrdbWorker],
    ["webhook", createWebhookWorker],
  ])("starts the worker of the %s queue, once", (_label, factory) => {
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["notifications", createNotificationWorker],
    ["automations", createAutomationWorker],
    ["vendor research", createVendorResearchWorker],
    ["vendor risk database", createVrdbWorker],
    ["webhook", createWebhookWorker],
  ])("listens for the errors of the %s worker", (_label, factory) => {
    expect(madeBy(factory).on).toHaveBeenCalledWith("error", expect.any(Function));
  });

  // One sync at a time: a list is tens of megabytes, and the syncs share no work.
  it("gives the worker of the vendor risk database one place", () => {
    expect(createVrdbWorker).toHaveBeenCalledWith(1);
  });

  it.each(["SIGINT", "SIGTERM"])(
    "closes every worker once on %s, and then stops",
    async (signal) => {
      let finishRequest = () => {};
      madeBy(createWebhookWorker).close.mockReturnValue(
        new Promise<void>((resolve) => (finishRequest = resolve)),
      );
      const stopped = signalHandlers[signal]();
      // A second signal does not cut the first one short.
      const again = [signalHandlers.SIGINT(), signalHandlers.SIGTERM()];
      await new Promise((resolve) => setImmediate(resolve));
      expect(exit).not.toHaveBeenCalled();

      finishRequest();
      await Promise.all([stopped, ...again]);
      for (const factory of [
        createNotificationWorker,
        createAutomationWorker,
        createVendorResearchWorker,
        createVrdbWorker,
        createWebhookWorker,
      ]) {
        expect(madeBy(factory).close).toHaveBeenCalledTimes(1);
      }
      expect(exit.mock.calls).toEqual([[0]]);
    },
  );

  it("stops also when a worker cannot be closed", async () => {
    madeBy(createAutomationWorker).close.mockRejectedValue(new Error("no connection"));
    await signalHandlers.SIGTERM();
    expect(madeBy(createWebhookWorker).close).toHaveBeenCalledTimes(1);
    expect(exit.mock.calls).toEqual([[0]]);
  });
});
