import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("../../../../application/hooks/useCan", () => ({
  useCan: (key: string) => key === "gatewayRawPrompts.read",
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import OriginalPromptsTab from "./OriginalPromptsTab";
import { OriginalPromptViewer } from "./ViewOriginalPrompt";

const get = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const post = apiServices.post as unknown as ReturnType<typeof vi.fn>;

const row = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  ref: `ref-${id}`,
  requested_at: "2026-12-26T10:00:00Z",
  source: "api",
  model: "gpt",
  agent_run_id: null,
  guardrail_outcome: "allowed",
  incomplete: false,
  endpoint_id: 3,
  endpoint_name: "support-faq",
  virtual_key_id: null,
  virtual_key_name: null,
  user_id: 5,
  user_name: "Jane Doe",
  ...extra,
});

let pages: Record<string, unknown>;
const listCalls = () => get.mock.calls.filter(([url]) => url === "/v1/ai-gateway/raw-prompts");

const seenSearch = vi.fn();
function Where() {
  seenSearch(useLocation().search);
  return null;
}

const render = (route = "/ai-gateway/logs?tab=originals") =>
  renderWithProviders(
    <OriginalPromptViewer>
      <OriginalPromptsTab />
      <Where />
    </OriginalPromptViewer>,
    { route },
  );

describe("OriginalPromptsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pages = {
      "first": {
        rows: [
          row(9, { virtual_key_id: 2, virtual_key_name: "ci-bot", user_id: null, user_name: null }),
          row(8, { guardrail_outcome: "blocked", endpoint_name: null }),
        ],
        next_before_id: 8,
      },
      "8": { rows: [row(7)], next_before_id: null },
    };
    get.mockImplementation((url: string, params: any) => {
      if (url === "/ai-gateway/endpoints") {
        return Promise.resolve({ data: { endpoints: [{ id: 3, display_name: "support-faq" }] } });
      }
      return Promise.resolve({
        data: { message: "OK", data: pages[params.before_id ?? "first"] },
      });
    });
    post.mockReturnValue(new Promise(() => {}));
  });

  it("lists the stored prompts and opens none of them by itself", async () => {
    render();

    expect(await screen.findByText("ci-bot")).toBeInTheDocument();
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getByText("Allowed")).toBeInTheDocument();
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.getByText("Endpoint deleted")).toBeInTheDocument();
    for (const column of ["Time", "Endpoint", "Key or user", "Guardrail outcome", "Action"]) {
      expect(screen.getByRole("columnheader", { name: column })).toBeInTheDocument();
    }
    expect(
      screen.getByText("Opening a prompt is recorded in the audit ledger."),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("opens the clicked prompt with one request and no log id", async () => {
    render();
    await screen.findByText("ci-bot");

    fireEvent.click(screen.getAllByRole("button", { name: "View original prompt" })[1]);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual(["/v1/ai-gateway/raw-prompts/ref-8/read", {}]);
  });

  it("loads the next page by next_before_id", async () => {
    render();
    await screen.findByText("ci-bot");

    fireEvent.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(listCalls()[1][1]).toMatchObject({ before_id: 8 });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Load more" })).toBeNull());
  });

  it("reads the filters from the URL", async () => {
    render(
      "/ai-gateway/logs?tab=originals&endpoint=3&outcome=blocked&from=2026-12-01&to=2026-12-02",
    );

    await waitFor(() => expect(listCalls()).toHaveLength(1));
    expect(listCalls()[0][1]).toMatchObject({
      endpoint_id: "3",
      outcome: "blocked",
      from: new Date(2026, 11, 1, 0, 0, 0, 0).toISOString(),
      to: new Date(2026, 11, 2, 23, 59, 59, 999).toISOString(),
    });
  });

  it("ignores filter values that the URL should not have", async () => {
    render("/ai-gateway/logs?tab=originals&endpoint=x&outcome=maybe&from=yesterday");

    await waitFor(() => expect(listCalls()).toHaveLength(1));
    const params = listCalls()[0][1];
    for (const name of ["endpoint_id", "outcome", "from", "to"]) {
      expect(params).not.toHaveProperty(name);
    }
  });

  it("puts a chosen filter in the URL", async () => {
    render();
    await screen.findByText("ci-bot");

    // The endpoint filter is the first combobox, the outcome filter the second.
    fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);
    fireEvent.click(await screen.findByRole("option", { name: "Blocked" }));

    expect(seenSearch).toHaveBeenLastCalledWith("?tab=originals&outcome=blocked");
  });

  it("shows an endpoint of the URL that is not in the list by its id", async () => {
    render("/ai-gateway/logs?tab=originals&endpoint=77");
    await screen.findByText("ci-bot");

    expect(screen.getAllByRole("combobox")[0]).toHaveTextContent("Endpoint 77");
  });

  it("shows an endpoint of the URL by its name", async () => {
    render("/ai-gateway/logs?tab=originals&endpoint=3");

    await waitFor(() =>
      expect(screen.getAllByRole("combobox")[0]).toHaveTextContent("support-faq"),
    );
  });

  it("does not list a late answer for an earlier filter", async () => {
    let answerAll: (value: unknown) => void = () => {};
    const answered = get.getMockImplementation() as (url: string, params: any) => unknown;
    get.mockImplementation((url: string, params: any) => {
      if (url !== "/v1/ai-gateway/raw-prompts") return answered(url, params);
      if (!params.outcome) return new Promise((resolve) => (answerAll = resolve));
      return Promise.resolve({
        data: {
          data: { rows: [row(4, { user_name: "Blocked caller" })], next_before_id: null },
        },
      });
    });
    render();
    fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);
    fireEvent.click(await screen.findByRole("option", { name: "Blocked" }));
    await screen.findByText("Blocked caller");

    await act(async () => answerAll({ data: { data: pages.first } }));

    expect(screen.getByText("Blocked caller")).toBeInTheDocument();
    expect(screen.queryByText("ci-bot")).toBeNull();
  });

  it("says that nothing matches, or that nothing is stored", async () => {
    pages.first = { rows: [], next_before_id: null };
    const { unmount } = render();
    expect(await screen.findByText("No original prompts are stored.")).toBeInTheDocument();
    unmount();

    render("/ai-gateway/logs?tab=originals&outcome=blocked");
    expect(await screen.findByText("No prompts match these filters.")).toBeInTheDocument();
  });

  it("says why the list could not be read", async () => {
    get.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error("x"), {
          status: 502,
          response: { error: { code: "ai_gateway_unavailable" } },
        }),
      ),
    );
    render();

    expect(
      await screen.findByText("The AI Gateway cannot be reached. Try again."),
    ).toBeInTheDocument();
  });
});
