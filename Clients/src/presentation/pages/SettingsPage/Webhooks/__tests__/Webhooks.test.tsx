import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type { WebhookEndpoint } from "../../../../../application/repository/webhookEndpoints.repository";
import { cacheText, EVENT_TYPES, minutesAgo, webhook } from "./fixtures";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  types: vi.fn(),
  one: vi.fn(),
  create: vi.fn(),
  deliveries: vi.fn(),
}));
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEndpoints: () => api.list(),
  listWebhookEventTypes: () => api.types(),
  getWebhookEndpoint: (id: number) => api.one(id),
  createWebhookEndpoint: (input: unknown) => api.create(input),
  listWebhookDeliveries: () => api.deliveries(),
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
    api.list.mockResolvedValue([webhook()]);
    api.types.mockResolvedValue(EVENT_TYPES);
    api.deliveries.mockResolvedValue({ deliveries: [], total: 0 });
    api.one.mockImplementation(async (id: number) => webhook({ id }));
  });

  describe("the list", () => {
    it.each<[string, Partial<WebhookEndpoint>, string]>([
      ["was never used", {}, "Nothing sent yet"],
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
      fireEvent.click(within(row).getByText("Nothing sent yet"));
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
