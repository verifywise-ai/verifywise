import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type {
  WebhookDelivery,
  WebhookDeliveryDetail,
  WebhookEndpoint,
} from "../../../../../application/repository/webhookEndpoints.repository";
import {
  attempt,
  cacheText,
  delivery,
  deliveryDetail,
  EVENT_TYPES,
  minutesAgo,
  refusal,
  webhook,
} from "./fixtures";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  types: vi.fn(),
  one: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  secret: vi.fn(),
  stopSecret: vi.fn(),
  test: vi.fn(),
  deliveries: vi.fn(),
  delivery: vi.fn(),
  resend: vi.fn(),
  resendFailed: vi.fn(),
}));
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEndpoints: () => api.list(),
  listWebhookEventTypes: () => api.types(),
  getWebhookEndpoint: (id: number) => api.one(id),
  updateWebhookEndpoint: (id: number, update: unknown) => api.update(id, update),
  deleteWebhookEndpoint: (id: number) => api.remove(id),
  replaceWebhookSecret: (id: number) => api.secret(id),
  stopPreviousWebhookSecret: (id: number) => api.stopSecret(id),
  sendWebhookTest: (id: number) => api.test(id),
  listWebhookDeliveries: (id: number, filters: unknown) => api.deliveries(id, filters),
  getWebhookDelivery: (id: number, deliveryId: number) => api.delivery(id, deliveryId),
  resendWebhookDelivery: (id: number, deliveryId: number) => api.resend(id, deliveryId),
  resendFailedWebhookDeliveries: (id: number, days: number) => api.resendFailed(id, days),
}));

import Webhooks from "../index";

const SECRET = "whsec_bmV3LXNlY3JldC1vZi10aGUtdGVzdA==";
const ROUTE = "/settings/webhooks?webhook=7";
const ERROR_500 = new CustomException("x", 500, { error: "Internal server error" });
const TOMORROW = new Date(Date.now() + 24 * 3_600_000).toISOString();

function Probe() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{pathname + search}</div>
      <button onClick={() => navigate(-1)}>browser back</button>
    </>
  );
}

const renderPage = (route = ROUTE) =>
  renderWithProviders(
    <>
      <Webhooks />
      <Probe />
    </>,
    { route },
  );

const show = (overrides: Partial<WebhookEndpoint>) =>
  api.one.mockImplementation(async (id: number) => webhook({ id, ...overrides }));
const showLog = (deliveries: WebhookDelivery[], total = deliveries.length) =>
  api.deliveries.mockResolvedValue({ deliveries, total });
const location = () => screen.getByTestId("location").textContent;

const chooseAction = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name: "Actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const dialog = () => screen.findByRole("dialog");
const clickInDialog = async (name: string) =>
  fireEvent.click(within(await dialog()).getByRole("button", { name }));
const expectNoDialog = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const choose = async (testId: string, option: string) => {
  fireEvent.mouseDown(within(screen.getByTestId(testId)).getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const openDelivery = async (id = 31) =>
  fireEvent.click(await screen.findByTestId(`webhook-delivery-${id}`));
/** And lets React Query hand over the answers, for which it uses timers of its own. */
const advance = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await act(() => vi.advanceTimersByTimeAsync(5));
};

describe("the page of a webhook", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.list.mockResolvedValue([webhook()]);
    api.types.mockResolvedValue(EVENT_TYPES);
    show({});
    showLog([delivery()]);
    api.delivery.mockResolvedValue(deliveryDetail());
  });
  afterEach(() => {
    focusManager.setFocused(undefined);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("opening it", () => {
    it("goes back to the list with a message when it does not exist", async () => {
      api.one.mockRejectedValue(refusal("not_found", "Webhook not found.", undefined, 404));
      renderPage();
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("Webhook not found.");
      expect(location()).toBe("/settings/webhooks");
    });

    it("does not repeat the message after another webhook was opened", async () => {
      api.one.mockRejectedValueOnce(refusal("not_found", "Webhook not found.", undefined, 404));
      renderPage();
      fireEvent.click(await screen.findByTestId("webhook-row-7"));
      fireEvent.click(await screen.findByRole("button", { name: "Back to webhooks" }));
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("stays, and tries again, when it could not be loaded", async () => {
      api.one.mockRejectedValueOnce(ERROR_500);
      renderPage();
      expect(await screen.findByText("The webhook could not be loaded.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Ticket system")).toBeInTheDocument();
    });

    it("leaves when an action shows that it was deleted meanwhile", async () => {
      renderPage();
      await screen.findByText("Ticket system");
      const gone = refusal("not_found", "Webhook not found.", undefined, 404);
      api.update.mockRejectedValue(gone);
      api.one.mockRejectedValue(gone);
      await chooseAction("Pause");
      await waitFor(() => expect(location()).toBe("/settings/webhooks"));
      expect(screen.getByRole("alert")).toHaveTextContent("Webhook not found.");
    });
  });

  describe("its status", () => {
    it.each<[string, Partial<WebhookEndpoint>, string, string]>([
      ["was never used", {}, "On", "Nothing sent yet"],
      ["delivered", { last_attempt_at: minutesAgo(2) }, "On", "Delivered 2 minutes ago"],
      [
        "failed, without a failing_since after a pause",
        { last_attempt_at: minutesAgo(2), last_error_reason: "dns", failing_since: null },
        "On",
        "Failed 2 minutes ago: the host name could not be found",
      ],
      [
        "is paused after a failure",
        { status: "paused", last_attempt_at: minutesAgo(2), last_error_reason: "timeout" },
        "Paused",
        "Failed 2 minutes ago: no answer within 15 seconds",
      ],
      [
        "was turned off for failing",
        {
          status: "disabled",
          disabled_reason: "failing",
          last_attempt_at: minutesAgo(2),
          last_error_reason: "tls",
        },
        "Turned off: failing for at least 5 days",
        "Failed 2 minutes ago: the certificate or the encrypted connection was not accepted",
      ],
      [
        "was turned off by a 410",
        {
          status: "disabled",
          disabled_reason: "gone",
          last_attempt_at: minutesAgo(2),
          last_error_reason: "http_status",
        },
        "Turned off: the receiver answered 410 Gone",
        "Failed 2 minutes ago: the receiver answered with an error",
      ],
    ])("is plain for one that %s", async (_name, overrides, status, last) => {
      show(overrides);
      renderPage();
      expect(await screen.findByTestId("webhook-status")).toHaveTextContent(status);
      expect(screen.getByTestId("webhook-last-attempt")).toHaveTextContent(last);
      expect(screen.getByText("https://tickets.example.com/hooks")).toBeInTheDocument();
    });
  });

  describe("changing it", () => {
    it("has one filled button, which sends a test", async () => {
      renderPage();
      await screen.findByTestId("webhook-delivery-31");
      const filled = screen
        .getAllByRole("button")
        .filter((button) => button.className.includes("MuiButton-contained"));
      expect(filled.map((button) => button.textContent)).toEqual(["Send test"]);
    });

    it("opens the form with what is stored", async () => {
      renderPage();
      await chooseAction("Edit");
      expect(await screen.findByLabelText("Name")).toHaveValue("Ticket system");
    });

    it("pauses at once, and then offers to turn it on", async () => {
      api.update.mockResolvedValue(webhook({ status: "paused" }));
      renderPage();
      await chooseAction("Pause");
      await waitFor(() => expect(screen.getByTestId("webhook-status")).toHaveTextContent("Paused"));
      expect(api.update).toHaveBeenCalledExactlyOnceWith(7, { status: "paused" });
      fireEvent.click(screen.getByRole("button", { name: "Actions" }));
      expect(await screen.findByRole("menuitem", { name: "Turn on" })).toBeInTheDocument();
      expect(screen.queryByRole("menuitem", { name: "Pause" })).not.toBeInTheDocument();
    });

    it("leaves a dialog open that was opened while it was being paused", async () => {
      let finish = (_webhook: WebhookEndpoint) => {};
      api.update.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      renderPage();
      await chooseAction("Pause");
      await chooseAction("Edit");
      fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "New name" } });
      await act(async () => finish(webhook({ status: "paused" })));
      await waitFor(() => expect(screen.getByTestId("webhook-status")).toHaveTextContent("Paused"));
      expect(screen.getByLabelText("Name")).toHaveValue("New name");
    });

    it("says what failed when it can't be paused", async () => {
      api.update.mockRejectedValue(ERROR_500);
      renderPage();
      await chooseAction("Pause");
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The webhook could not be paused.",
      );
      expect(screen.getByTestId("webhook-status")).toHaveTextContent("On");
    });

    it.each<[string, Partial<WebhookEndpoint>, RegExp]>([
      [
        "turned off: what waited is not sent",
        { status: "disabled", disabled_reason: "failing" },
        /^Only new events are sent\. Deliveries that waited when it was turned off were cancelled/,
      ],
      [
        "paused: what waits is sent",
        { status: "paused" },
        /^Deliveries that still wait are sent, which can be many requests\./,
      ],
    ])("asks before it turns on one that was %s", async (_name, overrides, text) => {
      show(overrides);
      api.update.mockResolvedValue(webhook());
      renderPage();
      await chooseAction("Turn on");
      expect(within(await dialog()).getByText(text)).toBeInTheDocument();
      expect(api.update).not.toHaveBeenCalled();

      await clickInDialog("Turn on");
      await expectNoDialog();
      expect(api.update).toHaveBeenCalledExactlyOnceWith(7, { status: "enabled" });
      expect(screen.getByTestId("webhook-status")).toHaveTextContent("On");
    });

    it("does nothing when turning on is cancelled, and keeps the dialog when it fails", async () => {
      show({ status: "disabled", disabled_reason: "gone" });
      api.update.mockRejectedValue(ERROR_500);
      renderPage();
      await chooseAction("Turn on");
      await clickInDialog("Cancel");
      await expectNoDialog();
      expect(api.update).not.toHaveBeenCalled();

      await chooseAction("Turn on");
      await clickInDialog("Turn on");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(
        "The webhook could not be turned on.",
      );
      await clickInDialog("Cancel");
      await expectNoDialog();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("deletes after a question, and leaves no way back to it", async () => {
      api.remove.mockResolvedValue(webhook());
      renderPage("/settings/webhooks");
      fireEvent.click(await screen.findByTestId("webhook-row-7"));
      await chooseAction("Delete");
      expect(
        within(await dialog()).getByText(/the deliveries on this page are deleted too/),
      ).toBeInTheDocument();
      expect(api.remove).not.toHaveBeenCalled();

      api.list.mockResolvedValue([]);
      await clickInDialog("Delete webhook");
      expect(await screen.findByText("No webhooks yet")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(api.remove).toHaveBeenCalledExactlyOnceWith(7);
      fireEvent.click(screen.getByText("browser back"));
      expect(location()).toBe("/settings/webhooks");
    });

    it("keeps the page when it can't be deleted", async () => {
      api.remove.mockRejectedValue(new CustomException("x", 403, { data: "Access denied" }));
      renderPage();
      await chooseAction("Delete");
      await clickInDialog("Delete webhook");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("Access denied");
      expect(location()).toBe(ROUTE);
    });
  });

  describe("its secret", () => {
    const replaced = webhook({ previous_secret_expires_at: TOMORROW });

    it("is replaced after a question, shown once and then forgotten", async () => {
      api.secret.mockResolvedValue({ endpoint: replaced, secret: SECRET });
      const { queryClient } = renderPage();
      await chooseAction("Replace secret");
      expect(
        within(await dialog()).getByText(/The current one still works for 24 hours\.$/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/from the last replacement/)).not.toBeInTheDocument();
      expect(api.secret).not.toHaveBeenCalled();

      await clickInDialog("Replace secret");
      expect(await screen.findByLabelText("Signing secret")).toHaveValue(SECRET);
      await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
      // Already while it is shown, the dialog is the only place that has it.
      await waitFor(() => expect(cacheText(queryClient)).not.toContain(SECRET));

      await clickInDialog("Done");
      await expectNoDialog();
      const values = [...document.querySelectorAll("input")].map(({ value }) => value);
      expect(values).not.toContain(SECRET);
      expect(document.documentElement.outerHTML).not.toContain(SECRET);
      expect(location()).toBe(ROUTE);
      expect(screen.getByText(/^The old secret still works until /)).toBeInTheDocument();
    });

    it("warns that a second replacement ends the older secret", async () => {
      show({ previous_secret_expires_at: TOMORROW });
      renderPage();
      await chooseAction("Replace secret");
      expect(
        within(await dialog()).getByText(
          "The old secret from the last replacement stops working at once.",
        ),
      ).toBeInTheDocument();
    });

    it("says so when it can't be replaced", async () => {
      api.secret.mockRejectedValue(ERROR_500);
      renderPage();
      await chooseAction("Replace secret");
      await clickInDialog("Replace secret");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(
        "The secret could not be replaced.",
      );
    });

    it("can stop the old one early", async () => {
      show({ previous_secret_expires_at: TOMORROW });
      api.stopSecret.mockResolvedValue(webhook());
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: "Stop the old secret now" }));
      await waitFor(() =>
        expect(screen.queryByText(/^The old secret still works/)).not.toBeInTheDocument(),
      );
      expect(api.stopSecret).toHaveBeenCalledExactlyOnceWith(7);
    });
  });

  describe("sending a test", () => {
    const TEST: Partial<WebhookDeliveryDetail> = {
      id: 90,
      event_type: "webhook.test",
      max_attempts: 1,
    };
    const waiting = deliveryDetail({
      ...TEST,
      status: "pending",
      attempt_count: 0,
      last_status_code: null,
      last_error_reason: null,
      attempts: [],
    });
    const delivered = deliveryDetail({
      ...TEST,
      status: "succeeded",
      last_status_code: 204,
      last_error_reason: null,
      attempts: [attempt({ status_code: 204, error_reason: null, duration_ms: 320, manual: true })],
    });

    const startTest = async () => {
      vi.useFakeTimers();
      api.test.mockResolvedValue({ delivery_id: 90 });
      const rendered = renderPage();
      await advance(0);
      fireEvent.click(screen.getByRole("button", { name: "Send test" }));
      await advance(0);
      return rendered;
    };
    const result = () => screen.getByTestId("webhook-test-result").textContent;

    it("asks every 2 seconds until it is delivered", async () => {
      api.delivery.mockResolvedValue(waiting);
      await startTest();
      expect(result()).toBe("Waiting for the answer to the test.");
      expect(screen.getByRole("button", { name: "Send test" })).toBeDisabled();
      expect(api.delivery).toHaveBeenCalledTimes(1);
      expect(api.delivery).toHaveBeenCalledWith(7, 90);
      await advance(1_900);
      expect(api.delivery).toHaveBeenCalledTimes(1);
      await advance(200);
      expect(api.delivery).toHaveBeenCalledTimes(2);

      api.delivery.mockResolvedValue(delivered);
      const pagesBefore = api.deliveries.mock.calls.length;
      await advance(2_000);
      expect(result()).toBe("The test was delivered. Status 204 after 320 ms.");
      expect(screen.getByRole("button", { name: "Send test" })).toBeEnabled();
      // The log shows the result too.
      expect(api.deliveries.mock.calls.length).toBeGreaterThan(pagesBefore);

      const asked = api.delivery.mock.calls.length;
      await advance(60_000);
      expect(api.delivery).toHaveBeenCalledTimes(asked);
    });

    it.each<[string, Partial<WebhookDeliveryDetail>, string]>([
      [
        "an answer",
        { attempts: [attempt({ status_code: 401 })] },
        "The test failed. The receiver answered with status 401.",
      ],
      [
        "no answer",
        { attempts: [attempt({ status_code: null, error_reason: "timeout" })] },
        "The test failed. No answer within 15 seconds.",
      ],
      [
        "nothing on record, after a crash of the server",
        { attempts: [], last_status_code: null, last_error_reason: null },
        "The test failed. There is no answer on record.",
      ],
    ])("says why it failed: %s", async (_name, overrides, text) => {
      api.delivery.mockResolvedValue(deliveryDetail({ ...TEST, ...overrides }));
      await startTest();
      expect(result()).toBe(text);
    });

    it("stops asking after 30 seconds", async () => {
      api.delivery.mockResolvedValue(waiting);
      await startTest();
      await advance(30_000);
      expect(result()).toBe("The test has no result yet. It will be in the deliveries below.");
      expect(screen.getByRole("button", { name: "Send test" })).toBeEnabled();
      const asked = api.delivery.mock.calls.length;
      expect(asked).toBeLessThanOrEqual(16);
      await advance(60_000);
      expect(api.delivery).toHaveBeenCalledTimes(asked);
    });

    it("keeps asking when one request fails", async () => {
      api.delivery.mockRejectedValueOnce(ERROR_500).mockResolvedValue(delivered);
      await startTest();
      expect(result()).toBe("Waiting for the answer to the test.");
      await advance(2_000);
      expect(result()).toBe("The test was delivered. Status 204 after 320 ms.");
    });

    it.each([
      ["the tab is closed", (unmount: () => void) => unmount()],
      [
        "the list is opened",
        () => fireEvent.click(screen.getByRole("button", { name: "Back to webhooks" })),
      ],
    ])("sends no request after %s", async (_name, leave) => {
      api.delivery.mockResolvedValue(waiting);
      showLog([waiting]);
      const { unmount } = await startTest();
      leave(unmount);
      await advance(0);
      const before = [api.delivery, api.deliveries, api.one].map(({ mock }) => mock.calls.length);
      await advance(120_000);
      expect([api.delivery, api.deliveries, api.one].map(({ mock }) => mock.calls.length)).toEqual(
        before,
      );
    });

    it("works while the webhook is paused", async () => {
      show({ status: "paused" });
      api.delivery.mockResolvedValue(delivered);
      await startTest();
      expect(api.test).toHaveBeenCalledExactlyOnceWith(7);
      expect(result()).toBe("The test was delivered. Status 204 after 320 ms.");
    });

    it("shows the server's message when there were too many", async () => {
      api.test.mockRejectedValue(
        new CustomException("x", 429, { data: "Too many tests. Try again in a minute." }),
      );
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: "Send test" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Too many tests. Try again in a minute.",
      );
      expect(screen.getByRole("button", { name: "Send test" })).toBeEnabled();
      expect(api.delivery).not.toHaveBeenCalled();
    });
  });

  describe("its deliveries", () => {
    const none = { last_status_code: null, last_error_reason: null };

    it.each<[string, Partial<WebhookDelivery>, string, string]>([
      [
        "succeeded",
        { status: "succeeded", last_status_code: 200, last_error_reason: null },
        "Delivered",
        "Status 200",
      ],
      ["failed", {}, "Failed", "The receiver answered with status 500"],
      ["failed without an attempt", none, "Failed", "No answer on record"],
      [
        "succeeded, was sent again and crashed",
        { last_status_code: 200, last_error_reason: null },
        "Failed",
        "No answer on record",
      ],
      ["waits", { status: "pending", attempt_count: 0, ...none }, "Waiting", "No answer yet"],
      [
        "waits after it was sent again",
        { status: "pending", attempt_count: 0 },
        "Waiting",
        "The receiver answered with status 500",
      ],
      [
        "was cancelled before it was sent",
        { status: "cancelled", attempt_count: 0, ...none },
        "Cancelled",
        "Not sent",
      ],
      [
        "has a reason this version does not know",
        { last_status_code: null, last_error_reason: "quota" as never },
        "Failed",
        "Quota",
      ],
    ])("shows one that %s", async (_name, overrides, status, answer) => {
      showLog([delivery(overrides)]);
      renderPage();
      const row = await screen.findByTestId("webhook-delivery-31");
      expect(
        within(row)
          .getAllByRole("cell")
          .slice(0, 4)
          .map((cell) => cell.textContent),
      ).toEqual(["Risk updated", status, "5 minutes ago", answer]);
      expect(row.querySelector("svg")).toBeInTheDocument();
    });

    it("keeps the filters in the URL, and starts at the first page", async () => {
      showLog([delivery()], 45);
      renderPage(`${ROUTE}&page=3`);
      await screen.findByTestId("webhook-delivery-31");
      expect(api.deliveries).toHaveBeenLastCalledWith(7, { limit: 20, offset: 40 });
      expect(screen.getByText(/Page 3 of 3/)).toBeInTheDocument();

      await choose("webhook-delivery-status", "Failed");
      expect(location()).toBe(`${ROUTE}&status=failed`);
      await choose("webhook-delivery-event", "Test message");
      expect(location()).toBe(`${ROUTE}&status=failed&event=webhook.test`);
      await waitFor(() =>
        expect(api.deliveries).toHaveBeenLastCalledWith(7, {
          status: "failed",
          event_type: "webhook.test",
          limit: 20,
          offset: 0,
        }),
      );

      fireEvent.click(screen.getByRole("button", { name: "next page" }));
      expect(location()).toBe(`${ROUTE}&status=failed&event=webhook.test&page=2`);
      await choose("webhook-delivery-status", "All statuses");
      expect(location()).toBe(`${ROUTE}&event=webhook.test`);
    });

    it("does not take the filters to the next webhook", async () => {
      api.list.mockResolvedValue([webhook(), webhook({ id: 8, name: "Other" })]);
      renderPage(`${ROUTE}&status=failed&page=1`);
      fireEvent.click(await screen.findByRole("button", { name: "Back to webhooks" }));
      fireEvent.click(await screen.findByTestId("webhook-row-8"));
      await waitFor(() =>
        expect(api.deliveries).toHaveBeenLastCalledWith(8, { limit: 20, offset: 0 }),
      );
      expect(location()).toBe("/settings/webhooks?webhook=8");
    });

    it("leaves out filters and pages of a link that are not valid", async () => {
      renderPage(`${ROUTE}&status=lost&event=nothing&page=-2`);
      await screen.findByTestId("webhook-delivery-31");
      expect(api.deliveries).toHaveBeenCalledExactlyOnceWith(7, { limit: 20, offset: 0 });
    });

    it("goes to the last page when the page of the link is past it", async () => {
      api.deliveries.mockImplementation(async (_id, { offset }) => ({
        deliveries: offset < 25 ? [delivery()] : [],
        total: 25,
      }));
      renderPage(`${ROUTE}&page=9`);
      expect(await screen.findByTestId("webhook-delivery-31")).toBeInTheDocument();
      expect(location()).toBe(`${ROUTE}&page=2`);
    });

    it("tells an empty log from one without a match", async () => {
      showLog([]);
      renderPage();
      expect(await screen.findByText("No deliveries in the last 30 days")).toBeInTheDocument();
      expect(screen.queryByTestId("webhook-delivery-status")).not.toBeInTheDocument();
    });

    it("keeps the filters when nothing matches", async () => {
      showLog([]);
      renderPage(`${ROUTE}&status=cancelled`);
      expect(await screen.findByText("No deliveries match the filters")).toBeInTheDocument();
      expect(screen.getByTestId("webhook-delivery-status")).toBeInTheDocument();
    });

    it("does not look empty when it could not be loaded", async () => {
      api.deliveries.mockRejectedValueOnce(ERROR_500);
      renderPage();
      expect(await screen.findByText("The deliveries could not be loaded.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("webhook-delivery-31")).toBeInTheDocument();
    });

    it("refreshes every 15 seconds while one waits, and then shows the webhook anew", async () => {
      vi.useFakeTimers();
      showLog([delivery({ status: "pending" })]);
      renderPage();
      await advance(0);
      expect(api.deliveries).toHaveBeenCalledTimes(1);
      await advance(15_000);
      expect(api.deliveries).toHaveBeenCalledTimes(2);

      focusManager.setFocused(false);
      await advance(60_000);
      expect(api.deliveries).toHaveBeenCalledTimes(2);
      focusManager.setFocused(true);
      await advance(0);

      const webhookLoads = api.one.mock.calls.length;
      show({ status: "disabled", disabled_reason: "gone" });
      showLog([delivery()]);
      await advance(15_000);
      expect(
        within(screen.getByTestId("webhook-delivery-31")).getByText("Failed"),
      ).toBeInTheDocument();
      expect(api.one.mock.calls.length).toBeGreaterThan(webhookLoads);
      expect(screen.getByTestId("webhook-status")).toHaveTextContent("Turned off");

      const loads = api.deliveries.mock.calls.length;
      await advance(60_000);
      expect(api.deliveries).toHaveBeenCalledTimes(loads);
    });
  });

  describe("sending the failed ones again", () => {
    const open = async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Send failed again" }));

    it.each([
      [0, "There was nothing to send again."],
      [1, "1 delivery is being sent again."],
      [12, "12 deliveries are being sent again."],
    ])("asks for the days and reports %i", async (resent, text) => {
      api.resendFailed.mockResolvedValue({ resent });
      renderPage();
      await open();
      expect(within(await dialog()).getByText(/This can be many requests\.$/)).toBeInTheDocument();
      fireEvent.mouseDown(within(screen.getByTestId("webhook-resend-days")).getByRole("combobox"));
      expect((await screen.findAllByRole("option")).map((o) => o.textContent?.trim())).toEqual([
        "Last 24 hours",
        "Last 7 days",
        "Last 30 days",
      ]);
      fireEvent.click(screen.getByRole("option", { name: "Last 7 days" }));
      expect(api.resendFailed).not.toHaveBeenCalled();
      await clickInDialog("Send again");
      await expectNoDialog();
      expect(api.resendFailed).toHaveBeenCalledExactlyOnceWith(7, 7);
      expect(screen.getByTestId("webhook-resent")).toHaveTextContent(text);
    });

    it("keeps the chosen days when the server refuses", async () => {
      api.resendFailed.mockRejectedValue(
        new CustomException("x", 429, { data: "Too many resends. Try again in a minute." }),
      );
      renderPage();
      await open();
      await dialog();
      await choose("webhook-resend-days", "Last 30 days");
      await clickInDialog("Send again");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(
        "Too many resends. Try again in a minute.",
      );
      expect(screen.getByTestId("webhook-resend-days")).toHaveTextContent("Last 30 days");
    });

    it.each(["paused", "disabled"] as const)("is not offered while it is %s", async (status) => {
      show({ status });
      renderPage();
      const button = await screen.findByRole("button", { name: "Send failed again" });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription("Turn the webhook on first.");
    });
  });

  describe("one delivery", () => {
    it("shows its attempts, oldest first, and the body as text", async () => {
      const body = '{"id":"evt_01","note":"<img src=x onerror=alert(1)>"}';
      const log = vi.spyOn(console, "log");
      api.delivery.mockResolvedValue(
        deliveryDetail({
          body,
          attempts: [
            attempt({ status_code: null, error_reason: "timeout", duration_ms: 15_000 }),
            attempt({ status_code: 503, duration_ms: 1_540, manual: true }),
          ],
        }),
      );
      renderPage();
      await openDelivery();
      const first = await screen.findByTestId("webhook-attempt-0");
      expect(first).toHaveTextContent("No answer within 15 seconds");
      expect(first).toHaveTextContent("15 s");
      expect(first).not.toHaveTextContent("Sent again by a person");
      const second = screen.getByTestId("webhook-attempt-1");
      expect(second).toHaveTextContent("The receiver answered with status 503");
      expect(second).toHaveTextContent("1.5 s");
      expect(second).toHaveTextContent("Sent again by a person");

      const shown = screen.getByTestId("webhook-delivery-body");
      expect(shown.textContent).toBe(JSON.stringify(JSON.parse(body), null, 2));
      expect(shown.querySelector("img")).toBeNull();
      expect(JSON.stringify(log.mock.calls)).not.toContain("evt_01");
      log.mockRestore();
    });

    it("opens by keyboard, as its name is a button, and closes again", async () => {
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: "Risk updated" }));
      expect(await within(await dialog()).findByText("Risk updated")).toBeInTheDocument();
      await clickInDialog("Close");
      await expectNoDialog();
    });

    it("copies the body, and says so when it can't", async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("no"));
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
      api.delivery.mockResolvedValue(deliveryDetail({ body: "not JSON" }));
      renderPage();
      await openDelivery();
      fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
      fireEvent.click(await screen.findByRole("button", { name: "Copied" }));
      expect(writeText).toHaveBeenCalledWith("not JSON");
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the body.");
    });

    it("says that there is no answer on record after a crash, without an empty table", async () => {
      api.delivery.mockResolvedValue(
        deliveryDetail({
          event_type: "webhook.test",
          attempts: [],
          last_status_code: null,
          last_error_reason: null,
        }),
      );
      renderPage();
      await openDelivery();
      const modal = within(await dialog());
      expect(await modal.findByText("No answer on record")).toBeInTheDocument();
      expect(modal.queryByRole("table")).not.toBeInTheDocument();
      // The server refuses to send a test again.
      expect(modal.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
    });

    it("is sent again, and then waits", async () => {
      const again = delivery({ status: "pending", attempt_count: 0 });
      api.resend.mockImplementation(async () => {
        api.delivery.mockResolvedValue(deliveryDetail({ ...again }));
        return again;
      });
      renderPage();
      await openDelivery();
      await screen.findByTestId("webhook-attempt-0");
      await clickInDialog("Send again");
      const modal = within(await dialog());
      expect(await modal.findByText("Waiting")).toBeInTheDocument();
      expect(modal.queryByText("Failed")).not.toBeInTheDocument();
      expect(modal.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
      expect(api.resend).toHaveBeenCalledExactlyOnceWith(7, 31);
    });

    it.each([
      [
        "the server's message",
        refusal(
          "too_old",
          "This delivery is older than 30 days and can't be sent again.",
          undefined,
          409,
        ),
        "This delivery is older than 30 days and can't be sent again.",
      ],
      ["its own text for a 500", ERROR_500, "The delivery could not be sent again."],
    ])("shows %s when it can't be sent again", async (_name, error, text) => {
      api.resend.mockRejectedValue(error);
      renderPage();
      await openDelivery();
      await screen.findByTestId("webhook-attempt-0");
      await clickInDialog("Send again");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(text);
    });

    it("can't be sent again while the webhook is paused, and says why", async () => {
      show({ status: "paused" });
      renderPage();
      await openDelivery();
      await screen.findByTestId("webhook-attempt-0");
      const modal = within(await dialog());
      expect(modal.getByRole("button", { name: "Send again" })).toBeDisabled();
      expect(modal.getByText("Turn the webhook on first.")).toBeInTheDocument();
    });

    it("tries again when it could not be loaded", async () => {
      api.delivery.mockRejectedValueOnce(ERROR_500);
      renderPage();
      await openDelivery();
      expect(await screen.findByText("The delivery could not be loaded.")).toBeInTheDocument();
      await clickInDialog("Try again");
      expect(await screen.findByTestId("webhook-attempt-0")).toBeInTheDocument();
    });
  });
});
