import { beforeEach, describe, expect, it, vi } from "vitest";
import CustomException from "../../../infrastructure/exceptions/customException";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("../../../infrastructure/api/networkServices", () => ({ apiServices: api }));

import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookDelivery,
  getWebhookEndpoint,
  getWebhookSettings,
  listWebhookDeliveries,
  listWebhookEndpoints,
  listWebhookEventTypes,
  readWebhookError,
  replaceWebhookSecret,
  resendFailedWebhookDeliveries,
  resendWebhookDelivery,
  sendWebhookTest,
  stopPreviousWebhookSecret,
  updateWebhookEndpoint,
  updateWebhookSettings,
} from "../webhookEndpoints.repository";

const BASE = "/v1/webhook-endpoints";
const SETTINGS = "/v1/webhook-settings";
const ANSWER = { any: "answer" };
const quiet = expect.objectContaining({ suppressGlobalErrorToast: true });
const unlogged = { suppressGlobalErrorToast: true, omitBodyFromLog: true };
const input = { name: "A", url: "https://a.example.com", event_types: ["risk.created"] };

describe("webhook routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const method of [api.get, api.post, api.patch]) {
      method.mockResolvedValue({ data: { message: "OK", data: ANSWER } });
    }
    // The real one has taken the data out of the envelope.
    api.delete.mockResolvedValue({ data: ANSWER });
  });

  it.each([
    ["the list", () => listWebhookEndpoints(), "get", [BASE, quiet]],
    ["whether they are on", () => getWebhookSettings(), "get", [SETTINGS, quiet]],
    [
      "turning them on",
      () => updateWebhookSettings(true),
      "patch",
      [SETTINGS, { enabled: true }, quiet],
    ],
    ["the event types", () => listWebhookEventTypes(), "get", [`${BASE}/event-types`, quiet]],
    ["one", () => getWebhookEndpoint(7), "get", [`${BASE}/7`, quiet]],
    ["adding", () => createWebhookEndpoint(input), "post", [BASE, input, unlogged]],
    [
      "changing",
      () => updateWebhookEndpoint(7, { name: "B" }),
      "patch",
      [`${BASE}/7`, { name: "B" }, unlogged],
    ],
    ["deleting", () => deleteWebhookEndpoint(7), "delete", [`${BASE}/7`, quiet]],
    ["a new secret", () => replaceWebhookSecret(7), "post", [`${BASE}/7/secret`, {}, quiet]],
    [
      "stopping the old secret",
      () => stopPreviousWebhookSecret(7),
      "delete",
      [`${BASE}/7/previous-secret`, quiet],
    ],
    ["a test", () => sendWebhookTest(7), "post", [`${BASE}/7/test`, {}, quiet]],
    [
      "the delivery log",
      () => listWebhookDeliveries(7, { status: "failed", limit: 20, offset: 40 }),
      "get",
      [
        `${BASE}/7/deliveries`,
        expect.objectContaining({
          status: "failed",
          limit: 20,
          offset: 40,
          suppressGlobalErrorToast: true,
        }),
      ],
    ],
    ["a delivery", () => getWebhookDelivery(7, 9), "get", [`${BASE}/7/deliveries/9`, quiet]],
    [
      "resending one",
      () => resendWebhookDelivery(7, 9),
      "post",
      [`${BASE}/7/deliveries/9/resend`, {}, quiet],
    ],
    [
      "resending what failed",
      () => resendFailedWebhookDeliveries(7, 30),
      "post",
      [`${BASE}/7/deliveries/resend-failed`, { days: 30 }, quiet],
    ],
  ] as const)(
    "calls the route for %s and unwraps the answer",
    async (_name, call, method, args) => {
      await expect(call()).resolves.toEqual(ANSWER);
      expect(api[method]).toHaveBeenCalledExactlyOnceWith(...args);
    },
  );
});

describe("readWebhookError", () => {
  it("reads the message, the code and the reason of a refused address", () => {
    const error = new CustomException("x", 400, {
      message: "Bad Request",
      data: {
        message: "This address can't be used.",
        code: "address_refused",
        reason: "credentials",
      },
    });
    expect(readWebhookError(error)).toEqual({
      code: "address_refused",
      reason: "credentials",
      message: "This address can't be used.",
    });
  });

  it.each([
    [403, { message: "Forbidden", data: "You can't manage webhooks" }, "You can't manage webhooks"],
    [429, { message: "Too Many Requests", data: "Wait a minute" }, "Wait a minute"],
    [401, { message: "Unauthorized", data: { message: "Token expired" } }, "Token expired"],
    // Nothing the user can use: the screen says what failed.
    [500, { message: "Internal Server Error", error: "Internal server error" }, null],
    // The server puts the text of a 5xx in `error`.
    [503, { message: "Service Unavailable", error: "Not now" }, "Not now"],
    [502, "<html>Bad gateway</html>", null],
    [undefined, undefined, null],
  ])("reads the plain text of a %s", (status, body, message) => {
    expect(readWebhookError(new CustomException("x", status, body))).toEqual({
      code: null,
      reason: null,
      message,
    });
  });
});
