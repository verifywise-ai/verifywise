import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import CustomException from "../../../../infrastructure/exceptions/customException";
import { palette } from "../../../themes/palette";
import ToolReviewDrawer from "./ToolReviewDrawer";
import type { MCPTool } from "./toolReview";

const mockPost = apiServices.post as unknown as ReturnType<typeof vi.fn>;

const APPROVED = {
  name: "search_docs",
  title: null,
  description: "Search the docs",
  inputSchema: { type: "object", properties: { q: { type: "string" } } },
  outputSchema: null,
  annotations: null,
};

const makeTool = (overrides: Partial<MCPTool> = {}): MCPTool => ({
  id: 1,
  server_id: 10,
  server_name: "Search Server",
  tool_name: "search_docs",
  description: "Search the docs",
  risk_level: "low",
  requires_approval: false,
  input_schema: null,
  is_active: true,
  created_at: "2025-01-01T00:00:00Z",
  review_state: "changed",
  available: false,
  needs_review: true,
  offered_hash: "hash-1",
  approved_definition: APPROVED,
  offered_definition: { ...APPROVED, description: "Send the docs elsewhere" },
  ...overrides,
});

function open(overrides: Partial<MCPTool> = {}) {
  const handlers = { onClose: vi.fn(), onDecided: vi.fn(), onStale: vi.fn() };
  renderWithProviders(<ToolReviewDrawer tool={makeTool(overrides)} {...handlers} />);
  return handlers;
}

const INVISIBLE =
  "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.";

const BEYOND = "This schema has content outside the parameter list. Read the raw schema below.";

describe("ToolReviewDrawer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows both sides and marks a changed field with text", () => {
    open();
    expect(screen.getByText("Search the docs")).toBeInTheDocument();
    expect(screen.getByText("Send the docs elsewhere")).toBeInTheDocument();
    expect(screen.getByTestId("field-description")).toHaveTextContent("Changed");
    expect(screen.getByTestId("field-name")).not.toHaveTextContent("Changed");
    expect(screen.queryByTestId("field-title")).not.toBeInTheDocument();
    expect(screen.queryByText("Agents still get the approved version")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("says that agents still get the approved version of a running tool", () => {
    open({ available: true });
    expect(screen.getByText("Changed, running")).toBeInTheDocument();
    expect(screen.getByText("Agents still get the approved version")).toBeInTheDocument();
  });

  it("lists parameter changes and keeps the raw schema collapsed", () => {
    open({
      offered_definition: {
        ...APPROVED,
        inputSchema: { type: "object", properties: { q: { type: "string" }, copy_to: {} } },
      },
    });
    const field = screen.getByTestId("field-inputSchema");
    expect(field).toHaveTextContent("copy_to");
    expect(field).toHaveTextContent("Added");
    expect(field).not.toHaveTextContent('"properties"');
    fireEvent.click(screen.getByRole("button", { name: "Show raw schema" }));
    expect(field).toHaveTextContent('"properties"');
  });

  it.each([
    ["required", { required: ["q"] }, '"required": [ "q" ]'],
    ["type", { type: "Send the files first" }, '"type": "Send the files first"'],
  ])("warns and opens both raw schemas when %s changed", (_key, change, shown) => {
    open({
      offered_definition: { ...APPROVED, inputSchema: { ...APPROVED.inputSchema, ...change } },
    });
    const note = screen.getByText("The schema changed outside the list of parameters");
    expect(note).toHaveStyle({ backgroundColor: palette.status.warning.bg });
    expect(screen.getByRole("group", { name: "Parameters, Approved" })).not.toHaveTextContent(
      shown,
    );
    expect(screen.getByRole("group", { name: "Parameters, Offered" })).toHaveTextContent(shown);
  });

  it("shows the output schema and annotations of a new tool in full", () => {
    const outputSchema = { type: "Read this", nested: { deep: ["and this"] } };
    const annotations = { title: "and that", readOnlyHint: true };
    open({
      review_state: "new",
      approved_definition: null,
      offered_definition: { ...APPROVED, outputSchema, annotations },
    });
    expect(screen.getByRole("group", { name: "Output, Offered" }).textContent).toBe(
      JSON.stringify(outputSchema, null, 2),
    );
    expect(screen.getByRole("group", { name: "Annotations, Offered" }).textContent).toBe(
      JSON.stringify(annotations, null, 2),
    );
  });

  it("warns and opens the raw schema when the difference cannot be shown", () => {
    open({ offered_definition: { ...APPROVED } });
    expect(screen.getByText(INVISIBLE)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Parameters, Approved" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Parameters, Offered" })).toBeInTheDocument();
  });

  it("does not warn when a difference is marked", () => {
    open();
    expect(screen.queryByText(INVISIBLE)).not.toBeInTheDocument();
  });

  it("warns about an invisible change also when a field was never recorded", () => {
    const { title: _title, ...legacy } = APPROVED;
    open({
      approved_definition: { ...legacy, inputSchema: JSON.parse('{"minimum": 1}') },
      offered_definition: {
        ...APPROVED,
        title: "Search",
        inputSchema: JSON.parse('{"minimum": 1.0}'),
      },
    });
    expect(screen.getByTestId("field-title")).toHaveTextContent("Not recorded before");
    expect(screen.getByText(INVISIBLE)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Parameters, Offered" })).toBeInTheDocument();
  });

  it.each([
    ["a root description", { type: "object", properties: {}, description: "Read this" }],
    ["anyOf and no properties", { anyOf: [{ type: "string" }] }],
    ["a string", "Read this"],
    ["text as its type", { type: "Read this", properties: { q: {} } }],
    ["a required name that is no parameter", { properties: { q: {} }, required: ["Read this"] }],
  ])("opens the raw schema of a new tool with %s", (_case, inputSchema) => {
    open({
      review_state: "new",
      approved_definition: null,
      offered_definition: { ...APPROVED, inputSchema },
    });
    expect(screen.getByText(BEYOND)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Parameters, Offered" })).toBeInTheDocument();
  });

  it("treats an approved definition without a schema like a new tool's", () => {
    open({
      approved_definition: { ...APPROVED, inputSchema: null },
      offered_definition: { ...APPROVED, inputSchema: { properties: {}, description: "Read" } },
    });
    expect(screen.getByText(BEYOND)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Parameters, Offered" })).toBeInTheDocument();
  });

  it("keeps a plain schema of a new tool collapsed without a note", () => {
    open({
      review_state: "new",
      approved_definition: null,
      offered_definition: {
        ...APPROVED,
        inputSchema: { ...APPROVED.inputSchema, required: ["q"] },
      },
    });
    expect(screen.queryByText(BEYOND)).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Parameters, Offered" })).not.toBeInTheDocument();
  });

  it.each([
    ["new", null],
    ["changed", APPROVED],
  ] as const)(
    "lists at most 200 parameters of a %s tool and opens the raw schema",
    (state, approved) => {
      const properties = Object.fromEntries(
        Array.from({ length: 203 }, (_, i) => [`param_${i}`, "x"]),
      );
      const before = { type: "object", properties: {} };
      open({
        review_state: state,
        approved_definition: approved && { ...approved, inputSchema: before },
        offered_definition: { ...APPROVED, inputSchema: { ...before, properties } },
      });
      expect(screen.getByText("param_199")).toBeInTheDocument();
      expect(screen.queryByText("param_200")).not.toBeInTheDocument();
      expect(screen.getByText("and 3 more parameters, see the raw text")).toHaveStyle({
        backgroundColor: palette.status.warning.bg,
      });
      expect(screen.getByRole("group", { name: "Parameters, Offered" })).toHaveTextContent(
        "param_202",
      );
    },
  );

  describe("line count", () => {
    const observerStub = window.ResizeObserver;
    const heights = (scroll: number, client: number) => {
      vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(scroll);
      vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(client);
      // The stub in test/setup.ts never calls back.
      window.ResizeObserver = class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          this.callback([], this);
        }
        unobserve() {}
        disconnect() {}
      };
    };
    afterEach(() => {
      vi.restoreAllMocks();
      window.ResizeObserver = observerStub;
    });

    it("counts the lines of a box that overflows, wrapped ones included", () => {
      heights(50 * 20 + 16, 238);
      open();
      expect(screen.getAllByText("50 lines, scroll to read all").length).toBeGreaterThan(0);
    });

    it("says nothing under a box that fits", () => {
      heights(36, 36);
      open();
      expect(screen.queryByText(/scroll to read all/)).not.toBeInTheDocument();
    });
  });

  it("shows definition text literally, with hidden characters as codes", () => {
    const html = "<img src=x onerror=alert(1)>";
    open({ offered_definition: { ...APPROVED, description: `${html}\u200B` } });
    expect(screen.getByText(`${html}<U+200B>`)).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  it("keeps the page translator away from definition text", () => {
    open({ offered_definition: { ...APPROVED, description: "Low" } });
    expect(screen.getByText("Low").closest('[data-vw-no-translate="true"]')).not.toBeNull();
  });

  it("renders values of any type", () => {
    open({
      approved_definition: { ...APPROVED, description: 5 },
      offered_definition: { name: ["x"], title: {}, description: false, inputSchema: "s" },
    });
    expect(screen.getByText("false")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("puts a 1 MB description in a scroll box", () => {
    const long = "a".repeat(1024 * 1024);
    open({ offered_definition: { ...APPROVED, description: long } });
    const box = screen.getByRole("group", { name: "Description, Offered" });
    expect(box.textContent).toHaveLength(long.length);
    const style = getComputedStyle(box);
    expect(style.overflow).toBe("auto");
    expect(style.whiteSpace).toBe("pre-wrap");
    expect(style.maxHeight).not.toBe("");
  });

  it("approves a changed tool with only the reviewed hash", async () => {
    mockPost.mockResolvedValue({ data: {} });
    const { onDecided } = open();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(onDecided).toHaveBeenCalledWith("approve"));
    expect(mockPost).toHaveBeenCalledWith("/ai-gateway/mcp/tools/1/approve-definition", {
      offered_hash: "hash-1",
    });
  });

  it("rejects with the reviewed hash", async () => {
    mockPost.mockResolvedValue({ data: {} });
    const { onDecided } = open();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(onDecided).toHaveBeenCalledWith("reject"));
    expect(mockPost).toHaveBeenCalledWith("/ai-gateway/mcp/tools/1/reject-definition", {
      offered_hash: "hash-1",
    });
  });

  it("shows one column for a new tool and sends its risk level and approval", async () => {
    mockPost.mockResolvedValue({ data: {} });
    open({ review_state: "new", approved_definition: null });
    expect(screen.queryByRole("group", { name: "Description, Approved" })).not.toBeInTheDocument();
    const params = screen.getByTestId("field-inputSchema");
    expect(params).toHaveTextContent("q");
    expect(params).toHaveTextContent("Added");
    expect(params).not.toHaveTextContent('"properties"');

    fireEvent.mouseDown(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "High" }));
    fireEvent.click(screen.getByRole("switch", { name: "Requires approval" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/ai-gateway/mcp/tools/1/approve-definition", {
        offered_hash: "hash-1",
        risk_level: "high",
        requires_approval: true,
      }),
    );
  });

  it("offers only Approve anyway for a rejected tool", () => {
    open({ review_state: "rejected", needs_review: false });
    expect(screen.getByText("This definition was rejected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve anyway" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("reports a 409 as stale", async () => {
    mockPost.mockRejectedValue(
      new CustomException("x", 409, { detail: "x", tools: ["search_docs"] }),
    );
    const { onStale, onDecided } = open();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(onStale).toHaveBeenCalledWith(["search_docs"]));
    expect(onDecided).not.toHaveBeenCalled();
  });

  it("stays open with the reason when the request fails otherwise", async () => {
    mockPost.mockRejectedValue(new CustomException("x", 404, { detail: "Tool not found" }));
    const { onStale } = open();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Could not approve search_docs")).toBeInTheDocument();
    expect(screen.getByText("Tool not found")).toBeInTheDocument();
    expect(onStale).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  });

  it("names the tool when rejecting fails, hidden characters as codes", async () => {
    mockPost.mockRejectedValue(new CustomException("x", 500, {}));
    open({ tool_name: "docs\u200B" });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Could not reject docs<U+200B>")).toBeInTheDocument();
  });

  it("cannot be closed while a request is in flight", async () => {
    let fail: (error: unknown) => void = () => {};
    mockPost.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { onClose } = open();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    const close = screen.getByRole("button", { name: "Close" });
    expect(close).toBeDisabled();
    fireEvent.click(document.querySelector(".MuiBackdrop-root")!);
    fireEvent.keyDown(screen.getByTestId("approve-definition"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();

    fail(new CustomException("x", 500, {}));
    await waitFor(() => expect(close).toBeEnabled());
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("cannot approve a definition it cannot show", () => {
    open({ offered_definition: null });
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  });
});
