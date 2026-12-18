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

const isAdmin = { value: true };
vi.mock("../../../../application/hooks/useIsAdmin", () => ({ useIsAdmin: () => isAdmin.value }));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import CustomException from "../../../../infrastructure/exceptions/customException";
import SpendLimits, { type SpendLimit } from "./SpendLimits";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const mockPost = apiServices.post as unknown as ReturnType<typeof vi.fn>;
const mockPut = apiServices.put as unknown as ReturnType<typeof vi.fn>;
const mockDelete = apiServices.delete as unknown as ReturnType<typeof vi.fn>;

function makeLimit(overrides: Partial<SpendLimit> = {}): SpendLimit {
  return {
    id: 1,
    name: "Prod key cap",
    scope: "key",
    virtual_key_id: 7,
    virtual_key_name: "prod-app",
    tag_name: null,
    tag_value: null,
    end_user: null,
    period: "month",
    max_budget_usd: 10,
    max_tokens: null,
    tpm_limit: null,
    rpm_limit: null,
    is_active: true,
    period_start: "2026-12-01T00:00:00+00:00",
    spend_usd: 1.2345,
    tokens: 5000,
    subjects: 1,
    ...overrides,
  };
}

const KEY_TAGS = [
  { name: "team", value: "search" },
  { name: "team", value: "risk" },
  { name: "project", value: "chatbot" },
];
const VIRTUAL_KEYS = [
  { id: 7, name: "prod-app", revoked_at: null },
  { id: 8, name: "old-app", revoked_at: "2026-11-01T00:00:00Z" },
];

function mockLoad(limits: SpendLimit[] = []) {
  mockGet.mockImplementation((url: string) => {
    if (url === "/ai-gateway/spend-limits") return Promise.resolve({ data: { data: limits } });
    if (url === "/ai-gateway/spend-limits/key-tags") {
      return Promise.resolve({ data: { data: KEY_TAGS } });
    }
    if (url === "/ai-gateway/virtual-keys")
      return Promise.resolve({ data: { data: VIRTUAL_KEYS } });
    return Promise.resolve({ data: {} });
  });
}

function pick(comboboxIndex: number, option: string) {
  const dialog = screen.getByRole("dialog");
  fireEvent.mouseDown(within(dialog).getAllByRole("combobox")[comboboxIndex]);
  fireEvent.click(screen.getByRole("option", { name: option }));
}

async function openAddForm() {
  fireEvent.click(await screen.findByRole("button", { name: "Add limit" }));
  await screen.findByRole("dialog");
  await waitFor(() => expect(mockGet).toHaveBeenCalledWith("/ai-gateway/virtual-keys"));
}

function submit(name: string) {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
}

describe("AIGateway - Settings - SpendLimits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.value = true;
    mockLoad();
    mockPost.mockResolvedValue({ data: { data: { id: 9 } } });
    mockPut.mockResolvedValue({ data: { data: { id: 1 } } });
    mockDelete.mockResolvedValue({ data: { data: { id: 1 } } });
  });

  it("shows an empty state when there are no limits", async () => {
    renderWithProviders(<SpendLimits />);
    expect(await screen.findByText("No spend limits yet.")).toBeInTheDocument();
  });

  it("lists limits with what they apply to, their caps and this period's usage", async () => {
    mockLoad([
      makeLimit(),
      makeLimit({
        id: 2,
        name: "Search team",
        scope: "tag",
        virtual_key_id: null,
        virtual_key_name: null,
        tag_name: "team",
        tag_value: "search",
        period: "week",
        max_budget_usd: null,
        max_tokens: 100000,
        tokens: 2500,
      }),
      makeLimit({
        id: 3,
        name: "Per user",
        scope: "end_user",
        virtual_key_id: null,
        virtual_key_name: null,
        period: "day",
        max_budget_usd: 2,
        spend_usd: 0.5,
        subjects: 3,
      }),
      makeLimit({
        id: 4,
        name: "Alice rate",
        scope: "end_user",
        virtual_key_id: null,
        virtual_key_name: null,
        end_user: "alice",
        max_budget_usd: null,
        rpm_limit: 60,
        is_active: false,
      }),
    ]);
    renderWithProviders(<SpendLimits />);

    expect(await screen.findByText("Key: prod-app")).toBeInTheDocument();
    expect(screen.getByText("$1.2345 of $10.00")).toBeInTheDocument();
    expect(screen.getByText("Budget: $10.00")).toBeInTheDocument();

    expect(screen.getByText("Tag: team = search")).toBeInTheDocument();
    expect(screen.getByText("2,500 of 100,000 tokens")).toBeInTheDocument();
    expect(screen.getByText("Week")).toBeInTheDocument();

    expect(screen.getByText("Each end user")).toBeInTheDocument();
    expect(screen.getByText("Highest user")).toBeInTheDocument();
    expect(screen.getByText("$0.5000 of $2.00")).toBeInTheDocument();
    expect(screen.getByText("3 users")).toBeInTheDocument();

    expect(screen.getByText("End user: alice")).toBeInTheDocument();
    expect(screen.getByText("Requests per minute: 60")).toBeInTheDocument();
    expect(screen.getByText("Per minute only")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();
  });

  it("shows the list read-only to non-admins", async () => {
    isAdmin.value = false;
    mockLoad([makeLimit()]);
    renderWithProviders(<SpendLimits />);

    expect(await screen.findByText("Key: prod-app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add limit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Prod key cap" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete Prod key cap" })).not.toBeInTheDocument();
    // Only Admins load what the form picks from.
    expect(mockGet).not.toHaveBeenCalledWith("/ai-gateway/virtual-keys");
  });

  it("shows a retry when the list fails to load", async () => {
    mockGet.mockRejectedValueOnce(new Error("boom"));
    renderWithProviders(<SpendLimits />);

    expect(await screen.findByText("Failed to load spend limits.")).toBeInTheDocument();
    mockLoad([makeLimit()]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Key: prod-app")).toBeInTheDocument();
  });

  it("requires a name, the scope's fields and at least one cap", async () => {
    renderWithProviders(<SpendLimits />);
    await openAddForm();

    submit("Add limit");
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Cap" } });
    submit("Add limit");
    expect(await screen.findByText("Choose the virtual key")).toBeInTheDocument();

    pick(1, "prod-app");
    submit("Add limit");
    expect(
      await screen.findByText(
        "Set at least one limit: budget, tokens, tokens per minute or requests per minute",
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Max tokens/), { target: { value: "1.5" } });
    submit("Add limit");
    expect(await screen.findByText("Enter tokens as a whole number above 0")).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("offers active keys only, and the revoked key a limit already uses", async () => {
    renderWithProviders(<SpendLimits />);
    await openAddForm();

    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(within(dialog).getAllByRole("combobox")[1]);
    expect(screen.getByRole("option", { name: "prod-app" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /old-app/ })).not.toBeInTheDocument();
  });

  it("creates a key limit", async () => {
    renderWithProviders(<SpendLimits />);
    await openAddForm();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "  Prod cap " } });
    pick(1, "prod-app");
    fireEvent.change(screen.getByLabelText(/^Max budget/), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText(/^Requests per minute/), { target: { value: "60" } });
    submit("Add limit");

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith("/ai-gateway/spend-limits", {
        name: "Prod cap",
        scope: "key",
        period: "month",
        is_active: true,
        virtual_key_id: 7,
        max_budget_usd: 25,
        max_tokens: null,
        tpm_limit: null,
        rpm_limit: 60,
      });
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("creates a tag limit from the key tags, with values for the chosen name", async () => {
    renderWithProviders(<SpendLimits />);
    await openAddForm();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Search" } });
    pick(0, "Key tag");
    submit("Add limit");
    expect(await screen.findByText("Choose the tag name")).toBeInTheDocument();

    pick(1, "team");
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(within(dialog).getAllByRole("combobox")[2]);
    expect(screen.getByRole("option", { name: "search" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "risk" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "chatbot" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "search" }));

    fireEvent.change(screen.getByLabelText(/^Max tokens/), { target: { value: "1000" } });
    submit("Add limit");

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/spend-limits",
        expect.objectContaining({
          scope: "tag",
          tag_name: "team",
          tag_value: "search",
          max_tokens: 1000,
        }),
      );
    });
  });

  it("sends no end user for a limit on each end user", async () => {
    renderWithProviders(<SpendLimits />);
    await openAddForm();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Per user" } });
    pick(0, "End user");
    fireEvent.change(screen.getByLabelText(/^Tokens per minute/), { target: { value: "5000" } });
    submit("Add limit");

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/spend-limits",
        expect.objectContaining({ scope: "end_user", end_user: null, tpm_limit: 5000 }),
      );
    });
  });

  it("edits a limit with PUT and shows the gateway's reason when it refuses", async () => {
    mockLoad([makeLimit({ id: 5 })]);
    mockPut.mockRejectedValueOnce(
      new CustomException("Request failed", 400, { detail: "Virtual key not found" }),
    );
    renderWithProviders(<SpendLimits />);

    fireEvent.click(await screen.findByRole("button", { name: "Edit Prod key cap" }));
    await screen.findByRole("dialog");
    expect(screen.getByLabelText(/^Name/)).toHaveValue("Prod key cap");
    fireEvent.change(screen.getByLabelText(/^Max budget/), { target: { value: "50" } });
    submit("Save limit");

    expect(await screen.findByText("Virtual key not found")).toBeInTheDocument();
    expect(mockPut).toHaveBeenCalledWith(
      "/ai-gateway/spend-limits/5",
      expect.objectContaining({ virtual_key_id: 7, max_budget_usd: 50 }),
    );
  });

  it("deletes a limit after confirmation", async () => {
    mockLoad([makeLimit({ id: 5 })]);
    renderWithProviders(<SpendLimits />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete Prod key cap" }));
    expect(mockDelete).not.toHaveBeenCalled();
    submit("Delete limit");

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("/ai-gateway/spend-limits/5"));
  });
});
