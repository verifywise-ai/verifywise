/**
 * The MCP tab in German, French and Spanish, through the real DOM translator
 * and dictionary (nothing about translation is mocked). Each case ends with the
 * translator's gap audit: whatever English text it could not find in the
 * dictionary fails the case. Commands, tool names and the server name are code
 * and stay as written.
 */

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import {
  LANGS,
  expectNoUntranslatedText,
  resetAudit,
  setLanguage,
  tr,
} from "../../../../test/i18nHelpers";
import { formatRelativeDate } from "../../../../application/utils/dateFormatter";

const TOOLS = [{ name: "list_risks" }, { name: "create_risk" }];
const SIGNED_IN = "2026-12-01T10:00:00.000Z";
const LAST_USED = "2026-12-08T10:00:00.000Z";

vi.mock("../../../../application/hooks/useMcpTools", () => ({
  useMcpTools: () => ({ data: TOOLS, isLoading: false, isError: false }),
}));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userId: 8 }),
}));
vi.mock("../../../../application/hooks/useMcpOAuth", () => ({
  useMcpConnections: () => ({
    data: [
      {
        id: 11,
        client_name: "Claude Code",
        organization_name: "Acme",
        created_at: SIGNED_IN,
        last_used_at: LAST_USED,
      },
    ],
    isLoading: false,
  }),
  useRevokeMcpConnection: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../../../../application/repository/tokens.repository", () => ({
  getApiTokens: vi.fn().mockResolvedValue({ data: { data: [] } }),
  createApiToken: vi.fn().mockResolvedValue({ data: { data: { token: "vw_token" } } }),
  revokeApiToken: vi.fn(),
}));
vi.mock("../McpConnect/McpCallLog", () => ({ default: () => null }));

import McpConnect from "../McpConnect";

const origin = window.location.origin;
/** Code, product and client names on the tab: never translated. */
const FIXTURES = new Set([
  "verifywise",
  "verifywise-test",
  "verifywise-prod",
  "/mcp",
  "already exists in user config",
  "Claude",
  "ChatGPT",
  "Claude Code",
  "list_risks",
  "create_risk",
  `${origin}/api/mcp`,
  "claude mcp remove verifywise -s user",
  `claude mcp add --transport http --scope user verifywise ${origin}/api/mcp`,
]);

afterAll(() => setLanguage("en"));

describe.each(LANGS)("the MCP tab in %s", (lang) => {
  beforeEach(async () => {
    await setLanguage(lang, true);
    resetAudit();
  });

  it("translates the steps, panels and copy buttons, and keeps commands as written", async () => {
    renderWithProviders(<McpConnect />);

    expect(await screen.findByText(tr(lang, "Tools it adds"))).toBeInTheDocument();
    tr(lang, "{count} tools for your account", { count: 2 });
    tr(lang, "{organization} · signed in {signedIn} · last used {lastUsed}", {
      organization: "Acme",
      signedIn: formatRelativeDate(SIGNED_IN, lang),
      lastUsed: formatRelativeDate(LAST_USED, lang),
    });
    tr(
      lang,
      "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.",
      { origin },
    );
    tr(lang, "{count} days", { count: 90 });

    // The commands keep their code type inside the translated sentence.
    const signInText = tr(
      lang,
      "In Claude Code, run {command}, choose {server} and authenticate. Your browser opens VerifyWise: check the organization and allow Claude Code. It stays signed in until you disconnect it under Connected clients.",
      { command: "/mcp", server: "verifywise" },
    );
    const signIn = screen.getByText(
      (_, node) => node?.tagName === "P" && node.textContent === signInText,
    );
    expect(within(signIn).getByText("/mcp")).toHaveProperty("tagName", "CODE");

    expect(
      screen.getByRole("button", { name: tr(lang, "Copy the sign-in command") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: tr(lang, "Copy the server URL") }),
    ).toBeInTheDocument();
    expect(screen.getByText(tr(lang, "{count} days", { count: 90 }))).toBeInTheDocument();

    await waitFor(() => expectNoUntranslatedText(lang, FIXTURES));
  });

  it("translates the token command block once a command is created", async () => {
    renderWithProviders(<McpConnect />);

    await userEvent.click(await screen.findByRole("button", { name: tr(lang, "Create command") }));

    expect(
      await screen.findByRole("button", { name: tr(lang, "Copy the add command") }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: tr(lang, "Copy the remove command") }),
    ).toHaveLength(2);
  });
});
