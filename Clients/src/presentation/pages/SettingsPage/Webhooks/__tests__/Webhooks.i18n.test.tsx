import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import {
  expectNoUntranslatedText,
  LANGS,
  resetAudit,
  setLanguage,
  tr,
} from "../../../../../test/i18nHelpers";
import { formatRelativeDate } from "../../../../../application/utils/dateFormatter";
import { EVENT_TYPES, minutesAgo, refusal, webhook } from "./fixtures";

const FAILED_AT = minutesAgo(5);
// Named as a word of the dictionary: a name must stay as it was typed.
const WEBHOOKS = [
  webhook({ id: 1, name: "Risks", last_attempt_at: FAILED_AT, last_error_reason: "timeout" }),
  webhook({ id: 2, name: "Hook B", status: "disabled", disabled_reason: "gone" }),
];

const create = vi.hoisted(() => vi.fn());
vi.mock("../../../../../application/repository/webhookEndpoints.repository", async (original) => ({
  ...(await original<object>()),
  listWebhookEndpoints: async () => WEBHOOKS,
  listWebhookEventTypes: async () => EVENT_TYPES,
  createWebhookEndpoint: create,
}));

import Webhooks from "../index";

describe.each(LANGS)("the webhooks tab in %s", (lang) => {
  beforeEach(async () => {
    await setLanguage(lang, true);
    resetAudit();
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
});
