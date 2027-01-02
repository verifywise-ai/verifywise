import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { focusManager, QueryClient } from "@tanstack/react-query";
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
  settings: vi.fn(),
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
  getWebhookSettings: () => api.settings(),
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
    {
      route,
      // As in the app (application/config/queryClient.ts), apart from the retries.
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
    },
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
    api.settings.mockResolvedValue({ enabled: true });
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

    it.each(["abc", "0", "-1", "99999999999", ""])(
      "says that there is no webhook %j, and takes it out of the URL",
      async (param) => {
        renderPage(`/settings/webhooks?webhook=${param}&page=2`);
        expect(await screen.findByRole("alert")).toHaveTextContent("Webhook not found.");
        expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
        expect(location()).toBe("/settings/webhooks");
        expect(api.one).not.toHaveBeenCalled();
      },
    );

    it("does not repeat the message after the link of another webhook was followed", async () => {
      api.one.mockRejectedValueOnce(refusal("not_found", "Webhook not found.", undefined, 404));
      renderPage();
      fireEvent.click(await screen.findByRole("link", { name: "Ticket system" }));
      await screen.findByTestId("webhook-status");
      fireEvent.click(screen.getByText("browser back"));
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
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

  describe("without a last attempt", () => {
    // Also so after it was turned on again, and when only tests were sent: the log can be full.
    it("says nothing about one", async () => {
      renderPage();
      expect(await screen.findByTestId("webhook-status")).toHaveTextContent("On");
      expect(screen.queryByTestId("webhook-last-attempt")).not.toBeInTheDocument();
      expect(screen.queryByText(/Nothing sent yet|No result yet/)).not.toBeInTheDocument();
    });
  });

  describe("while it only fails", () => {
    const FAILING: Partial<WebhookEndpoint> = {
      failing_since: new Date(2026, 11, 29, 8, 5).toISOString(),
      last_attempt_at: minutesAgo(2),
      last_error_reason: "timeout",
    };

    it("says since when, and when it is turned off", async () => {
      show(FAILING);
      renderPage();
      expect(await screen.findByTestId("webhook-failing")).toHaveTextContent(
        "No event has been delivered since 29-12-2026, 08:05. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.",
      );
    });

    // A pause starts the 5 days anew, and a turned-off one says why by itself.
    it.each<[string, Partial<WebhookEndpoint>]>([
      ["paused", { ...FAILING, status: "paused" }],
      ["turned off", { ...FAILING, status: "disabled", disabled_reason: "failing" }],
      ["on and does not fail", { last_attempt_at: minutesAgo(2) }],
    ])("says nothing of it when it is %s", async (_name, overrides) => {
      show(overrides);
      renderPage();
      await screen.findByTestId("webhook-status");
      expect(screen.queryByTestId("webhook-failing")).not.toBeInTheDocument();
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

    it("keeps the failure of the page out of a dialog, and shows it after that closes", async () => {
      let fail = (_error: Error) => {};
      api.update.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
      renderPage();
      await chooseAction("Pause");
      await chooseAction("Delete");
      await dialog();
      await act(async () => fail(ERROR_500));
      expect(within(await dialog()).queryByRole("alert")).not.toBeInTheDocument();
      await clickInDialog("Cancel");
      await expectNoDialog();
      expect(screen.getByRole("alert")).toHaveTextContent("The webhook could not be paused.");
    });

    it("keeps the failure of a test out of the dialog that is open", async () => {
      let fail = (_error: Error) => {};
      api.test.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: "Send test" }));
      await chooseAction("Delete");
      await dialog();
      await act(async () => fail(new CustomException("x", 429, { data: "Too many tests." })));
      expect(within(await dialog()).queryByText("Too many tests.")).not.toBeInTheDocument();
      expect(screen.getByText("Too many tests.")).toBeInTheDocument();
    });

    it.each([
      ["Turn on", "Turn on", api.update],
      ["Replace secret", "Replace secret", api.secret],
      ["Delete", "Delete webhook", api.remove],
    ])("does %s once after a double click", async (action, confirm, request) => {
      show({ status: "paused" });
      request.mockReturnValue(new Promise(() => {}));
      renderPage();
      await chooseAction(action);
      const button = within(await dialog()).getByRole("button", { name: confirm });
      // Within one render, so that nothing could disable the button yet.
      act(() => {
        button.click();
        button.click();
      });
      await act(async () => {});
      expect(request).toHaveBeenCalledTimes(1);
    });

    it("can be confirmed again after a failure", async () => {
      show({ status: "paused" });
      api.update.mockRejectedValueOnce(ERROR_500).mockResolvedValue(webhook());
      renderPage();
      await chooseAction("Turn on");
      await clickInDialog("Turn on");
      await within(await dialog()).findByRole("alert");
      await clickInDialog("Turn on");
      await expectNoDialog();
      expect(api.update).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("webhook-status")).toHaveTextContent("On");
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

    it.each<[string, Partial<WebhookEndpoint>, string]>([
      [
        "turned off: what waited is not sent",
        { status: "disabled", disabled_reason: "failing" },
        "Only new events are sent. Deliveries that waited when it was turned off were cancelled, and events since then are not sent. You can send failed and cancelled deliveries again afterwards.",
      ],
      [
        "paused: what waits is sent",
        { status: "paused" },
        "Deliveries that still wait are sent, which can be many requests. Events from the time it was paused are not sent.",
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
        within(await dialog()).getByText(
          "This webhook sends nothing more, and all its deliveries are deleted. This can't be undone.",
        ),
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

    const askToStop = async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Stop the old secret now" }));

    it("stops the old one early, after a question", async () => {
      show({ previous_secret_expires_at: TOMORROW });
      api.stopSecret.mockResolvedValue(webhook());
      renderPage();
      await askToStop();
      expect(
        within(await dialog()).getByText(
          "A receiver that still uses the old secret refuses every request from then on. This can't be undone.",
        ),
      ).toBeInTheDocument();
      expect(api.stopSecret).not.toHaveBeenCalled();
      await clickInDialog("Cancel");
      await expectNoDialog();
      expect(api.stopSecret).not.toHaveBeenCalled();

      await askToStop();
      await clickInDialog("Stop the old secret");
      await expectNoDialog();
      expect(screen.queryByText(/^The old secret still works/)).not.toBeInTheDocument();
      expect(api.stopSecret).toHaveBeenCalledExactlyOnceWith(7);
    });

    it("says so when the old one can't be stopped", async () => {
      show({ previous_secret_expires_at: TOMORROW });
      api.stopSecret.mockRejectedValue(ERROR_500);
      renderPage();
      await askToStop();
      await clickInDialog("Stop the old secret");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(
        "The old secret could not be stopped.",
      );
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
        { last_status_code: 401, attempts: [attempt({ status_code: 401 })] },
        "The test failed. The receiver answered with status 401.",
      ],
      [
        "no answer",
        {
          last_status_code: null,
          last_error_reason: "timeout",
          attempts: [attempt({ status_code: null, error_reason: "timeout" })],
        },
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

    it("asks once more when the page is visible again after the 30 seconds", async () => {
      api.delivery.mockResolvedValue(waiting);
      await startTest();
      focusManager.setFocused(false);
      await advance(40_000);
      expect(result()).toContain("The test has no result yet.");
      const asked = api.delivery.mock.calls.length;

      api.delivery.mockResolvedValue(delivered);
      focusManager.setFocused(true);
      await advance(0);
      expect(result()).toBe("The test was delivered. Status 204 after 320 ms.");
      expect(api.delivery).toHaveBeenCalledTimes(asked + 1);

      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await advance(60_000);
      expect(api.delivery).toHaveBeenCalledTimes(asked + 1);
    });

    it.each<[string, WebhookDeliveryDetail, string]>([
      ["delivered", delivered, "The test was delivered. Status 204."],
      [
        "failed",
        deliveryDetail({ ...TEST, last_status_code: 401 }),
        "The test failed. The receiver answered with status 401.",
      ],
      [
        "failed without an answer on record",
        deliveryDetail({ ...TEST, last_status_code: null, last_error_reason: null }),
        "The test failed. There is no answer on record.",
      ],
    ])("takes a late result from the log: %s", async (_name, late, text) => {
      const { attempts: _attempts, body: _body, ...row } = late;
      api.delivery.mockResolvedValue(waiting);
      showLog([waiting]);
      await startTest();
      await advance(31_000);
      expect(result()).toContain("The test has no result yet.");
      const asked = api.delivery.mock.calls.length;

      showLog([row]);
      await advance(15_000);
      expect(result()).toBe(text);
      expect(api.delivery).toHaveBeenCalledTimes(asked);
    });

    it("leaves when the webhook was deleted meanwhile, although the log does not show it", async () => {
      api.delivery.mockResolvedValue(waiting);
      showLog([]);
      await startTest();
      const gone = refusal("not_found", "Webhook not found.", undefined, 404);
      api.delivery.mockRejectedValue(gone);
      api.one.mockRejectedValue(gone);
      await advance(2_000);
      await advance(0);
      expect(location()).toBe("/settings/webhooks");
      expect(screen.getByRole("alert")).toHaveTextContent("Webhook not found.");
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

    it("sends one test after a double click, and another one after a failure", async () => {
      let fail = (_error: Error) => {};
      api.test.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
      renderPage();
      const button = await screen.findByRole("button", { name: "Send test" });
      act(() => {
        button.click();
        button.click();
      });
      await act(async () => {});
      expect(api.test).toHaveBeenCalledTimes(1);
      await act(async () => fail(ERROR_500));
      expect(await screen.findByRole("alert")).toHaveTextContent("The test could not be sent.");
      fireEvent.click(button);
      await waitFor(() => expect(api.test).toHaveBeenCalledTimes(2));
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

    describe("says what a waiting one waits for:", () => {
      const waits = { status: "pending", attempt_count: 0, ...none } as const;
      const LATER = new Date(Date.now() + 3 * 3_600_000);
      LATER.setSeconds(0, 0);
      const two = (value: number) => String(value).padStart(2, "0");
      const laterText = `Next attempt: ${two(LATER.getDate())}-${two(LATER.getMonth() + 1)}-${LATER.getFullYear()}, ${two(LATER.getHours())}:${two(LATER.getMinutes())}`;
      const next = { next_attempt_at: LATER.toISOString() };
      const ANSWER = "The receiver answered with status 500";

      it.each<[string, Partial<WebhookEndpoint>, Partial<WebhookDelivery>, string[]]>([
        ["a retry", {}, { status: "pending", attempt_count: 2, ...next }, [ANSWER, laterText]],
        ["one that is due", {}, { ...waits, next_attempt_at: minutesAgo(1) }, ["No answer yet"]],
        [
          "the webhook, before the first attempt",
          { status: "paused" },
          { ...waits, next_attempt_at: minutesAgo(1) },
          ["Waits until the webhook is turned on"],
        ],
        [
          "the webhook, rather than the next attempt",
          { status: "paused" },
          { status: "pending", attempt_count: 2, ...next },
          [ANSWER, "Waits until the webhook is turned on"],
        ],
        [
          "a test, which a pause does not stop",
          { status: "paused" },
          { ...waits, event_type: "webhook.test", next_attempt_at: minutesAgo(1) },
          ["No answer yet"],
        ],
      ])("%s", async (_name, endpoint, overrides, texts) => {
        show(endpoint);
        showLog([delivery(overrides)]);
        api.delivery.mockResolvedValue(
          deliveryDetail({ ...overrides, attempts: overrides.attempt_count ? [attempt()] : [] }),
        );
        renderPage();
        const row = await screen.findByTestId("webhook-delivery-31");
        expect(within(row).getAllByRole("cell")[3].textContent).toBe(texts.join(""));
        await openDelivery();
        const modal = within(await dialog());
        for (const text of texts) expect(await modal.findByText(text)).toBeInTheDocument();
      });
    });

    const PAST = minutesAgo(1);
    const FUTURE = new Date(Date.now() + 3_600_000).toISOString();
    it.each([
      ["a retry planned for later, while the webhook is paused", "risk.updated", FUTURE, 1],
      ["a test while the webhook is paused", "webhook.test", PAST, 3],
    ])("refreshes only what can change: %s", async (_name, event_type, next_attempt_at, loads) => {
      vi.useFakeTimers();
      show({ status: "paused" });
      const row = { event_type, status: "pending", ...none, next_attempt_at } as const;
      showLog([delivery(row)]);
      api.delivery.mockResolvedValue(deliveryDetail({ ...row, attempts: [] }));
      renderPage();
      await advance(0);
      fireEvent.click(screen.getByTestId("webhook-delivery-31"));
      await advance(0);
      await advance(30_000);
      expect(api.deliveries).toHaveBeenCalledTimes(loads);
      expect(api.delivery).toHaveBeenCalledTimes(loads);
    });

    describe("when it is paused during a request", () => {
      const due = { status: "pending", ...none, next_attempt_at: PAST } as const;
      const WAITS = "Waits until the webhook is turned on";

      const pauseWithOneDue = async () => {
        vi.useFakeTimers();
        showLog([delivery(due)]);
        api.delivery.mockResolvedValue(deliveryDetail({ ...due, attempts: [] }));
        api.update.mockResolvedValue(webhook({ status: "paused" }));
        renderPage();
        await advance(0);
        show({ status: "paused" });
        fireEvent.click(screen.getByRole("button", { name: "Actions" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "Pause" }));
        await advance(0);
        fireEvent.click(screen.getByTestId("webhook-delivery-31"));
        await advance(0);
        expect(screen.getAllByText(WAITS)).toHaveLength(2);
      };
      const finish = () => {
        const over = {
          status: "succeeded",
          last_status_code: 200,
          last_error_reason: null,
        } as const;
        showLog([delivery(over)]);
        api.delivery.mockResolvedValue(
          deliveryDetail({
            ...over,
            attempts: [attempt({ status_code: 200, error_reason: null })],
          }),
        );
      };
      const calls = () => [api.deliveries.mock.calls.length, api.delivery.mock.calls.length];

      it("shows the result of that request in the log and the dialog, and then stops", async () => {
        await pauseWithOneDue();
        await advance(45_000);
        finish();
        await advance(15_000);
        expect(screen.queryByText(WAITS)).not.toBeInTheDocument();
        expect(screen.getAllByText("Status 200")).toHaveLength(2);
        const before = calls();
        await advance(120_000);
        expect(calls()).toEqual(before);
      });

      it("stops when no request can be under way any more", async () => {
        await pauseWithOneDue();
        const before = calls();
        await advance(80_000);
        const after = calls();
        // Once more after the 60 seconds that the server gives a request.
        expect(after.map((count, index) => count - before[index])).toEqual([5, 5]);
        await advance(300_000);
        expect(calls()).toEqual(after);
        expect(screen.getAllByText(WAITS)).toHaveLength(2);
      });

      it("asks when the user comes back to the page later", async () => {
        await pauseWithOneDue();
        focusManager.setFocused(false);
        await advance(300_000);
        finish();
        focusManager.setFocused(true);
        await advance(0);
        expect(screen.queryByText(WAITS)).not.toBeInTheDocument();
        expect(screen.getAllByText("Status 200")).toHaveLength(2);
      });
    });

    it("shows no filters before it knows that there is something to filter", async () => {
      let finish = (_page: object) => {};
      api.deliveries.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      renderPage();
      await screen.findByText("Deliveries");
      const controls = () => [
        screen.queryByRole("combobox", { name: "Status" }),
        screen.queryByRole("button", { name: "Send failed again" }),
      ];
      expect(controls()).toEqual([null, null]);
      // They have their place already, so that the table does not move.
      expect(screen.getByTestId("webhook-delivery-status")).toBeInTheDocument();
      await act(async () => finish({ deliveries: [delivery()], total: 1 }));
      await screen.findByTestId("webhook-delivery-31");
      expect(controls()).not.toContain(null);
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

    it("shows a new delivery when the user comes back, also when none waits", async () => {
      vi.useFakeTimers();
      showLog([delivery()]);
      renderPage();
      await advance(0);
      focusManager.setFocused(false);
      showLog([delivery({ id: 32 }), delivery()]);
      await advance(1_000);
      focusManager.setFocused(true);
      await advance(0);
      expect(screen.getByTestId("webhook-delivery-32")).toBeInTheDocument();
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
      [1, "1 delivery was queued to be sent again."],
      [12, "12 deliveries were queued to be sent again."],
    ])("asks for the days and reports %i", async (resent, text) => {
      api.resendFailed.mockResolvedValue({ resent });
      renderPage();
      await open();
      expect(within(await dialog()).getByText(/This can be many requests\.$/)).toBeInTheDocument();
      expect(
        within(await dialog()).getByText("The period counts from when the event happened."),
      ).toBeInTheDocument();
      // A webhook is turned off after 5 days of failures, so 24 hours would leave most of it out.
      expect(screen.getByTestId("webhook-resend-days")).toHaveTextContent("Last 7 days");
      fireEvent.mouseDown(within(screen.getByTestId("webhook-resend-days")).getByRole("combobox"));
      expect((await screen.findAllByRole("option")).map((o) => o.textContent?.trim())).toEqual([
        "Last 24 hours",
        "Last 7 days",
        "Last 30 days",
      ]);
      fireEvent.click(screen.getByRole("option", { name: "Last 24 hours" }));
      expect(api.resendFailed).not.toHaveBeenCalled();
      await clickInDialog("Send again");
      await expectNoDialog();
      expect(api.resendFailed).toHaveBeenCalledExactlyOnceWith(7, 1);
      expect(screen.getByTestId("webhook-resent")).toHaveTextContent(text);
    });

    it("takes 7 days if nothing else is chosen", async () => {
      api.resendFailed.mockResolvedValue({ resent: 3 });
      renderPage();
      await open();
      await clickInDialog("Send again");
      await expectNoDialog();
      expect(api.resendFailed).toHaveBeenCalledExactlyOnceWith(7, 7);
    });

    it("sends them once after a double click", async () => {
      api.resendFailed.mockReturnValue(new Promise(() => {}));
      renderPage();
      await open();
      const button = within(await dialog()).getByRole("button", { name: "Send again" });
      act(() => {
        button.click();
        button.click();
      });
      await act(async () => {});
      expect(api.resendFailed).toHaveBeenCalledTimes(1);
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

    it("shows that the webhook was paused in another tab", async () => {
      renderPage();
      await open();
      await dialog();
      show({ status: "paused" });
      const text = "This webhook is paused or turned off. Turn it on first.";
      api.resendFailed.mockRejectedValue(refusal("webhook_off", text, undefined, 409));
      await clickInDialog("Send again");
      expect(await within(await dialog()).findByRole("alert")).toHaveTextContent(text);
      await waitFor(() => expect(screen.getByTestId("webhook-status")).toHaveTextContent("Paused"));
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
    });

    it("opens by keyboard, as its name is a button, and closes again", async () => {
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: "Risk updated" }));
      expect(await within(await dialog()).findByText("Risk updated")).toBeInTheDocument();
      await clickInDialog("Close");
      await expectNoDialog();
    });

    it("copies the body as it was sent, which the signature is for", async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("no"));
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
      const body = '{"id":"evt_01","data":{"n":1.0}}';
      api.delivery.mockResolvedValue(deliveryDetail({ body }));
      renderPage();
      await openDelivery();
      expect((await screen.findByTestId("webhook-delivery-body")).textContent).toBe(
        '{\n  "id": "evt_01",\n  "data": {\n    "n": 1\n  }\n}',
      );
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
      fireEvent.click(await screen.findByRole("button", { name: "Copied" }));
      expect(writeText).toHaveBeenCalledWith(body);
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the body.");
    });

    it.each([
      ["very large", JSON.stringify({ items: Array.from({ length: 20_000 }, (_, i) => `n${i}`) })],
      ["not JSON", "plain <b>text</b>"],
    ])("shows all of a body that is %s", async (_name, body) => {
      api.delivery.mockResolvedValue(deliveryDetail({ body }));
      renderPage();
      await openDelivery();
      const shown = (await screen.findByTestId("webhook-delivery-body")).textContent ?? "";
      expect(shown.replace(/\n */g, "").replace('"items": ', '"items":')).toBe(body);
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

    it("is sent again once after a double click, and again after a failure", async () => {
      let fail = (_error: Error) => {};
      api.resend.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
      renderPage();
      await openDelivery();
      await screen.findByTestId("webhook-attempt-0");
      const button = within(await dialog()).getByRole("button", { name: "Send again" });
      act(() => {
        button.click();
        button.click();
      });
      await act(async () => {});
      expect(api.resend).toHaveBeenCalledTimes(1);
      await act(async () => fail(ERROR_500));
      await within(await dialog()).findByRole("alert");
      await clickInDialog("Send again");
      await waitFor(() => expect(api.resend).toHaveBeenCalledTimes(2));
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

  describe("while webhooks are off for the organization", () => {
    const OFF = "Webhooks are off for your organization.";
    beforeEach(() => {
      api.settings.mockResolvedValue({ enabled: false });
    });

    it("still opens from a link, and says why nothing can be sent", async () => {
      renderPage();
      const test = await screen.findByTestId("webhook-send-test");
      expect(screen.getByText(OFF)).toBeInTheDocument();
      expect(test).toBeDisabled();
      expect(test).toHaveAccessibleDescription(OFF);
      const resend = await screen.findByTestId("webhook-resend-failed");
      expect(resend).toBeDisabled();
      expect(resend).toHaveAccessibleDescription(OFF);
    });

    it("leads to the list, where they are turned on", async () => {
      renderPage();
      fireEvent.click(
        await screen.findByRole("button", { name: "Turn them on in the list of webhooks" }),
      );
      expect(location()).toBe("/settings/webhooks");
      expect(await screen.findByRole("button", { name: "Turn on webhooks" })).toBeEnabled();
    });

    it("can be edited, paused and deleted, but not turned on", async () => {
      renderPage();
      fireEvent.click(await screen.findByTestId("webhook-actions"));
      for (const id of ["edit", "pause", "delete"]) {
        expect(await screen.findByTestId(`webhook-action-${id}`)).not.toHaveAttribute(
          "aria-disabled",
        );
      }
    });

    it("a paused one can't be turned on", async () => {
      show({ status: "paused" });
      renderPage();
      fireEvent.click(await screen.findByTestId("webhook-actions"));
      expect(await screen.findByTestId("webhook-action-turn-on")).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      expect(screen.queryByText("Turn the webhook on first.")).not.toBeInTheDocument();
    });

    it("a delivery can be read, not sent again", async () => {
      renderPage();
      fireEvent.click(await screen.findByTestId("webhook-delivery-31"));
      await screen.findByTestId("webhook-attempt-0");
      const modal = within(screen.getByRole("dialog"));
      expect(modal.getByRole("button", { name: "Send again" })).toBeDisabled();
      expect(modal.getByText("Turn on webhooks for your organization first.")).toBeInTheDocument();
    });

    it("the page waits for the switch, so that no button changes after it is shown", async () => {
      api.settings.mockReturnValue(new Promise(() => {}));
      renderPage();
      await act(async () => {});
      expect(screen.getByLabelText("Loading the webhook")).toBeInTheDocument();
      expect(screen.queryByTestId("webhook-send-test")).not.toBeInTheDocument();
    });

    it("the page is shown when the switch can't be read, and the server decides", async () => {
      api.settings.mockRejectedValue(ERROR_500);
      renderPage();
      expect(await screen.findByTestId("webhook-send-test")).toBeEnabled();
      expect(screen.queryByText(OFF)).not.toBeInTheDocument();
    });

    it("is noticed when a test is refused", async () => {
      api.settings.mockResolvedValueOnce({ enabled: true });
      const message = "Turn on webhooks for your organization first.";
      api.test.mockRejectedValue(refusal("webhooks_off", message, undefined, 409));
      renderPage();
      fireEvent.click(await screen.findByTestId("webhook-send-test"));
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(await screen.findByText(OFF)).toBeInTheDocument();
    });
  });
});
