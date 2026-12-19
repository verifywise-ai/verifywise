import { screen, waitFor, fireEvent, within } from "@testing-library/react";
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

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: any) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  BarChart: ({ children }: any) => <div>{children}</div>,
  Bar: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
  PieChart: ({ children }: any) => <div>{children}</div>,
  Pie: () => <div />,
  Cell: () => <div />,
  AreaChart: ({ children }: any) => <div>{children}</div>,
  Area: () => <div />,
  Legend: () => <div />,
}));

vi.mock("../../../components/Charts/chartEnhancements", () => ({
  GradientDef: () => <div />,
  DonutCenterLabel: ({ value }: any) => <div data-testid="donut-center-label">{value}</div>,
  chartTooltipStyle: {},
  getProviderColor: () => "#000",
}));

vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, title, actionButton, summaryCards }: any) => (
    <div data-testid="page-header">
      <h1>{title}</h1>
      <div data-testid="action-button">{actionButton}</div>
      <div data-testid="summary-cards">{summaryCards}</div>
      {children}
    </div>
  ),
}));

vi.mock("../../../components/Cards/StatCard", () => ({
  StatCard: ({ title, value }: any) => (
    <div data-testid={`stat-${title}`}>
      {title}: {value}
    </div>
  ),
}));

vi.mock("../../../components/EmptyState", () => ({
  EmptyState: ({ message, children }: any) => (
    <div data-testid="empty-state">
      <span>{message}</span>
      {children}
    </div>
  ),
}));
vi.mock("../../../components/EmptyState/EmptyStateTip", () => ({
  default: ({ title }: any) => <div data-testid="empty-state-tip">{title}</div>,
}));

vi.mock("../../../components/UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: vi.fn(), close: vi.fn() }),
}));

let capturedOnboardingProps: any = null;
vi.mock("./MockDashboard", () => ({
  default: () => <div data-testid="mock-dashboard" />,
}));
vi.mock("./OnboardingOverlay", () => ({
  default: (props: any) => {
    capturedOnboardingProps = props;
    return <div data-testid="onboarding-overlay" />;
  },
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import SpendDashboardPage from "./index";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;

const mockSpendData = {
  summary: {
    total_cost: 12.3456,
    total_requests: 500,
    total_tokens: 123456,
    avg_latency_ms: 245.6,
  },
  by_day: [{ day: "2025-01-01", total_cost: 5 }],
  by_model: [
    { group_key: "gpt-4o", total_cost: 8, total_requests: 300, total_tokens: 90000 },
    { group_key: "gpt-4o-mini", total_cost: 4.3456, total_requests: 200, total_tokens: 33456 },
  ],
  by_provider: [{ group_key: "openai", total_cost: 12.3456 }],
  error_rate_by_day: [{ day: "2025-01-01", error_rate: 2 }],
  tokens_per_endpoint: [{ endpoint: "prod", avg_tokens_per_request: 300 }],
};

function mockNonFirstTime(
  overrides: {
    spend?: any;
    byEndpoint?: any[];
    byUser?: any[];
    guardrails?: any;
    cache?: any;
    keyTags?: { name: string; value: string }[];
    byTag?: (url: string) => any[];
  } = {},
) {
  mockGet.mockImplementation((url: string) => {
    if (url.includes("/ai-gateway/spend/exists")) {
      return Promise.resolve({ data: { has_logs: true } });
    }
    if (url.includes("/ai-gateway/spend-limits/key-tags")) {
      return Promise.resolve({ data: { data: overrides.keyTags ?? [] } });
    }
    if (url.includes("/ai-gateway/spend/by-tag")) {
      return Promise.resolve({ data: { data: overrides.byTag ? overrides.byTag(url) : [] } });
    }
    if (url.includes("/ai-gateway/spend/by-endpoint")) {
      return Promise.resolve({ data: { data: overrides.byEndpoint ?? [] } });
    }
    if (url.includes("/ai-gateway/spend/by-user")) {
      return Promise.resolve({
        data: {
          data: overrides.byUser ?? [
            {
              group_key: "jane@example.com",
              total_requests: 100,
              total_tokens: 5000,
              total_cost: 3.5,
            },
          ],
        },
      });
    }
    if (url.includes("/ai-gateway/guardrails/stats")) {
      return Promise.resolve({
        data: overrides.guardrails ?? {
          summary: { blocked: 3, masked: 2, total: 5 },
          byType: [{ guardrail_type: "email_address", action_taken: "blocked", count: 3 }],
          byDay: [{ day: "2025-01-01", blocked: 1, masked: 1 }],
          byEndpoint: [{ endpoint_name: "prod", blocked: 2, masked: 1, count: 3 }],
        },
      });
    }
    if (url.includes("/ai-gateway/cache/stats")) {
      return Promise.resolve({ data: { stats: overrides.cache ?? null } });
    }
    if (url.includes("/ai-gateway/spend")) {
      return Promise.resolve({ data: overrides.spend ?? mockSpendData });
    }
    return Promise.resolve({ data: {} });
  });
}

function mockFirstTime(setup: { keys?: any[]; endpoints?: any[]; vkeys?: any[] } = {}) {
  mockGet.mockImplementation((url: string) => {
    if (url.includes("/ai-gateway/spend/exists")) {
      return Promise.resolve({ data: { has_logs: false } });
    }
    if (url.includes("/ai-gateway/keys")) {
      return Promise.resolve({ data: { data: setup.keys ?? [] } });
    }
    if (url.includes("/ai-gateway/endpoints")) {
      return Promise.resolve({ data: { endpoints: setup.endpoints ?? [] } });
    }
    if (url.includes("/ai-gateway/virtual-keys")) {
      return Promise.resolve({ data: { data: setup.vkeys ?? [] } });
    }
    return Promise.resolve({ data: {} });
  });
}

describe("AIGateway - SpendDashboard (index)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    capturedOnboardingProps = null;
  });

  it("shows the first-time onboarding overlay over a blurred mock dashboard when there are no logs", async () => {
    mockFirstTime({ keys: [{ id: 1 }], endpoints: [], vkeys: [] });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("onboarding-overlay")).toBeInTheDocument();
    });
    expect(screen.getByTestId("mock-dashboard")).toBeInTheDocument();
    expect(capturedOnboardingProps.setupStatus).toEqual({
      hasApiKey: true,
      hasEndpoint: false,
      hasVirtualKey: false,
      hasRequests: false,
    });
  });

  it("renders stat cards with formatted totals once real data loads", async () => {
    mockNonFirstTime();
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toHaveTextContent("$12.3456");
    });
    expect(screen.getByTestId("stat-Total requests")).toHaveTextContent("500");
    expect(screen.getByTestId("stat-Total tokens")).toHaveTextContent("123,456");
    expect(screen.getByTestId("stat-Avg latency")).toHaveTextContent("246ms");
  });

  it("shows cache stat cards only when cache has entries", async () => {
    mockNonFirstTime({ cache: { total_entries: 10, hit_rate_pct: 42, total_cost_saved: 3.21 } });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("stat-Cache hit rate")).toHaveTextContent("42%");
    });
    expect(screen.getByTestId("stat-Cost saved")).toHaveTextContent("$3.21");
  });

  it("does not show cache stat cards when there are no cache entries", async () => {
    mockNonFirstTime({ cache: { total_entries: 0 } });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("stat-Cache hit rate")).not.toBeInTheDocument();
  });

  it("renders the cost-by-model, top users, and guardrail activity sections", async () => {
    mockNonFirstTime();
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Cost by model")).toBeInTheDocument();
    });
    // "gpt-4o" appears in both the "Cost by model" and "Cost per request" lists.
    expect(screen.getAllByText("gpt-4o").length).toBeGreaterThan(0);
    expect(screen.getByText("Top users")).toBeInTheDocument();
    expect(screen.getByText("jane@example.com")).toBeInTheDocument();
    expect(screen.getByText("Guardrails activity")).toBeInTheDocument();
    expect(screen.getByText("blocked")).toBeInTheDocument();
    expect(screen.getByText("masked")).toBeInTheDocument();
    expect(screen.getByText("5 total")).toBeInTheDocument();
    expect(screen.getByText("email address")).toBeInTheDocument(); // formatEntityType
  });

  it("names top users rows by user, by virtual key, or as deleted", async () => {
    mockNonFirstTime({
      byUser: [
        {
          user_id: 4,
          user_name: "Jane Doe",
          virtual_key_id: null,
          virtual_key_name: null,
          total_requests: 3,
          total_tokens: 30,
          total_cost: 3,
        },
        {
          user_id: 9,
          user_name: "9",
          virtual_key_id: null,
          virtual_key_name: null,
          total_requests: 1,
          total_tokens: 10,
          total_cost: 2,
        },
        {
          user_id: null,
          user_name: null,
          virtual_key_id: 5,
          virtual_key_name: "Analytics app",
          total_requests: 2,
          total_tokens: 20,
          total_cost: 1,
        },
        {
          user_id: null,
          user_name: null,
          virtual_key_id: null,
          virtual_key_name: null,
          total_requests: 1,
          total_tokens: 5,
          total_cost: 0.5,
        },
      ],
    });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    });
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByText("Key: Analytics app")).toBeInTheDocument();
    expect(screen.getByText("Deleted user or key")).toBeInTheDocument();
  });

  it("shows an empty state when there is no analytics data for the period", async () => {
    mockNonFirstTime({
      spend: { summary: { total_cost: 0, total_requests: 0, total_tokens: 0, avg_latency_ms: 0 } },
    });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText(/No analytics data for this period/)).toBeInTheDocument();
    });
  });

  it("falls back to a non-first-time empty state when the main spend fetch fails", async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/spend/exists")) {
        return Promise.resolve({ data: { has_logs: true } });
      }
      if (url.includes("/ai-gateway/spend")) {
        return Promise.reject(new Error("boom"));
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText(/No analytics data for this period/)).toBeInTheDocument();
    });
    expect(screen.queryByTestId("onboarding-overlay")).not.toBeInTheDocument();
  });

  it("requests the period data without waiting for the first-time logs check", async () => {
    mockNonFirstTime();
    const defaultImpl = mockGet.getMockImplementation() as (url: string) => Promise<unknown>;
    let releaseLogsCheck: () => void = () => {};
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/spend/exists")) {
        return new Promise((resolve) => {
          releaseLogsCheck = () => resolve({ data: { has_logs: true } });
        });
      }
      return defaultImpl(url);
    });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      const urls = mockGet.mock.calls.map(([url]) => url as string);
      expect(urls.some((u) => u.startsWith("/ai-gateway/spend?period="))).toBe(true);
      expect(urls.some((u) => u.includes("/ai-gateway/guardrails/stats"))).toBe(true);
      expect(urls.some((u) => u.includes("/ai-gateway/cache/stats"))).toBe(true);
    });
    expect(screen.queryByTestId("stat-Total cost")).not.toHaveTextContent("$12.3456");

    releaseLogsCheck();
    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toHaveTextContent("$12.3456");
    });
  });

  it("shows the dashboard, not onboarding, when the existence check fails but the period has traffic", async () => {
    mockNonFirstTime();
    const defaultImpl = mockGet.getMockImplementation() as (url: string) => Promise<unknown>;
    mockGet.mockImplementation((url: string) =>
      url.includes("/ai-gateway/spend/exists")
        ? Promise.reject(new Error("timeout"))
        : defaultImpl(url),
    );
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toHaveTextContent("$12.3456");
    });
    expect(screen.queryByTestId("onboarding-overlay")).not.toBeInTheDocument();
  });

  it("ignores a slower, older load after the period changes", async () => {
    mockNonFirstTime();
    const defaultImpl = mockGet.getMockImplementation() as (url: string) => Promise<unknown>;
    let releaseFirstSummary: () => void = () => {};
    const staleSummary = {
      ...mockSpendData,
      summary: { ...mockSpendData.summary, total_cost: 99 },
    };
    mockGet.mockImplementation((url: string) => {
      if (url.startsWith("/ai-gateway/spend?period=1d")) {
        return new Promise((resolve) => {
          releaseFirstSummary = () => resolve({ data: staleSummary });
        });
      }
      return defaultImpl(url);
    });
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith(expect.stringContaining("/ai-gateway/spend?period=1d"));
    });
    fireEvent.mouseDown(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "7 days" }));

    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toHaveTextContent("$12.3456");
    });
    releaseFirstSummary();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByTestId("stat-Total cost")).toHaveTextContent("$12.3456");
  });

  it("changes the analytics period and persists it to storage", async () => {
    mockNonFirstTime();
    renderWithProviders(<SpendDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("stat-Total cost")).toBeInTheDocument();
    });

    const combo = screen.getByRole("combobox");
    fireEvent.mouseDown(combo);
    fireEvent.click(screen.getByRole("option", { name: "7 days" }));

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith(expect.stringContaining("period=7d"));
    });
    expect(window.localStorage.getItem("verifywise_ai_gateway_analytics_period")).toBe("7d");
  });

  describe("spend by tag", () => {
    const keyTags = [
      { name: "team", value: "search" },
      { name: "team", value: "risk" },
      { name: "project", value: "chatbot" },
    ];
    const byTag = (url: string) =>
      url.includes("tag=team")
        ? [{ tag_value: "search", total_cost: 2.5, total_requests: 40, total_tokens: 1200 }]
        : [{ tag_value: "chatbot", total_cost: 1, total_requests: 7, total_tokens: 300 }];

    it("is hidden when no key has tags", async () => {
      mockNonFirstTime();
      renderWithProviders(<SpendDashboardPage />);

      await waitFor(() => {
        expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend-limits/key-tags");
      });
      await screen.findByText("Top users");
      expect(screen.queryByText("Spend by tag")).not.toBeInTheDocument();
      expect(mockGet).not.toHaveBeenCalledWith(expect.stringContaining("/spend/by-tag"));
    });

    it("loads the first tag name for the period, and reloads on a tag change", async () => {
      mockNonFirstTime({ keyTags, byTag });
      renderWithProviders(<SpendDashboardPage />);

      expect(await screen.findByText("Spend by tag")).toBeInTheDocument();
      expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend/by-tag?tag=project&period=1d");
      expect(await screen.findByText("chatbot")).toBeInTheDocument();
      expect(screen.getByText("7 req")).toBeInTheDocument();
      expect(screen.getByText("300 tokens")).toBeInTheDocument();
      expect(screen.getByText("$1.0000")).toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("combobox", { name: "Tag" }));
      fireEvent.click(screen.getByRole("option", { name: "team" }));

      expect(await screen.findByText("search")).toBeInTheDocument();
      expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend/by-tag?tag=team&period=1d");
      expect(screen.getByText("$2.5000")).toBeInTheDocument();
    });

    it("follows the period, keeps the chosen tag and ignores an older response", async () => {
      mockNonFirstTime({ keyTags, byTag });
      const defaultImpl = mockGet.getMockImplementation() as (url: string) => Promise<unknown>;
      let releaseOld: () => void = () => {};
      mockGet.mockImplementation((url: string) => {
        if (url === "/ai-gateway/spend/by-tag?tag=team&period=1d") {
          return new Promise((resolve) => {
            releaseOld = () =>
              resolve({
                data: {
                  data: [{ tag_value: "stale", total_cost: 9, total_requests: 1, total_tokens: 1 }],
                },
              });
          });
        }
        return defaultImpl(url);
      });
      renderWithProviders(<SpendDashboardPage />);

      fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Tag" }));
      fireEvent.click(screen.getByRole("option", { name: "team" }));
      await waitFor(() => {
        expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend/by-tag?tag=team&period=1d");
      });

      fireEvent.mouseDown(within(screen.getByTestId("action-button")).getByRole("combobox"));
      fireEvent.click(screen.getByRole("option", { name: "7 days" }));

      expect(await screen.findByText("search")).toBeInTheDocument();
      expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend/by-tag?tag=team&period=7d");
      releaseOld();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(screen.queryByText("stale")).not.toBeInTheDocument();
      expect(screen.getByText("search")).toBeInTheDocument();
    });
  });
});
