import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type { WebhookEndpoint } from "../../../../../application/repository/webhookEndpoints.repository";
import { cacheText, EVENT_TYPES, minutesAgo, refusal, webhook } from "./fixtures";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  types: vi.fn(),
  one: vi.fn(),
  create: vi.fn(),
  deliveries: vi.fn(),
  settings: vi.fn(),
  turn: vi.fn(),
}));
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEndpoints: () => api.list(),
  listWebhookEventTypes: () => api.types(),
  getWebhookEndpoint: (id: number) => api.one(id),
  createWebhookEndpoint: (input: unknown) => api.create(input),
  listWebhookDeliveries: () => api.deliveries(),
  getWebhookSettings: () => api.settings(),
  updateWebhookSettings: (enabled: boolean) => api.turn(enabled),
}));

import Webhooks from "../index";

const SECRET = "whsec_c2VjcmV0LW9mLXRoZS10ZXN0";
const TEN = Array.from({ length: 10 }, (_, i) => webhook({ id: i + 1, name: `Hook ${i + 1}` }));

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
}

const renderTab = (route = "/settings/webhooks") =>
  renderWithProviders(
    <>
      <Webhooks />
      <LocationProbe />
    </>,
    { route },
  );

const addButton = () => screen.findByRole("button", { name: "Add webhook" });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("the webhooks tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.settings.mockResolvedValue({ enabled: true });
    api.turn.mockImplementation(async (enabled: boolean) => ({ enabled }));
    api.list.mockResolvedValue([webhook()]);
    api.types.mockResolvedValue(EVENT_TYPES);
    api.deliveries.mockResolvedValue({ deliveries: [], total: 0 });
    api.one.mockImplementation(async (id: number) => webhook({ id }));
  });

  describe("the list", () => {
    it.each<[string, Partial<WebhookEndpoint>, string]>([
      ["was never used", {}, "No result yet"],
      ["delivered", { last_attempt_at: minutesAgo(2) }, "Delivered 2 minutes ago"],
      [
        "delivered after failures",
        { last_attempt_at: minutesAgo(2), failing_since: null, last_error_reason: null },
        "Delivered 2 minutes ago",
      ],
      [
        "failed",
        {
          last_attempt_at: minutesAgo(5),
          last_error_reason: "timeout",
          failing_since: minutesAgo(9),
        },
        "Failed 5 minutes ago: no answer within 15 seconds",
      ],
      [
        "failed for a reason this version does not know",
        { last_attempt_at: minutesAgo(5), last_error_reason: "quota" as never },
        "Failed 5 minutes ago: quota",
      ],
      [
        "is paused, whatever came before",
        { status: "paused", last_attempt_at: minutesAgo(2), last_error_reason: "dns" },
        "Paused",
      ],
      [
        "was turned off for failing",
        {
          status: "disabled",
          disabled_reason: "failing",
          last_attempt_at: minutesAgo(2),
          last_error_reason: "dns",
        },
        "Turned off: failing for at least 5 days",
      ],
      [
        "was turned off by a 410",
        { status: "disabled", disabled_reason: "gone" },
        "Turned off: the receiver answered 410 Gone",
      ],
      [
        "was turned off without a reason",
        { status: "disabled", disabled_reason: null },
        "Turned off",
      ],
    ])("shows a webhook that %s", async (_name, overrides, result) => {
      api.list.mockResolvedValue([webhook(overrides)]);
      renderTab();
      const cells = within(await screen.findByTestId("webhook-row-7")).getAllByRole("cell");
      expect(cells.slice(0, 4).map((cell) => cell.textContent)).toEqual([
        "Ticket system",
        "https://tickets.example.com/hooks",
        "2",
        result,
      ]);
    });

    it("opens a webhook by a click anywhere on its row, which shows an arrow", async () => {
      renderTab();
      const row = await screen.findByTestId("webhook-row-7");
      expect(row.querySelector("svg")).toBeInTheDocument();
      fireEvent.click(within(row).getByText("No result yet"));
      expect(screen.getByTestId("location")).toHaveTextContent("/settings/webhooks?webhook=7");
    });

    it("opens a webhook by keyboard, and goes back to the list", async () => {
      const user = userEvent.setup();
      renderTab();
      (await screen.findByRole("link", { name: "Ticket system" })).focus();
      await user.keyboard("{Enter}");
      expect(screen.getByTestId("location")).toHaveTextContent("/settings/webhooks?webhook=7");

      await user.click(await screen.findByRole("button", { name: "Back to webhooks" }));
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/settings\/webhooks$/);
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
    });

    it("opens the webhook of a direct link", async () => {
      renderTab("/settings/webhooks?webhook=7");
      expect(await screen.findByText("Ticket system")).toBeInTheDocument();
      expect(api.one).toHaveBeenCalledWith(7);
      expect(api.list).not.toHaveBeenCalled();
    });

    it("shows the list for a link that names no webhook", async () => {
      renderTab("/settings/webhooks?webhook=abc");
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
    });

    it("offers one way to add the first webhook", async () => {
      api.list.mockResolvedValue([]);
      renderTab();
      expect(await screen.findByText("No webhooks yet")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Add webhook" })).toHaveLength(1);
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
    });

    it("does not look empty while it loads", async () => {
      api.list.mockReturnValue(new Promise(() => {}));
      renderTab();
      expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
      expect(screen.queryByText("No webhooks yet")).not.toBeInTheDocument();
    });

    it("says that it could not load, with the server's reason, and tries again", async () => {
      api.list.mockRejectedValueOnce(
        new CustomException("x", 403, { message: "Forbidden", data: "Ask an Admin for access" }),
      );
      renderTab();
      expect(await screen.findByText("Ask an Admin for access")).toBeInTheDocument();
      expect(screen.queryByText("No webhooks yet")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Add webhook" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
    });

    it.each([
      ["when the server gives no reason", new Error("Network Error")],
      ["for a 500", new CustomException("x", 500, { error: "Internal server error" })],
    ])("says in its own words that it could not load %s", async (_when, error) => {
      api.list.mockRejectedValue(error);
      renderTab();
      expect(await screen.findByText("The webhooks could not be loaded.")).toBeInTheDocument();
    });

    it("can't add an eleventh webhook, and says why", async () => {
      api.list.mockResolvedValue(TEN);
      renderTab();
      const button = await addButton();
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription("You can add up to 10 webhooks.");
    });

    it("can add a tenth webhook", async () => {
      api.list.mockResolvedValue(TEN.slice(1));
      renderTab();
      expect(await addButton()).toBeEnabled();
      expect(screen.queryByText("You can add up to 10 webhooks.")).not.toBeInTheDocument();
    });
  });

  describe("webhooks on and off for the organization", () => {
    const OFF = "Webhooks are off for your organization.";
    const button = (name: string) => screen.queryByRole("button", { name });
    const turnOn = () => screen.findByRole("button", { name: "Turn on webhooks" });
    const openTurnOff = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Turn off webhooks" }));
      return within(await screen.findByRole("dialog"));
    };

    it("says that they are off, with one button, and keeps the webhooks readable", async () => {
      api.settings.mockResolvedValue({ enabled: false });
      renderTab();
      expect(await turnOn()).toBeEnabled();
      expect(screen.getByText(OFF)).toBeInTheDocument();
      expect(button("Add webhook")).not.toBeInTheDocument();
      expect(button("Turn off webhooks")).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole("link", { name: "Ticket system" }));
      expect(screen.getByTestId("location")).toHaveTextContent("?webhook=7");
    });

    it("does not speak of an empty list while they are off", async () => {
      api.settings.mockResolvedValue({ enabled: false });
      api.list.mockResolvedValue([]);
      renderTab();
      expect(await screen.findAllByRole("button", { name: "Turn on webhooks" })).toHaveLength(1);
      expect(screen.getByText(OFF)).toBeInTheDocument();
      expect(screen.queryByText("No webhooks yet")).not.toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
    });

    it("turns them on without asking, and then offers to add one", async () => {
      api.settings.mockResolvedValueOnce({ enabled: false });
      api.list.mockResolvedValue([]);
      renderTab();
      fireEvent.click(await turnOn());
      expect(await addButton()).toBeEnabled();
      expect(api.turn).toHaveBeenCalledExactlyOnceWith(true);
      expect(screen.queryByText(OFF)).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("a second click while it runs does nothing", async () => {
      api.settings.mockResolvedValue({ enabled: false });
      api.turn.mockReturnValue(new Promise(() => {}));
      renderTab();
      const on = await turnOn();
      fireEvent.click(on);
      fireEvent.click(on);
      await waitFor(() => expect(api.turn).toHaveBeenCalledTimes(1));
    });

    it.each([
      ["with a webhook", [webhook()]],
      ["without one", []],
    ])("puts the keyboard on the button to turn them off again, %s", async (_case, webhooks) => {
      api.settings.mockResolvedValueOnce({ enabled: false });
      api.list.mockResolvedValue(webhooks);
      renderTab();
      const on = await turnOn();
      on.focus();
      fireEvent.click(on);
      await waitFor(() => expect(button("Turn off webhooks")).toHaveFocus());
    });

    it.each([
      ["with a webhook", [webhook()]],
      ["without one", []],
    ])(
      "puts the keyboard on the button to turn them on again after the dialog, %s",
      async (_case, webhooks) => {
        api.settings.mockResolvedValueOnce({ enabled: true }).mockResolvedValue({ enabled: false });
        api.list.mockResolvedValue(webhooks);
        renderTab();
        (await screen.findByRole("button", { name: "Turn off webhooks" })).focus();
        const dialog = await openTurnOff();
        fireEvent.click(dialog.getByRole("button", { name: "Turn off webhooks" }));
        await waitFor(() => expect(button("Turn on webhooks")).toHaveFocus());
        expect(button("Turn on webhooks")).toBeEnabled();
      },
    );

    it("goes back to the button that opened the dialog after Cancel", async () => {
      renderTab();
      const off = await screen.findByRole("button", { name: "Turn off webhooks" });
      off.focus();
      const dialog = await openTurnOff();
      fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(off).toHaveFocus());
    });

    it("leaves the keyboard where the user moved it meanwhile", async () => {
      let answer: (settings: { enabled: boolean }) => void = () => {};
      api.settings.mockResolvedValueOnce({ enabled: false });
      api.turn.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      renderTab();
      fireEvent.click(await turnOn());
      const link = await screen.findByRole("link", { name: "Ticket system" });
      link.focus();
      await waitFor(() => expect(api.turn).toHaveBeenCalled());
      answer({ enabled: true });
      await screen.findByRole("button", { name: "Turn off webhooks" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(link).toHaveFocus();
    });

    it("says why they could not be turned on, and stays off", async () => {
      api.settings.mockResolvedValue({ enabled: false });
      api.turn.mockRejectedValue(new Error("Network Error"));
      renderTab();
      fireEvent.click(await turnOn());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Webhooks could not be turned on.",
      );
      expect(screen.getByText(OFF)).toBeInTheDocument();
    });

    it("asks before it turns them off, and says what happens", async () => {
      renderTab();
      const dialog = await openTurnOff();
      expect(
        dialog.getByText(
          "Nothing new is sent, and events that happen while webhooks are off are not sent later either. Deliveries that wait are cancelled. You can send those again once webhooks are back on. Your webhooks are kept.",
        ),
      ).toBeInTheDocument();
      fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(api.turn).not.toHaveBeenCalled();
    });

    it("turns them off", async () => {
      api.settings.mockResolvedValueOnce({ enabled: true }).mockResolvedValue({ enabled: false });
      renderTab();
      const dialog = await openTurnOff();
      fireEvent.click(dialog.getByRole("button", { name: "Turn off webhooks" }));
      expect(await screen.findByText(OFF)).toBeInTheDocument();
      expect(api.turn).toHaveBeenCalledExactlyOnceWith(false);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(await screen.findByTestId("webhook-row-7")).toBeInTheDocument();
    });

    it("keeps the dialog open with the reason when that fails", async () => {
      api.turn.mockRejectedValue(new CustomException("x", 500, { error: "Internal server error" }));
      renderTab();
      const dialog = await openTurnOff();
      fireEvent.click(dialog.getByRole("button", { name: "Turn off webhooks" }));
      expect(await dialog.findByRole("alert")).toHaveTextContent(
        "Webhooks could not be turned off.",
      );
      expect(screen.queryByText(OFF)).not.toBeInTheDocument();
    });

    it("can also be turned off without a webhook", async () => {
      api.list.mockResolvedValue([]);
      renderTab();
      expect(await screen.findByRole("button", { name: "Turn off webhooks" })).toBeEnabled();
      expect(await addButton()).toBeEnabled();
    });

    it.each(["settings", "list"] as const)(
      "shows neither state while the %s load",
      async (slow) => {
        api.settings.mockResolvedValue({ enabled: false });
        api[slow].mockReturnValue(new Promise(() => {}));
        renderTab();
        await waitFor(() => expect(api.settings).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
        expect(screen.queryByText(OFF)).not.toBeInTheDocument();
        for (const name of ["Turn on webhooks", "Turn off webhooks", "Add webhook"]) {
          expect(button(name)).not.toBeInTheDocument();
        }
      },
    );

    it("says that it could not load when only the switch is missing, and tries again", async () => {
      api.settings.mockRejectedValueOnce(new Error("Network Error"));
      renderTab();
      expect(await screen.findByText("The webhooks could not be loaded.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await addButton()).toBeEnabled();
      expect(screen.getByTestId("webhook-row-7")).toBeInTheDocument();
    });

    it("finds out when another Admin turned them off meanwhile", async () => {
      api.settings.mockResolvedValueOnce({ enabled: true }).mockResolvedValue({ enabled: false });
      const message = "Turn on webhooks for your organization first.";
      api.create.mockRejectedValue(refusal("webhooks_off", message, undefined, 409));
      renderTab();
      fireEvent.click(await addButton());
      await screen.findByLabelText("All events");
      type("Name", "New");
      type("Address", "https://new.example.com");
      fireEvent.click(screen.getByLabelText("Risk created"));
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Add webhook" }),
      );
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(await screen.findByText(OFF)).toBeInTheDocument();
    });
  });

  describe("adding a webhook", () => {
    const add = async () => {
      api.create.mockResolvedValue({ endpoint: webhook({ id: 12, name: "New" }), secret: SECRET });
      const rendered = renderTab();
      fireEvent.click(await addButton());
      await screen.findByLabelText("All events");
      type("Name", "New");
      type("Address", "https://new.example.com");
      fireEvent.click(screen.getByLabelText("Risk created"));
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Add webhook" }),
      );
      expect(await screen.findByLabelText("Signing secret")).toHaveValue(SECRET);
      return rendered;
    };

    it("shows the secret once, where the form was, and copies it", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
      try {
        await add();
        expect(screen.getAllByRole("dialog")).toHaveLength(1);
        expect(
          screen.getByText(
            "It is shown only once. If you lose it, you can replace it on the webhook's page.",
          ),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Copy secret" }));
        expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
        expect(writeText).toHaveBeenCalledExactlyOnceWith(SECRET);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("says so when the secret can't be copied", async () => {
      vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
      try {
        await add();
        fireEvent.click(screen.getByRole("button", { name: "Copy secret" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "Could not copy the secret. Select it and copy it yourself.",
        );
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("forgets the secret when it is closed, and opens the new webhook", async () => {
      const { queryClient } = await add();
      fireEvent.click(screen.getByRole("button", { name: "Done" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByTestId("location")).toHaveTextContent("/settings/webhooks?webhook=12");
      expect(document.documentElement.outerHTML).not.toContain(SECRET);
      // What is typed into a field is not in the HTML.
      const values = [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map(
        ({ value }) => value,
      );
      expect(values).not.toContain(SECRET);
      await waitFor(() => expect(cacheText(queryClient)).not.toContain(SECRET));
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(SECRET);
    });

    it("keeps the secret out of the query cache even while it is shown", async () => {
      const { queryClient } = await add();
      await waitFor(() => expect(cacheText(queryClient)).not.toContain(SECRET));
      expect(screen.getByLabelText("Signing secret")).toHaveValue(SECRET);
    });
  });
});
