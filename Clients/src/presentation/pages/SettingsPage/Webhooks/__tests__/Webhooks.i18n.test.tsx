import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import {
  expectNoUntranslatedText,
  LANGS,
  plain,
  resetAudit,
  setLanguage,
  tr,
} from "../../../../../test/i18nHelpers";
import { formatRelativeDate } from "../../../../../application/utils/dateFormatter";
import {
  attempt,
  delivery,
  deliveryDetail,
  EVENT_TYPES,
  minutesAgo,
  refusal,
  webhook,
} from "./fixtures";

const FAILED_AT = minutesAgo(5);
// Named as a word of the dictionary: a name must stay as it was typed.
const WEBHOOKS = [
  webhook({ id: 1, name: "Risks", last_attempt_at: FAILED_AT, last_error_reason: "timeout" }),
  webhook({ id: 2, name: "Hook B", status: "disabled", disabled_reason: "gone" }),
];

const OLD_SECRET_ENDS = new Date(2027, 0, 2, 10, 15);
const OPENED = webhook({
  id: 3,
  name: "Risks",
  status: "paused",
  last_attempt_at: FAILED_AT,
  last_error_reason: "dns",
  previous_secret_expires_at: OLD_SECRET_ENDS.toISOString(),
});
const STARTED = new Date(2027, 0, 1, 9, 30, 15);
const ATTEMPTS = [
  attempt({ started_at: STARTED.toISOString(), manual: true }),
  attempt({ started_at: STARTED.toISOString(), status_code: null, error_reason: "timeout" }),
];

const NEXT = new Date(2099, 0, 2, 11, 45);
/** On, failing, with a delivery that waits for its next attempt. */
const FAILING = webhook({
  id: 4,
  last_attempt_at: FAILED_AT,
  last_error_reason: "dns",
  failing_since: new Date(2026, 11, 30, 8, 5).toISOString(),
});
const RETRIED = {
  status: "pending",
  created_at: FAILED_AT,
  next_attempt_at: NEXT.toISOString(),
} as const;

const create = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => vi.fn());
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEndpoints: async () => WEBHOOKS,
  listWebhookEventTypes: async () => EVENT_TYPES,
  createWebhookEndpoint: create,
  getWebhookSettings: settings,
  getWebhookEndpoint: async (id: number) => (id === 4 ? FAILING : OPENED),
  listWebhookDeliveries: async (id: number) => ({
    deliveries: [delivery(id === 4 ? RETRIED : { created_at: FAILED_AT })],
    total: 1,
  }),
  getWebhookDelivery: async () => deliveryDetail({ attempts: ATTEMPTS }),
}));

import Webhooks from "../index";

describe.each(LANGS)("the webhooks tab in %s", (lang) => {
  beforeEach(async () => {
    await setLanguage(lang, true);
    resetAudit();
    settings.mockResolvedValue({ enabled: true });
  });
  afterAll(() => setLanguage("en"));

  it("has no English text in the list and the form, and leaves names alone", async () => {
    // As the server answers where it has no texts in the language.
    create.mockRejectedValue(
      refusal("address_refused", "This address can't be used.", "credentials"),
    );
    renderWithProviders(<Webhooks />, { route: "/settings/webhooks" });

    expect(await screen.findByRole("link", { name: "Risks" })).toBeInTheDocument();
    expect(
      screen.getByText(
        tr(lang, "Failed {time}: {reason}", {
          time: formatRelativeDate(FAILED_AT, lang),
          reason: tr(lang, "no answer within 15 seconds"),
        }),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        tr(lang, "Turned off: {reason}", { reason: tr(lang, "the receiver answered 410 Gone") }),
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("add-webhook"));
    fireEvent.click(await screen.findByRole("checkbox", { name: tr(lang, "All events") }));
    fireEvent.click(screen.getByTestId("webhook-advanced"));
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(tr(lang, label)), { target: { value } });
    type("Name", "A");
    type("Address", "https://u:p@a.example.com");
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    const message = `${tr(lang, "This address can't be used.")} ${tr(lang, "Remove the user name and password from the address.")}`;
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() =>
      expectNoUntranslatedText(
        lang,
        new Set([message, "Hook B", WEBHOOKS[0].url, "2", "https://"]),
      ),
    );
  });

  it("has no English text while webhooks are off, and when they are turned off", async () => {
    const { unmount } = renderWithProviders(<Webhooks />, { route: "/settings/webhooks" });
    fireEvent.click(await screen.findByTestId("turn-webhooks-off"));
    expect(await screen.findByRole("dialog")).toHaveTextContent(tr(lang, "Turn off webhooks?"));
    const names = new Set([
      "Hook B",
      WEBHOOKS[0].url,
      "2",
      tr(lang, "Failed {time}: {reason}", {
        time: formatRelativeDate(FAILED_AT, lang),
        reason: tr(lang, "no answer within 15 seconds"),
      }),
      tr(lang, "Turned off: {reason}", { reason: tr(lang, "the receiver answered 410 Gone") }),
    ]);
    await waitFor(() => expectNoUntranslatedText(lang, names));
    unmount();

    settings.mockResolvedValue({ enabled: false });
    renderWithProviders(<Webhooks />, { route: "/settings/webhooks" });
    expect(await screen.findByTestId("turn-webhooks-on")).toHaveTextContent(
      tr(lang, "Turn on webhooks"),
    );
    await waitFor(() => expectNoUntranslatedText(lang, names));
  });

  it("has no English text on the page of a webhook and in its dialogs", async () => {
    renderWithProviders(<Webhooks />, { route: "/settings/webhooks?webhook=3" });
    const ago = formatRelativeDate(FAILED_AT, lang);
    const sentence = (text: string) =>
      plain(text.charAt(0).toLocaleUpperCase(lang) + text.slice(1));
    const answer = sentence(tr(lang, "the receiver answered with status {code}", { code: 500 }));
    expect(
      await screen.findByText(
        tr(lang, "Failed {time}: {reason}", {
          time: ago,
          reason: tr(lang, "the host name could not be found"),
        }),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        tr(lang, "The old secret still works until {time}.", {
          time: "02-01-2027, 10:15",
        }),
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(answer)).toBeInTheDocument();

    const button = (name: string) => screen.findByRole("button", { name: tr(lang, name) });
    const closeDialog = async (name: string) => {
      fireEvent.click(await button(name));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    };
    for (const [action, title] of [
      ["turn-on", "Turn on this webhook?"],
      ["replace-secret", "Replace the signing secret?"],
      ["delete", "Delete this webhook?"],
    ]) {
      fireEvent.click(screen.getByTestId("webhook-actions"));
      fireEvent.click(await screen.findByTestId(`webhook-action-${action}`));
      expect(await screen.findByRole("dialog")).toHaveTextContent(tr(lang, title));
      await closeDialog("Cancel");
    }
    fireEvent.click(screen.getByTestId("webhook-stop-old-secret"));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      tr(lang, "Stop the old secret now?"),
    );
    await closeDialog("Cancel");

    fireEvent.click(screen.getByTestId("webhook-delivery-31"));
    expect(await screen.findByTestId("webhook-attempt-1")).toHaveTextContent(
      sentence(tr(lang, "no answer within 15 seconds")),
    );
    expect(screen.getByText(tr(lang, "Sent again by a person"))).toBeInTheDocument();
    await waitFor(() =>
      expectNoUntranslatedText(lang, new Set([ago, "01-01-2027, 09:30:15", "120 ms", OPENED.url])),
    );
  });

  it("has no English text for a webhook that fails and a delivery that waits", async () => {
    renderWithProviders(<Webhooks />, { route: "/settings/webhooks?webhook=4" });
    expect(await screen.findByTestId("webhook-failing")).toHaveTextContent(
      tr(
        lang,
        "No event has been delivered since {time}. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.",
        { time: "30-12-2026, 08:05" },
      ),
    );
    expect(
      await screen.findByText(tr(lang, "Next attempt: {time}", { time: "02-01-2099, 11:45" })),
    ).toBeInTheDocument();
    const reason = tr(lang, "the host name could not be found");
    const time = formatRelativeDate(FAILED_AT, lang);
    expect(
      screen.getByText(tr(lang, "Failed {time}: {reason}", { time, reason })),
    ).toBeInTheDocument();
    const answer = tr(lang, "the receiver answered with status {code}", { code: 500 });
    const sentence = plain(answer.charAt(0).toLocaleUpperCase(lang) + answer.slice(1));
    expect(screen.getByText(sentence)).toBeInTheDocument();
    await waitFor(() => expectNoUntranslatedText(lang, new Set([time, FAILING.url, FAILING.name])));
  });
});
