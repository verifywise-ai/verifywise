import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { McpCallEntry } from "../../../../../domain/types/McpCallLog";

vi.mock("../../../../../application/repository/mcpCallLog.repository", () => ({
  getMcpCalls: vi.fn(),
}));

import { getMcpCalls } from "../../../../../application/repository/mcpCallLog.repository";
import McpCallLog from "../McpCallLog";

const mockGet = vi.mocked(getMcpCalls);

const CALL: McpCallEntry = {
  id: 41,
  createdAt: "2026-12-08T09:00:00.000Z",
  user: { id: 7, email: "admin@acme.io" },
  authMethod: "oauth",
  clientName: "Claude",
  apiTokenName: null,
  method: "tools/call",
  toolName: "delete_risk",
  arguments: { riskId: 9, token: "[redacted]" },
  outcome: "tool_error",
  errorMessage: "No risk with id 9.",
  httpStatus: 200,
  durationMs: 42,
  ipAddress: "203.0.113.9",
  userAgent: "Claude-User",
};

const respond = (entries: McpCallEntry[], tools = ["delete_risk", "list_risks"]) =>
  mockGet.mockResolvedValue({ entries, total: entries.length, page: 1, pageSize: 25, tools });

const lastQuery = () => mockGet.mock.calls[mockGet.mock.calls.length - 1][0];

const pick = async (comboboxName: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: comboboxName }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("McpCallLog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("shows each call with its user, tool, client, outcome and duration", async () => {
    respond([CALL]);
    renderWithProviders(<McpCallLog scope="organization" />);
    expect(await screen.findByText("delete_risk", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("admin@acme.io")).toBeInTheDocument();
    expect(screen.getByText("Claude")).toBeInTheDocument();
    expect(screen.getByText("Tool error")).toBeInTheDocument();
    expect(screen.getByText("42 ms")).toBeInTheDocument();
    expect(lastQuery()).toEqual({ scope: "organization", page: 1, pageSize: 25 });
  });

  it("names API token and console calls in the client column", async () => {
    respond([
      { ...CALL, id: 1, authMethod: "api_token", apiTokenName: "Claude Code MCP 2026" },
      { ...CALL, id: 2, authMethod: "session", clientName: null },
    ]);
    renderWithProviders(<McpCallLog scope="organization" />);
    expect(await screen.findByText("API token: Claude Code MCP 2026")).toBeInTheDocument();
    expect(screen.getByText("Console session")).toBeInTheDocument();
  });

  it("opens a call to show its arguments, error and origin", async () => {
    respond([CALL]);
    renderWithProviders(<McpCallLog scope="organization" />);
    const row = await screen.findByTestId("mcp-call-41");
    expect(screen.queryByText("No risk with id 9.")).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByRole("button", { name: "Hide call details" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("No risk with id 9.")).toBeInTheDocument();
    expect(screen.getByText(/"riskId": 9/)).toBeInTheDocument();
    expect(screen.getByText("203.0.113.9")).toBeInTheDocument();
    expect(screen.getByText("Claude-User")).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.queryByText("No risk with id 9.")).not.toBeInTheDocument();
  });

  it("opens and closes a call with its toggle button, which names the details it controls", async () => {
    respond([CALL]);
    renderWithProviders(<McpCallLog scope="organization" />);
    await screen.findByTestId("mcp-call-41");
    const toggle = screen.getByRole("button", { name: "Show call details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-label", "Hide call details");
    const controlled = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(controlled).toHaveTextContent("No risk with id 9.");
    // One click on the button toggles once, even though the row is clickable too.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("No risk with id 9.")).not.toBeInTheDocument();
  });

  it("filters by outcome and by tool", async () => {
    respond([CALL]);
    renderWithProviders(<McpCallLog scope="organization" />);
    await screen.findByTestId("mcp-call-41");

    await pick("Filter by outcome", "Denied");
    await waitFor(() => expect(lastQuery()).toMatchObject({ outcome: "denied", page: 1 }));

    await pick("Filter by tool", "list_risks");
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({ outcome: "denied", tool: "list_risks" }),
    );
  });

  it("asks for the deployment-wide calls in Super Admin, and says whose they are", async () => {
    respond([]);
    renderWithProviders(<McpCallLog scope="deployment" />);
    expect(
      await screen.findByText(
        /No MCP calls yet. Every call a connected client makes appears here./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Calls made without an organization/)).toBeInTheDocument();
    expect(lastQuery()).toMatchObject({ scope: "deployment" });
  });

  it("says when no call matches the filters", async () => {
    respond([CALL]);
    renderWithProviders(<McpCallLog scope="organization" />);
    await screen.findByTestId("mcp-call-41");
    respond([]);
    await pick("Filter by outcome", "Failed");
    expect(await screen.findByText("No calls match these filters.")).toBeInTheDocument();
  });

  it("says when the calls could not be loaded", async () => {
    mockGet.mockRejectedValue(new Error("boom"));
    renderWithProviders(<McpCallLog scope="organization" />);
    expect(await screen.findByText("Calls could not be loaded.")).toBeInTheDocument();
  });
});
