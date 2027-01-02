/**
 * The SSO setup hint in German, French and Spanish, through the real DOM
 * translator and dictionary. The hint ends with this deployment's callback
 * URL, which the alert splits out as a link: the words either side must still
 * be translated, and the translator's gap audit must not record them.
 */

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import {
  LANGS,
  expectNoUntranslatedText,
  resetAudit,
  setLanguage,
  tr,
} from "../../../../../test/i18nHelpers";
import { translations } from "../../../../../test/i18nDictionaries";

vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ organizationId: null }),
}));
vi.mock("../../../../../application/repository/ssoConfig.repository", () => ({
  GetSsoConfig: vi.fn(),
  UpdateSsoConfig: vi.fn(),
  ToggleSsoStatus: vi.fn(),
}));

import SsoConfigTab from "../SsoConfigTab";

const HINT =
  "Need help finding these values? Visit Azure Portal → Microsoft Entra ID → App registrations → [Your App]. Under Authentication → Redirect URIs, register exactly this URL: {url}";
const url = `${window.location.origin}/auth/microsoft/callback`;
const shown = url.length > 25 ? `${url.substring(0, 25)}...` : url;

afterAll(() => setLanguage("en"));

describe.each(LANGS)("the SSO setup hint in %s", (lang) => {
  beforeEach(async () => {
    await setLanguage(lang, true);
    resetAudit();
  });

  it("is translated around the callback URL", async () => {
    renderWithProviders(<SsoConfigTab />);
    const [before, after] = translations[lang][HINT].split("{url}");

    const hint = await screen.findByText(
      (_, node) => node?.tagName === "P" && Boolean(node.textContent?.startsWith(before)),
    );
    expect(hint).toHaveTextContent(`${before}${shown}${after}`.trim());
    tr(lang, HINT, { url });

    expectNoUntranslatedText(lang, new Set([shown]));
  });
});
