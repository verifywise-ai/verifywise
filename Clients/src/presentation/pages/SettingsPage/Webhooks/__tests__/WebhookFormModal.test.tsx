import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type { WebhookEndpoint } from "../../../../../application/repository/webhookEndpoints.repository";
import { cacheText, EVENT_TYPES, eventTypes, refusal, webhook } from "./fixtures";

const api = vi.hoisted(() => ({ types: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEventTypes: () => api.types(),
  createWebhookEndpoint: (input: unknown) => api.create(input),
  updateWebhookEndpoint: (id: number, update: unknown) => api.update(id, update),
}));

import WebhookFormModal from "../WebhookFormModal";

const NEEDS_VALUE = "Enter the header value again, because the address changed.";
const STORED = "A value is stored. Leave empty to keep it.";
const ONLY_SPACES = "Enter a header value that is not only spaces.";
const TO_REMOVE = "To remove the header, leave its name empty.";
const HEADER_NAME_ADVICE =
  "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.";
const withHeader = (overrides: Partial<WebhookEndpoint> = {}) =>
  webhook({ header_name: "Authorization", has_header_value: true, ...overrides });

const onClose = vi.fn();
const onCreated = vi.fn();

const open = async (stored?: WebhookEndpoint) => {
  const rendered = renderWithProviders(
    <WebhookFormModal webhook={stored} onClose={onClose} onCreated={onCreated} />,
  );
  await screen.findByLabelText("All events");
  return rendered;
};
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const box = (name: string) => screen.getByRole("checkbox", { name });
const openAdvanced = () => fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
const add = () => fireEvent.click(screen.getByRole("button", { name: "Add webhook" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const fillIn = () => {
  type("Name", " Catalogue ");
  type("Address", " https://new.example.com/in ");
  fireEvent.click(box("Risk created"));
};

describe("the webhook form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.types.mockResolvedValue(EVENT_TYPES);
    api.create.mockResolvedValue({ endpoint: webhook({ id: 12 }), secret: "whsec_x" });
    api.update.mockImplementation(async (id: number) => webhook({ id }));
  });

  describe("events", () => {
    it("are grouped by record type, with a box for each group", async () => {
      await open();
      const group = screen.getByRole("group", { name: "Risks" });
      expect(
        within(group)
          .getAllByRole("checkbox")
          .map((input) => input.getAttribute("aria-label")),
      ).toEqual(["Risks", "Risk created", "Risk updated", "Risk deleted"]);

      fireEvent.click(box("Risks"));
      expect(box("Risk created")).toBeChecked();
      expect(box("Risk deleted")).toBeChecked();
      expect(box("Use case created")).not.toBeChecked();
      expect(box("All events")).toHaveAttribute("data-indeterminate", "true");

      fireEvent.click(box("Risk updated"));
      expect(box("Risks")).not.toBeChecked();
      expect(box("Risks")).toHaveAttribute("data-indeterminate", "true");
      fireEvent.click(box("Risks"));
      expect(box("Risk updated")).toBeChecked();
      fireEvent.click(box("Risks"));
      expect(box("Risk created")).not.toBeChecked();
    });

    it("can all be picked at once: those there are today, as the hint says", async () => {
      await open();
      expect(box("All events")).toHaveAccessibleDescription(
        "Events that VerifyWise adds later are not included.",
      );
      fillIn();
      fireEvent.click(box("All events"));
      add();
      await waitFor(() => expect(api.create).toHaveBeenCalled());
      expect(api.create.mock.calls[0][0].event_types).toEqual(EVENT_TYPES.map(({ type }) => type));
    });

    it("of a newer server are shown by their raw names", async () => {
      api.types.mockResolvedValue(
        eventTypes("risk.created", "risk.archived", "contract.created", "constructor.created"),
      );
      await open();
      expect(
        within(screen.getByRole("group", { name: "Risks" })).getByText("risk.archived"),
      ).toBeVisible();
      fireEvent.click(
        within(screen.getByRole("group", { name: "contract" })).getByLabelText("contract.created"),
      );
      expect(box("constructor.created")).toBeInTheDocument();
      type("Name", "A");
      type("Address", "https://a.example.com");
      add();
      await waitFor(() => expect(api.create).toHaveBeenCalled());
      expect(api.create.mock.calls[0][0].event_types).toEqual(["contract.created"]);
    });

    it("that can't be loaded don't look like none, and can be tried again", async () => {
      api.types.mockRejectedValueOnce(new Error("Network Error"));
      renderWithProviders(<WebhookFormModal onClose={onClose} onCreated={onCreated} />);
      expect(await screen.findByText("The events could not be loaded.")).toBeInTheDocument();
      type("Name", "Kept");
      expect(screen.getByRole("button", { name: "Add webhook" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByLabelText("All events")).toBeInTheDocument();
      expect(screen.getByLabelText("Name")).toHaveValue("Kept");
      expect(api.create).not.toHaveBeenCalled();
    });
  });

  describe("adding", () => {
    it("sends what was entered, without a header", async () => {
      await open();
      expect(screen.queryByLabelText("Header name")).not.toBeInTheDocument();
      fillIn();
      add();
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
      expect(api.create).toHaveBeenCalledExactlyOnceWith({
        name: "Catalogue",
        url: "https://new.example.com/in",
        event_types: ["risk.created"],
      });
      expect(onCreated.mock.calls[0][0]).toMatchObject({ secret: "whsec_x", endpoint: { id: 12 } });
    });

    it("sends the header under Advanced, and hides its value", async () => {
      await open();
      fillIn();
      openAdvanced();
      type("Header name", " Authorization ");
      type("Header value", "Bearer abc ");
      expect(screen.getByLabelText("Header value")).toHaveAttribute("type", "password");
      add();
      await waitFor(() => expect(api.create).toHaveBeenCalled());
      expect(api.create.mock.calls[0][0].header).toEqual({
        name: "Authorization",
        value: "Bearer abc",
      });
    });

    it("names every problem at its field, moves to the first, and sends nothing", async () => {
      await open();
      add();
      expect(screen.getByLabelText("Name")).toHaveAccessibleDescription(
        "Enter a name of up to 255 characters.",
      );
      expect(screen.getByLabelText("Address")).toHaveAccessibleDescription(
        "Enter an address that starts with https://",
      );
      expect(screen.getByText("Choose at least one event.")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());

      type("Name", "A");
      expect(screen.queryByText("Enter a name of up to 255 characters.")).not.toBeInTheDocument();
      expect(screen.getByText("Choose at least one event.")).toBeInTheDocument();
      expect(api.create).not.toHaveBeenCalled();
    });

    it.each(["http://a.example.com", "a.example.com", "ftp://a"])(
      "does not take the address %s",
      async (address) => {
        await open();
        fillIn();
        type("Address", address);
        add();
        expect(screen.getByText("Enter an address that starts with https://")).toBeInTheDocument();
        expect(api.create).not.toHaveBeenCalled();
      },
    );

    it("counts a name as the server does", async () => {
      await open();
      fillIn();
      type("Name", "😀".repeat(255));
      add();
      await waitFor(() => expect(api.create).toHaveBeenCalledOnce());
    });

    it("does not take half a header", async () => {
      await open();
      fillIn();
      openAdvanced();
      type("Header name", "X-Key");
      add();
      expect(screen.getByText("Enter a header value.")).toBeInTheDocument();
      type("Header name", "");
      type("Header value", "abc");
      add();
      expect(screen.getByText("Enter a header name.")).toBeInTheDocument();
      expect(api.create).not.toHaveBeenCalled();
    });

    it.each(["X-Key", ""])(
      "does not take a header value of only spaces, with the name '%s'",
      async (headerName) => {
        await open();
        fillIn();
        openAdvanced();
        type("Header name", headerName);
        type("Header value", "   ");
        add();
        expect(screen.getByLabelText("Header value")).toHaveAccessibleDescription(ONLY_SPACES);
        expect(api.create).not.toHaveBeenCalled();
      },
    );

    it("can't be closed or sent twice while it is saving", async () => {
      api.create.mockReturnValue(new Promise(() => {}));
      await open();
      fillIn();
      add();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Add webhook" })).toBeDisabled(),
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onClose).not.toHaveBeenCalled();
      expect(api.create).toHaveBeenCalledOnce();
    });
  });

  describe("a refusal by the server", () => {
    it.each([
      ["invalid_name", "Enter a name of up to 255 characters.", "Name"],
      ["not_https", "Enter an address that starts with https://", "Address"],
      [
        "header_name_refused",
        "This header name can't be used.",
        "Header name",
        `This header name can't be used. ${HEADER_NAME_ADVICE}`,
      ],
      ["header_value_refused", "This header value can't be used.", "Header value"],
      ["header_value_needed", NEEDS_VALUE, "Header value"],
    ])("%s is shown at its field", async (code, message, label, text = message) => {
      api.create.mockRejectedValue(refusal(code, message));
      await open();
      fillIn();
      add();
      await screen.findByText(text);
      expect(screen.getByLabelText(label).getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(text);
      expect(screen.getByLabelText("Name")).toHaveValue(" Catalogue ");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("no_events is shown at the events", async () => {
      api.create.mockRejectedValue(refusal("no_events", "Choose at least one event."));
      await open();
      fillIn();
      add();
      await screen.findByText("Choose at least one event.");
      expect(screen.getByRole("group", { name: "Events" })).toHaveAccessibleDescription(
        "Choose at least one event.",
      );
    });

    it.each([
      [
        "credentials",
        "This address can't be used. Remove the user name and password from the address.",
      ],
      [
        "blocked-address",
        "This address can't be used. Enter the address of another system, not localhost or a protected internal address.",
      ],
      [
        "invalid-url",
        "This address can't be used. Enter a full address of up to 2048 characters, such as https://example.com/webhooks.",
      ],
      ["something-new", "This address can't be used."],
    ])("address_refused for %s says what to change", async (reason, text) => {
      api.create.mockRejectedValue(
        refusal("address_refused", "This address can't be used.", reason),
      );
      await open();
      fillIn();
      add();
      await waitFor(() =>
        expect(screen.getByLabelText("Address")).toHaveAccessibleDescription(text),
      );
    });

    it.each([
      [
        refusal("too_many_webhooks", "You can add up to 10 webhooks."),
        "You can add up to 10 webhooks.",
      ],
      [refusal("new_code", "Not like this."), "Not like this."],
      [
        new CustomException("x", 403, { data: "You can't manage webhooks" }),
        "You can't manage webhooks",
      ],
      [
        new CustomException("x", 500, { error: "Internal server error" }),
        "Something went wrong, please try again",
      ],
      [new Error("Network Error"), "Something went wrong, please try again"],
    ])("without a field is shown as a message, and what was typed stays", async (error, text) => {
      api.create.mockRejectedValueOnce(error);
      await open();
      fillIn();
      add();
      expect(await screen.findByTestId("webhook-form-error")).toHaveTextContent(text);
      expect(screen.getByLabelText("Address")).toHaveValue(" https://new.example.com/in ");
      expect(box("Risk created")).toBeChecked();

      add();
      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    });
  });

  describe("editing", () => {
    it("shows what is stored", async () => {
      await open(webhook());
      expect(screen.getByLabelText("Name")).toHaveValue("Ticket system");
      expect(screen.getByLabelText("Address")).toHaveValue("https://tickets.example.com/hooks");
      expect(box("Risk updated")).toBeChecked();
      expect(box("Risk deleted")).not.toBeChecked();
    });

    it.each<[string, () => void, object]>([
      ["the name", () => type("Name", "Other"), { name: "Other" }],
      [
        "the address",
        () => type("Address", "https://b.example.com"),
        { url: "https://b.example.com" },
      ],
      [
        "the events",
        () => fireEvent.click(box("Use case created")),
        { event_types: ["use_case.created", "risk.created", "risk.updated"] },
      ],
    ])("sends only %s when only that changed", async (_name, change, update) => {
      await open(webhook());
      change();
      save();
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(api.update).toHaveBeenCalledExactlyOnceWith(7, update);
    });

    it("sends nothing when nothing changed", async () => {
      await open(withHeader());
      type("Name", " Ticket system ");
      save();
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(api.update).not.toHaveBeenCalled();
    });

    it.each([
      [
        "at its field",
        refusal("invalid_name", "Enter a name of up to 255 characters."),
        "Enter a name of up to 255 characters.",
      ],
      [
        "as a message",
        new CustomException("x", 500, { error: "Internal server error" }),
        "Something went wrong, please try again",
      ],
    ])(
      "stays open with what was typed when it fails, and says so %s",
      async (_where, error, text) => {
        let fail = (_reason: unknown) => {};
        api.update.mockReturnValueOnce(
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
        );
        await open(webhook());
        type("Name", "Other");
        fireEvent.click(box("Use case created"));
        save();
        await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
        expect(onClose).not.toHaveBeenCalled();

        fail(error);
        expect(await screen.findByText(text)).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
        expect(onCreated).not.toHaveBeenCalled();
        expect(screen.getByLabelText("Name")).toHaveValue("Other");
        expect(box("Use case created")).toBeChecked();

        save();
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      },
    );

    it("checks the address only when it changed", async () => {
      await open(webhook({ url: "http://127.0.0.1:4000/hooks" }));
      type("Name", "Other");
      save();
      await waitFor(() => expect(api.update).toHaveBeenCalledWith(7, { name: "Other" }));

      type("Address", "http://127.0.0.1:4001/hooks");
      save();
      expect(screen.getByLabelText("Address")).toHaveAccessibleDescription(
        "Enter an address that starts with https://",
      );
      expect(api.update).toHaveBeenCalledOnce();
    });

    it("can change the name while the events can't be loaded", async () => {
      api.types.mockRejectedValue(new Error("Network Error"));
      renderWithProviders(<WebhookFormModal webhook={webhook()} onClose={onClose} />);
      await screen.findByText("The events could not be loaded.");
      type("Name", "Other");
      save();
      await waitFor(() => expect(api.update).toHaveBeenCalledWith(7, { name: "Other" }));
    });

    it("keeps to what was stored when the form opened, so a change by another person stays", async () => {
      const { rerender } = await open(webhook());
      rerender(
        <WebhookFormModal webhook={webhook({ name: "Renamed elsewhere" })} onClose={onClose} />,
      );
      fireEvent.click(box("Use case created"));
      save();
      await waitFor(() => expect(api.update).toHaveBeenCalled());
      expect(Object.keys(api.update.mock.calls[0][1])).toEqual(["event_types"]);
    });
  });

  describe("a stored header", () => {
    it("is shown by its name, and its value only as stored", async () => {
      await open(withHeader());
      expect(screen.getByLabelText("Header name")).toHaveValue("Authorization");
      expect(screen.getByLabelText("Header value")).toHaveValue("");
      expect(screen.getByLabelText("Header value")).toHaveAccessibleDescription(STORED);
    });

    it("says how to remove it, which a form without one does not", async () => {
      const { unmount } = await open(withHeader());
      expect(screen.getByLabelText("Header name")).toHaveAccessibleDescription(TO_REMOVE);
      unmount();
      await open(webhook());
      openAdvanced();
      expect(screen.getByLabelText("Header name")).toBeInTheDocument();
      expect(screen.queryByText(TO_REMOVE)).not.toBeInTheDocument();
    });

    it("does not get a value of only spaces", async () => {
      await open(withHeader());
      type("Header value", "  ");
      save();
      expect(screen.getByLabelText("Header value")).toHaveAccessibleDescription(ONLY_SPACES);
      expect(api.update).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("needs its value again for another address, and says so before saving", async () => {
      await open(withHeader());
      type("Address", "https://b.example.com");
      expect(screen.getByLabelText("Header value")).toHaveAccessibleDescription(NEEDS_VALUE);
      expect(screen.queryByText(STORED)).not.toBeInTheDocument();
      save();
      expect(api.update).not.toHaveBeenCalled();

      type("Header value", "new");
      expect(screen.queryByText(NEEDS_VALUE)).not.toBeInTheDocument();
      save();
      await waitFor(() => expect(api.update).toHaveBeenCalled());
      expect(api.update).toHaveBeenCalledWith(7, {
        url: "https://b.example.com",
        header: { name: "Authorization", value: "new" },
      });
    });

    it("opens Advanced again when the address changes while it is closed", async () => {
      await open(withHeader());
      openAdvanced();
      expect(screen.queryByLabelText("Header value")).not.toBeInTheDocument();
      type("Address", "https://b.example.com");
      expect(screen.getByText(NEEDS_VALUE)).toBeInTheDocument();
    });

    it("does not need its value when the address is changed back", async () => {
      await open(withHeader());
      type("Address", "https://b.example.com");
      type("Address", "https://tickets.example.com/hooks");
      expect(screen.getByLabelText("Header value")).toHaveAccessibleDescription(STORED);
    });

    it.each<[string, () => void, object]>([
      ["a new value", () => type("Header value", "new"), { name: "Authorization", value: "new" }],
      ["a new name, keeping the value", () => type("Header name", "X-Key"), { name: "X-Key" }],
    ])("can get %s", async (_name, change, header) => {
      await open(withHeader());
      change();
      save();
      await waitFor(() => expect(api.update).toHaveBeenCalledWith(7, { header }));
    });

    it("is removed by emptying its name, also together with the address", async () => {
      await open(withHeader());
      type("Header name", "");
      type("Address", "https://b.example.com");
      save();
      await waitFor(() =>
        expect(api.update).toHaveBeenCalledWith(7, { url: "https://b.example.com", header: null }),
      );
    });

    it("does not stay in the query cache after the form is closed", async () => {
      const { queryClient, unmount } = await open(withHeader());
      type("Header value", "top-secret");
      save();
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      unmount();
      await waitFor(() => expect(cacheText(queryClient)).not.toContain("top-secret"));
    });
  });
});
