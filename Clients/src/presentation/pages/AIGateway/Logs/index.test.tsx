import { screen, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, title }: any) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

const isAdmin = vi.hoisted(() => ({ value: true }));
vi.mock("../../../../application/hooks/useIsAdmin", () => ({ useIsAdmin: () => isAdmin.value }));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import LogsPage from "./index";

const row = (id: number, endpoint: string) => ({
  id,
  endpoint_id: 1,
  endpoint_name: endpoint,
  endpoint_slug: endpoint,
  model: "openai/gpt-4o-mini",
  provider: "openai",
  prompt_tokens: 10,
  completion_tokens: 5,
  total_tokens: 15,
  cost: 0.0001,
  latency_ms: 120,
  status_code: 200,
  metadata: {},
  error_message: null,
  created_at: "2026-12-15T10:00:00Z",
  virtual_key_id: null,
  user_name: "Jane Doe",
  virtual_key_name: null,
  virtual_key_prefix: null,
});

const bodies: Record<string, any> = {
  "1": {
    id: 1,
    request_messages: [{ role: "user", content: "Summarize the Q3 forecast" }],
    response_text: "Revenue grew 4%.",
  },
  "2": { id: 2, request_messages: null, response_text: null },
};

function mockGet(failing = new Set<string>()) {
  (apiServices.get as any).mockImplementation((url: string) => {
    const detail = url.match(/\/ai-gateway\/spend\/logs\/(\d+)$/);
    if (detail) {
      if (failing.has(detail[1])) return Promise.reject(new Error("boom"));
      return Promise.resolve({ data: bodies[detail[1]] });
    }
    if (url.startsWith("/ai-gateway/spend/logs")) {
      return Promise.resolve({ data: { rows: [row(1, "forecast-narratives"), row(2, "support-faq")], total: 2 } });
    }
    return Promise.resolve({ data: { logs: [], total: 0 } });
  });
}

const detailCalls = (id: number) =>
  (apiServices.get as any).mock.calls.filter(([url]: [string]) => url === `/ai-gateway/spend/logs/${id}`).length;

describe("AIGateway - Logs, expanded row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.value = true;
    mockGet();
  });

  it("loads and shows the stored request and response when a row is expanded", async () => {
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });

    fireEvent.click(await screen.findByText("forecast-narratives"));

    expect(await screen.findByText("Summarize the Q3 forecast")).toBeInTheDocument();
    expect(screen.getByText("Revenue grew 4%.")).toBeInTheDocument();
    expect(detailCalls(1)).toBe(1);
  });

  it("says nothing was stored when the call has no bodies", async () => {
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });

    fireEvent.click(await screen.findByText("support-faq"));

    expect(await screen.findByText(/No request or response was stored for this call/)).toBeInTheDocument();
  });

  it("fetches a row's bodies once, however often it is opened", async () => {
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });

    const rowEl = await screen.findByText("forecast-narratives");
    fireEvent.click(rowEl);
    await screen.findByText("Revenue grew 4%.");
    fireEvent.click(rowEl);
    fireEvent.click(rowEl);

    expect(await screen.findByText("Revenue grew 4%.")).toBeInTheDocument();
    expect(detailCalls(1)).toBe(1);
  });

  it("shows a failed load and tries again when the row is opened again", async () => {
    mockGet(new Set(["1"]));
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });

    const rowEl = await screen.findByText("forecast-narratives");
    fireEvent.click(rowEl);
    expect(await screen.findByText(/Could not load the request and response/)).toBeInTheDocument();

    mockGet();
    fireEvent.click(rowEl);
    fireEvent.click(rowEl);

    expect(await screen.findByText("Revenue grew 4%.")).toBeInTheDocument();
    expect(detailCalls(1)).toBe(2);
  });

  it("tells a non-Admin that only Admins see the request and response, without asking for it", async () => {
    isAdmin.value = false;
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });

    fireEvent.click(await screen.findByText("forecast-narratives"));

    expect(await screen.findByText("Only Admins can see the request and response.")).toBeInTheDocument();
    expect(screen.queryByText("Revenue grew 4%.")).not.toBeInTheDocument();
    expect(detailCalls(1)).toBe(0);
  });
});

describe("AIGateway - Logs, guardrail tab", () => {
  const openGuardrailTab = async (admin: boolean, direction = "input") => {
    vi.clearAllMocks();
    isAdmin.value = admin;
    (apiServices.get as any).mockResolvedValue({
      data: {
        logs: [
          {
            id: 9,
            guardrail_type: "pii",
            action_taken: "masked",
            entity_type: "EMAIL_ADDRESS",
            direction,
            matched_text: admin ? "ada@example.com" : null,
            endpoint_name: "support-faq",
            created_at: "2026-12-15T10:00:00Z",
          },
        ],
        rows: [],
        total: 1,
      },
    });
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });
    fireEvent.click(await screen.findByText("Guardrail logs"));
    await screen.findByText("support-faq");
  };

  it("shows an Admin the matched text", async () => {
    await openGuardrailTab(true);
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Restricted")).not.toBeInTheDocument();
  });

  it("shows other roles that the matched text is restricted", async () => {
    await openGuardrailTab(false);
    expect(screen.getByText("Restricted")).toBeInTheDocument();
  });

  it.each([
    ["output", "Answer", "Prompt"],
    ["input", "Prompt", "Answer"],
  ])("shows where a detection with direction %s was", async (direction, shown, other) => {
    await openGuardrailTab(true, direction);
    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(screen.queryByText(other)).not.toBeInTheDocument();
  });
});
