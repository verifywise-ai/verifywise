import { act, screen, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), post: vi.fn() },
}));

vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, actionButton }: any) => (
    <div>
      {actionButton}
      {children}
    </div>
  ),
}));

const isAdmin = vi.hoisted(() => ({ value: true }));
vi.mock("../../../../application/hooks/useIsAdmin", () => ({ useIsAdmin: () => isAdmin.value }));

const canRead = vi.hoisted(() => ({ value: false }));
vi.mock("../../../../application/hooks/useCan", () => ({
  useCan: (key: string) => key === "gatewayRawPrompts.read" && canRead.value,
}));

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

const body = {
  id: 1,
  request_messages: [{ role: "user", content: "Summarize the Q3 forecast" }],
  response_text: "Revenue grew 4%.",
};

describe("AIGateway - Logs, original prompts", () => {
  const withRef = {
    ...row(1, "forecast-narratives"),
    metadata: { raw_prompt_ref: "ref-1", team: "finance" },
  };
  const onlyRef = { ...row(2, "support-faq"), metadata: { raw_prompt_ref: "ref-2" } };
  const plain = row(3, "plain-endpoint");

  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.value = true;
    canRead.value = false;
    (apiServices.get as any).mockImplementation((url: string) => {
      if (/\/spend\/logs\/\d+$/.test(url)) return Promise.resolve({ data: body });
      if (url.startsWith("/ai-gateway/spend/logs")) {
        return Promise.resolve({ data: { rows: [withRef, onlyRef, plain], total: 3 } });
      }
      if (url === "/v1/ai-gateway/raw-prompts") {
        return Promise.resolve({ data: { data: { rows: [], next_before_id: null } } });
      }
      return Promise.resolve({ data: { logs: [], total: 0 } });
    });
    (apiServices.post as any).mockReturnValue(new Promise(() => {}));
  });

  const expand = async (endpoint: string, route = "/ai-gateway/logs") => {
    const view = renderWithProviders(<LogsPage />, { route });
    fireEvent.click(await screen.findByText(endpoint));
    return view;
  };
  const viewButton = () => screen.queryByRole("button", { name: "View original prompt" });

  it("labels the prompt of a row with an original as redacted and hides the reference", async () => {
    await expand("forecast-narratives");

    expect(await screen.findByText("Prompt (redacted)")).toBeInTheDocument();
    expect(screen.queryByText("Request")).toBeNull();
    expect(screen.getByText('{"team":"finance"}')).toBeInTheDocument();
    expect(screen.queryByText(/ref-1/)).toBeNull();
    expect(viewButton()).toBeNull();
  });

  it("shows no metadata block when the reference is all there is", async () => {
    await expand("support-faq");

    await screen.findByText("Prompt (redacted)");
    expect(screen.queryByText("Metadata")).toBeNull();
  });

  it("labels a row without an original as before and offers nothing", async () => {
    canRead.value = true;
    await expand("plain-endpoint");

    expect(await screen.findByText("Request")).toBeInTheDocument();
    expect(screen.queryByText("Prompt (redacted)")).toBeNull();
    expect(viewButton()).toBeNull();
  });

  it("offers the original to a reader who cannot see the redacted text, and opens it on a click only", async () => {
    canRead.value = true;
    isAdmin.value = false;
    await expand("forecast-narratives");

    expect(screen.getByText("Only Admins can see the request and response.")).toBeInTheDocument();
    expect(screen.getByText("This is recorded in the audit ledger")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(apiServices.post).not.toHaveBeenCalled();

    fireEvent.click(viewButton()!);
    expect(apiServices.post).toHaveBeenCalledTimes(1);
    expect((apiServices.post as any).mock.calls[0].slice(0, 2)).toEqual([
      "/v1/ai-gateway/raw-prompts/ref-1/read",
      { logId: 1 },
    ]);
  });

  it("has the Original prompts tab only with the permission", async () => {
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs" });
    await screen.findByText("forecast-narratives");

    expect(screen.queryByRole("tab", { name: /Original prompts/ })).toBeNull();
  });

  it("shows the request log for ?tab=originals without the permission", async () => {
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs?tab=originals" });

    expect(await screen.findByText("forecast-narratives")).toBeInTheDocument();
    expect(
      (apiServices.get as any).mock.calls.filter(([url]: [string]) => url.includes("raw-prompts")),
    ).toHaveLength(0);
  });

  it("shows the Original prompts tab for ?tab=originals with the permission", async () => {
    canRead.value = true;
    renderWithProviders(<LogsPage />, { route: "/ai-gateway/logs?tab=originals" });

    expect(await screen.findByText("No original prompts are stored.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Original prompts/ })).toBeInTheDocument();
    expect(screen.queryByText("Live updates")).toBeNull();
    expect(apiServices.post).not.toHaveBeenCalled();
  });

  const opened = (text: string) => ({
    data: { data: { incomplete: false, messages: [{ role: "user", content: text }] } },
  });

  it("drops the text of an open prompt when the tab changes", async () => {
    canRead.value = true;
    (apiServices.post as any).mockResolvedValue(opened("The original text"));
    await expand("forecast-narratives");
    fireEvent.click(viewButton()!);
    expect(await screen.findByText("The original text")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Guardrail logs/, hidden: true }));
    expect(screen.queryByText("The original text")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Request logs/ }));
    expect(screen.queryByText("The original text")).toBeNull();
    expect(apiServices.post).toHaveBeenCalledTimes(1);
  });

  const logCalls = () =>
    (apiServices.get as any).mock.calls.filter(([url]: [string]) =>
      url.startsWith("/ai-gateway/spend/logs?"),
    ).length;
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  describe("with live updates", () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it("opens no prompt by itself, and does not read an open one again", async () => {
      canRead.value = true;
      (apiServices.post as any).mockResolvedValue(opened("The original text"));
      await expand("forecast-narratives");
      fireEvent.click(screen.getByRole("switch"));

      const before = logCalls();
      await pass(20_000);
      expect(logCalls()).toBeGreaterThanOrEqual(before + 2);
      expect(apiServices.post).not.toHaveBeenCalled();

      fireEvent.click(viewButton()!);
      await screen.findByText("The original text");
      await pass(20_000);
      expect(screen.getByText("The original text")).toBeInTheDocument();
      expect(apiServices.post).toHaveBeenCalledTimes(1);
    });

    it.each([/Guardrail logs/, /Original prompts/])(
      "does not read the request log on the tab %s",
      async (tab) => {
        canRead.value = true;
        await expand("forecast-narratives");
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.click(screen.getByRole("tab", { name: tab }));
        expect(screen.queryByText("Live updates")).toBeNull();

        const before = logCalls();
        await pass(30_000);
        expect(logCalls()).toBe(before);
      },
    );
  });
});
