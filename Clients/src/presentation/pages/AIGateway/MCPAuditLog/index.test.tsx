import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, title, actionButton }: any) => (
    <div data-testid="page-header">
      <h1>{title}</h1>
      {actionButton}
      {children}
    </div>
  ),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
  BarChart: ({ children }: any) => <div>{children}</div>,
  Bar: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
}));

vi.mock("../../../components/Charts/chartEnhancements", () => ({
  chartTooltipStyle: {},
}));

vi.mock("../MCPInvocationDrawer", () => ({
  default: ({ open, logId }: any) =>
    open ? <div data-testid="invocation-drawer">log {logId}</div> : null,
}));

const authState = vi.hoisted(() => ({ role: "Admin" }));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: authState.role }),
}));

vi.mock("../../../../application/repository/agentControlAudit.repository", () => ({
  exportAgentControlActivity: vi.fn(),
}));

vi.mock("../../../utils/browserDownload.utils", () => ({
  triggerBrowserDownload: vi.fn(),
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import { exportAgentControlActivity } from "../../../../application/repository/agentControlAudit.repository";
import { triggerBrowserDownload } from "../../../utils/browserDownload.utils";
import MCPAuditLogPage from "./index";
import { storageService } from "../../../../infrastructure/storage";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const mockExport = exportAgentControlActivity as unknown as ReturnType<typeof vi.fn>;
const mockDownload = triggerBrowserDownload as unknown as ReturnType<typeof vi.fn>;

const mockStats = {
  total_calls: 120,
  error_count: 6,
  avg_latency_ms: 245.6,
  unique_tools: 4,
  unique_agents: 2,
};

const mockToolStats = [
  { tool_name: "search", count: 80, avg_latency_ms: 200 },
  { tool_name: "get_weather", count: 40, avg_latency_ms: 300 },
];

const mockLogs = [
  {
    id: 1,
    agent_key_id: 5,
    agent_key_name: "Prod agent",
    tool_name: "search",
    result_status: "success",
    result_summary: "Found 3 results",
    is_error: false,
    latency_ms: 210,
    created_at: "2025-06-01T12:00:00Z",
  },
  {
    id: 2,
    agent_key_id: 6,
    tool_name: "drop_table",
    result_status: "blocked",
    result_summary: null,
    is_error: true,
    latency_ms: 5,
    created_at: "2025-06-02T12:00:00Z",
  },
];

function mockLoad(
  overrides: {
    stats?: any;
    toolStats?: any[];
    logs?: any[];
    total?: number;
  } = {},
) {
  mockGet.mockImplementation((url: string) => {
    if (url.includes("/audit/stats/by-tool")) {
      return Promise.resolve({ data: { data: overrides.toolStats ?? mockToolStats } });
    }
    if (url.includes("/audit/stats")) {
      return Promise.resolve({ data: { data: overrides.stats ?? mockStats } });
    }
    if (url.includes("/audit/logs")) {
      const logs = overrides.logs ?? mockLogs;
      return Promise.resolve({ data: { data: logs, total: overrides.total ?? logs.length } });
    }
    return Promise.resolve({ data: {} });
  });
}

describe("MCPAuditLogPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a loading skeleton initially", () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<MCPAuditLogPage />);
    expect(document.querySelector(".MuiSkeleton-root")).toBeInTheDocument();
  });

  it("shows an error state with a working retry button", async () => {
    mockGet.mockRejectedValue(new Error("boom"));
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      // Two independent effects (stats + logs) can each set the error
      // message; either is a valid outcome depending on resolution order.
      expect(screen.getByText(/Failed to load audit/)).toBeInTheDocument();
    });

    mockLoad();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("search")).toBeInTheDocument();
    });
  });

  it("shows a first-time empty state when there are no logs and no historical stats", async () => {
    mockLoad({ stats: { ...mockStats, total_calls: 0 }, toolStats: [], logs: [], total: 0 });
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("No audit logs yet")).toBeInTheDocument();
    });
    expect(screen.getByText("How to generate audit logs")).toBeInTheDocument();
  });

  it("renders stat cards, tool charts, and the recent calls table", async () => {
    mockLoad();
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("search")).toBeInTheDocument();
    });

    expect(screen.getByText("120")).toBeInTheDocument(); // total calls
    expect(screen.getByText("5.0%")).toBeInTheDocument(); // error rate 6/120
    expect(screen.getByText("246ms")).toBeInTheDocument(); // avg latency rounded
    expect(screen.getByText("4")).toBeInTheDocument(); // unique tools
    expect(screen.getByText("Top 10 tools by calls")).toBeInTheDocument();
    expect(screen.getByText("blocked")).toBeInTheDocument();
    expect(screen.getByText("Found 3 results")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument(); // null summary fallback
    expect(screen.getByText("Prod agent")).toBeInTheDocument();
    expect(screen.getByText("Key #6")).toBeInTheDocument();
  });

  it("shows a no-results empty state when filters produce zero logs but history exists", async () => {
    mockLoad({ logs: [], total: 0 });
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("120")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Filter by tool"), {
      target: { value: "nonexistent" },
    });

    await waitFor(() => {
      expect(screen.getByText("No results matching the current filters.")).toBeInTheDocument();
    });
  });

  it("shows a denied decision row as Denied by reviewer", async () => {
    mockLoad({
      logs: [
        {
          id: 3,
          agent_key_id: 5,
          agent_key_name: "Prod agent",
          tool_name: "Bash",
          result_status: "approval_denied",
          result_summary: "Denied by Sam: too risky",
          is_error: false,
          latency_ms: 0,
          created_at: "2025-06-03T12:00:00Z",
        },
      ],
    });
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("Denied by reviewer")).toBeInTheDocument();
    });
    expect(screen.getByText("Denied by Sam: too risky")).toBeInTheDocument();
  });

  it("shows a dash, not a bare ms, when a row has no latency", async () => {
    mockLoad({
      logs: [
        {
          id: 4,
          agent_key_id: 5,
          agent_key_name: "Prod agent",
          tool_name: "Bash",
          result_status: "approval_approved",
          result_summary: "Approved by Sam",
          is_error: false,
          latency_ms: null,
          created_at: "2025-06-03T12:00:00Z",
        },
      ],
    });
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("Approved by Sam")).toBeInTheDocument();
    });
    expect(screen.queryByText("ms")).not.toBeInTheDocument();
    const row = screen.getByText("Approved by Sam").closest("tr");
    expect(row).toHaveTextContent("—");
  });

  it("lists both decision statuses in the status filter", async () => {
    mockLoad();
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("120")).toBeInTheDocument();
    });

    fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);

    expect(await screen.findByRole("option", { name: "Approved by reviewer" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Denied by reviewer" })).toBeInTheDocument();
  });

  it("lists the tool definition statuses in the status filter", async () => {
    mockLoad();
    renderWithProviders(<MCPAuditLogPage />);
    await screen.findByText("120");

    fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);

    for (const name of [
      "New tool",
      "Tool changed",
      "Tool restored",
      "Tool approved",
      "Tool rejected",
      "Tool removed",
    ]) {
      expect(await screen.findByRole("option", { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("option", { name: "Tool changed" }));
    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith(expect.stringContaining("result_status=tool_changed")),
    );
  });

  it("shows hidden characters in the summary of a tool definition row, untranslated", async () => {
    const text = "Tool no longer offered by Docs: a\u202Eb";
    mockLoad({
      logs: [
        { ...mockLogs[0], id: 8, result_status: "tool_removed", result_summary: text },
        { ...mockLogs[1], id: 9, result_status: "success", result_summary: "Plain" },
      ],
    });
    renderWithProviders(<MCPAuditLogPage />);

    const summary = await screen.findByText("Tool no longer offered by Docs: a<U+202E>b");
    expect(summary).toHaveAttribute("translate", "no");
    expect(screen.getByText("Plain")).not.toHaveAttribute("translate");
  });

  it("names the system only on a tool definition row without an agent key", async () => {
    mockLoad({
      logs: [
        {
          ...mockLogs[0],
          id: 8,
          agent_key_id: null,
          agent_key_name: null,
          result_status: "tool_changed",
          result_summary: "Changed: description",
          latency_ms: null,
        },
        { ...mockLogs[1], result_summary: "By a deleted key" },
        { ...mockLogs[0], id: 9, agent_key_id: null, agent_key_name: null },
      ],
    });
    renderWithProviders(<MCPAuditLogPage />);

    const row = (await screen.findByText("Changed: description")).closest("tr");
    expect(row).toHaveTextContent("Tool changed");
    expect(row).toHaveTextContent("System");
    expect(screen.getByText("By a deleted key").closest("tr")).toHaveTextContent("Key #6");
    expect(screen.getByText("Found 3 results").closest("tr")).not.toHaveTextContent("System");
  });

  it("opens the invocation drawer when a row is clicked", async () => {
    mockLoad();
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("search")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("search"));

    expect(screen.getByTestId("invocation-drawer")).toHaveTextContent("log 1");
  });

  it("paginates using Previous/Next, disabling at the boundaries", async () => {
    const manyLogs = Array.from({ length: 20 }, (_, i) => ({
      ...mockLogs[0],
      id: i + 1,
      tool_name: `tool_${i}`,
    }));
    mockLoad({ logs: manyLogs, total: 45 });
    renderWithProviders(<MCPAuditLogPage />);

    await waitFor(() => {
      expect(screen.getByText("Showing 1–20 of 45")).toBeInTheDocument();
    });

    const prevButton = screen.getByRole("button", { name: "Previous" });
    const nextButton = screen.getByRole("button", { name: "Next" });
    expect(prevButton).toBeDisabled();
    expect(nextButton).not.toBeDisabled();

    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith(expect.stringContaining("offset=20"));
    });
  });

  describe("export", () => {
    afterEach(() => {
      authState.role = "Admin";
    });

    it.each(["Admin", "Auditor"])("offers the export to an %s", async (role) => {
      authState.role = role;
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    });

    it.each(["Editor", "Reviewer"])("hides the export from a %s", async (role) => {
      authState.role = role;
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    });

    it.each([
      ["CSV", "csv"],
      ["JSON", "json"],
    ])("downloads %s with the table's current filters", async (label, format) => {
      const blob = new Blob(["x"]);
      mockExport.mockResolvedValue({ blob, filename: `agent-control-audit-2026-12-15.${format}` });
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      // Each filter change reloads the table (skeleton first).
      fireEvent.change(screen.getByLabelText("Filter by tool"), { target: { value: "Bash" } });
      await screen.findByText("search");
      fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);
      fireEvent.click(screen.getByRole("option", { name: "Blocked" }));
      await screen.findByText("search");

      fireEvent.click(screen.getByRole("button", { name: "Export" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: label }));

      await waitFor(() =>
        expect(mockDownload).toHaveBeenCalledWith(blob, `agent-control-audit-2026-12-15.${format}`),
      );
      expect(mockExport).toHaveBeenCalledWith(
        format,
        { tool_name: "Bash", result_status: "blocked" },
        expect.any(AbortSignal),
      );
    });

    it("sends no filters when none are set", async () => {
      mockExport.mockResolvedValue({ blob: new Blob(["x"]), filename: "a.csv" });
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      fireEvent.click(screen.getByRole("button", { name: "Export" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));

      await waitFor(() =>
        expect(mockExport).toHaveBeenCalledWith(
          "csv",
          { tool_name: undefined, result_status: undefined },
          expect.any(AbortSignal),
        ),
      );
    });

    it("shows an error when the export fails", async () => {
      mockExport.mockRejectedValue(new Error("403"));
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      fireEvent.click(screen.getByRole("button", { name: "Export" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "JSON" }));

      expect(await screen.findByText("Could not export activity. Try again.")).toBeInTheDocument();
      expect(mockDownload).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Export" })).not.toBeDisabled();
    });
  });

  describe("period", () => {
    const statsDays = () =>
      mockGet.mock.calls
        .map((call: unknown[]) => String(call[0]))
        .filter((url: string) => url.startsWith("/ai-gateway/mcp/audit/stats?days="))
        .map((url: string) => url.split("days=")[1]);

    afterEach(() => {
      storageService.set("aiGatewayAgentActivityDays", "7");
    });

    it("uses the period chosen on an earlier visit", async () => {
      storageService.set("aiGatewayAgentActivityDays", "30");
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);

      await waitFor(() => expect(statsDays()).toContain("30"));
      expect(statsDays()).not.toContain("7");
    });

    it("falls back to 7 days for an unexpected saved value", async () => {
      storageService.set("aiGatewayAgentActivityDays", "365");
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);

      await waitFor(() => expect(statsDays()).toContain("7"));
    });

    it("keeps a newly chosen period for the next visit", async () => {
      mockLoad();
      renderWithProviders(<MCPAuditLogPage />);
      await screen.findByText("search");

      fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
      fireEvent.click(screen.getByRole("option", { name: "Last 30 days" }));

      await waitFor(() => expect(statsDays()).toContain("30"));
      expect(storageService.get("aiGatewayAgentActivityDays", "7")).toBe("30");
    });
  });
});
