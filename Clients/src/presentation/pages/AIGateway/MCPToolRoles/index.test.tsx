import { screen, waitFor, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import CustomException from "../../../../infrastructure/exceptions/customException";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const isAdmin = vi.hoisted(() => ({ value: true }));
vi.mock("../../../../application/hooks/useIsAdmin", () => ({ useIsAdmin: () => isAdmin.value }));

vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, title, actionButton }: any) => (
    <div data-testid="page-header">
      <h1>{title}</h1>
      {actionButton}
      {children}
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

vi.mock("../../../components/Skeletons", () => ({
  default: () => <div data-testid="skeleton" />,
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import MCPToolRolesPage from "./index";

const roles = [
  {
    id: 1,
    name: "Support reader",
    description: "Read-only support tools",
    max_risk_level: "low",
    allowed_server_ids: [10],
    allowed_tools: ["search", "github-list_*"],
    agent_keys: [
      { id: 7, name: "Support bot" },
      { id: 8, name: "Triage bot" },
    ],
  },
  {
    id: 2,
    name: "Operator",
    description: null,
    max_risk_level: "critical",
    allowed_server_ids: [],
    allowed_tools: [],
    agent_keys: [],
  },
];

const servers = [
  { id: 10, name: "GitHub" },
  { id: 11, name: "Slack" },
];

const mockGets = (roleRows: any[] = roles) => {
  (apiServices.get as any).mockImplementation((url: string) => {
    if (url === "/ai-gateway/mcp/tool-roles") return Promise.resolve({ data: { data: roleRows } });
    if (url === "/ai-gateway/mcp/servers") return Promise.resolve({ data: { servers } });
    return Promise.reject(new Error(`unexpected ${url}`));
  });
};

describe("MCPToolRolesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.value = true;
  });

  it("renders a row per role with servers, tools and key counts", async () => {
    mockGets();
    renderWithProviders(<MCPToolRolesPage />);

    expect(await screen.findByText("Support reader")).toBeInTheDocument();
    expect(screen.getByText("Operator")).toBeInTheDocument();
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getByText("All servers")).toBeInTheDocument();
    expect(screen.getByText("All tools")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("shows the empty state when there are no roles", async () => {
    mockGets([]);
    renderWithProviders(<MCPToolRolesPage />);
    expect(await screen.findByTestId("empty-state")).toBeInTheDocument();
  });

  it("shows the add button and row actions to an Admin", async () => {
    mockGets();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");
    expect(screen.getByRole("button", { name: "Add tool role" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Edit tool role" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Delete tool role" })).toHaveLength(2);
  });

  it("hides the add button and row actions from a non-Admin", async () => {
    isAdmin.value = false;
    mockGets();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");
    expect(screen.queryByRole("button", { name: "Add tool role" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit tool role" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete tool role" })).not.toBeInTheDocument();
  });

  it("creates a role with the tools split and trimmed", async () => {
    mockGets();
    (apiServices.post as any).mockResolvedValue({ data: { data: { id: 3 } } });
    const user = userEvent.setup();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");

    await user.click(screen.getByRole("button", { name: "Add tool role" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "  Reporter ");
    await user.type(within(dialog).getByLabelText("Tools"), " search , github-list_* ,, ");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(apiServices.post).toHaveBeenCalledWith("/ai-gateway/mcp/tool-roles", {
        name: "Reporter",
        max_risk_level: "low",
        allowed_server_ids: [],
        allowed_tools: ["search", "github-list_*"],
      }),
    );
  });

  it("requires a name before creating", async () => {
    mockGets();
    const user = userEvent.setup();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");

    await user.click(screen.getByRole("button", { name: "Add tool role" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));

    expect(await within(dialog).findByText("Name is required")).toBeInTheDocument();
    expect(apiServices.post).not.toHaveBeenCalled();
  });

  it("shows the server's message when the name is already taken", async () => {
    mockGets();
    (apiServices.post as any).mockRejectedValue(
      new CustomException("Request failed", 409, {
        detail: "A tool role named 'Operator' already exists",
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");

    await user.click(screen.getByRole("button", { name: "Add tool role" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Operator");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));

    expect(
      await within(dialog).findByText("A tool role named 'Operator' already exists"),
    ).toBeInTheDocument();
  });

  it("patches an existing role from the edit dialog", async () => {
    mockGets();
    (apiServices.patch as any).mockResolvedValue({ data: { data: { id: 1 } } });
    const user = userEvent.setup();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");

    await user.click(screen.getAllByRole("button", { name: "Edit tool role" })[0]);
    const dialog = await screen.findByRole("dialog");
    const name = within(dialog).getByLabelText("Name");
    expect(name).toHaveValue("Support reader");
    expect(within(dialog).getByLabelText("Tools")).toHaveValue("search, github-list_*");
    await user.clear(name);
    await user.type(name, "Support lead");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiServices.patch).toHaveBeenCalledWith("/ai-gateway/mcp/tool-roles/1", {
        name: "Support lead",
        description: "Read-only support tools",
        max_risk_level: "low",
        allowed_server_ids: [10],
        allowed_tools: ["search", "github-list_*"],
      }),
    );
  });

  it("names the keys that lose the role in the delete dialog and deletes", async () => {
    mockGets();
    (apiServices.delete as any).mockResolvedValue({ data: { deleted: true, agent_keys: [] } });
    const user = userEvent.setup();
    renderWithProviders(<MCPToolRolesPage />);
    await screen.findByText("Support reader");

    await user.click(screen.getAllByRole("button", { name: "Delete tool role" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Support bot/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Triage bot/)).toBeInTheDocument();
    expect(within(dialog).getByText(/no risk ceiling/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete role" }));
    await waitFor(() =>
      expect(apiServices.delete).toHaveBeenCalledWith("/ai-gateway/mcp/tool-roles/1"),
    );
  });
});
