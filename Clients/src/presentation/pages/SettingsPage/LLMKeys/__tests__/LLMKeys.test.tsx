import { screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { LLMKeysModel } from "../../../../../domain/models/Common/llmKeys/llmKeys.model";

let mockUserRoleName = "Admin";

/** Shows the current query string, so a test can see the deep link removed. */
const SearchProbe = () => <span data-testid="search">{useLocation().search}</span>;
vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: mockUserRoleName, organizationId: 1 }),
}));

const mockGetLLMKeys = vi.fn();
const mockCreateLLMKey = vi.fn();
const mockEditLLMKey = vi.fn();
const mockDeleteLLMKey = vi.fn();
const mockListModels = vi.fn();
const mockListStoredModels = vi.fn();

vi.mock("../../../../../application/repository/llmKeys.repository", () => ({
  getLLMKeys: (...args: any[]) => mockGetLLMKeys(...args),
  createLLMKey: (...args: any[]) => mockCreateLLMKey(...args),
  editLLMKey: (...args: any[]) => mockEditLLMKey(...args),
  deleteLLMKey: (...args: any[]) => mockDeleteLLMKey(...args),
  listLLMKeyModels: (...args: any[]) => mockListModels(...args),
  listStoredLLMKeyModels: (...args: any[]) => mockListStoredModels(...args),
}));

import LLMKeys from "../index";
import groqLogo from "../../../../assets/icons/ai-providers/groq.svg";

const buildKey = (overrides: Partial<LLMKeysModel> = {}) =>
  LLMKeysModel.createNewKey({
    id: 1,
    name: "Anthropic",
    key: "sk-ant-abc",
    model: "claude-3-5-sonnet-20241022",
    url: null,
    custom_headers: null,
    created_at: "2025-01-01T00:00:00Z",
    ...overrides,
  } as LLMKeysModel);

/** A model list as the repository returns it. */
const modelList = (
  models: Array<[id: string, name: string]>,
  defaultModel: string | null = models[0]?.[0] ?? null,
  complete = true,
) => ({ models: models.map(([id, name]) => ({ id, name })), defaultModel, complete });

const DEFAULT_LIST = modelList(
  [
    ["model-a", "Model A"],
    ["model-b", "Model B"],
  ],
  "model-b",
);

/** The model list loads 600 ms after the key last changed. */
const LIST_TIMEOUT = { timeout: 3000 };

/** Waits until the listed models are offered and one is preselected. */
const waitForModels = (selected = "Model B") =>
  waitFor(() => expect(screen.getByRole("combobox")).toHaveTextContent(selected), LIST_TIMEOUT);

/** The error the network layer throws: `response` is the response body. */
const listError = (code: string, message: string) =>
  Object.assign(new Error(message), {
    status: code === "unreachable" ? 409 : 400,
    response: {
      message: code === "unreachable" ? "Conflict" : "Bad Request",
      data: { message, code },
    },
  });

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

describe("LLMKeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserRoleName = "Admin";
    mockGetLLMKeys.mockResolvedValue({ data: { data: [] } });
    mockListModels.mockResolvedValue(DEFAULT_LIST);
    mockListStoredModels.mockResolvedValue(DEFAULT_LIST);
  });

  it("shows the empty state when there are no keys", async () => {
    renderWithProviders(<LLMKeys />);
    await waitFor(() => {
      expect(screen.getByText("No LLM keys yet")).toBeInTheDocument();
    });
  });

  it("renders existing keys", async () => {
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    renderWithProviders(<LLMKeys />);
    await waitFor(() => {
      expect(screen.getByText("Anthropic")).toBeInTheDocument();
    });
    expect(screen.getByText("claude-3-5-sonnet-20241022")).toBeInTheDocument();
  });

  it("renders a custom endpoint key with its URL", async () => {
    mockGetLLMKeys.mockResolvedValue({
      data: {
        data: [
          buildKey({
            name: "Custom",
            url: "https://my-proxy.example.com/v1",
            model: "llama-3",
          }),
        ],
      },
    });
    renderWithProviders(<LLMKeys />);
    await waitFor(() => {
      expect(screen.getByText("Custom endpoint")).toBeInTheDocument();
    });
    expect(screen.getByText("https://my-proxy.example.com/v1")).toBeInTheDocument();
  });

  it("shows an error alert when fetching keys fails", async () => {
    mockGetLLMKeys.mockRejectedValue(new Error("boom"));
    renderWithProviders(<LLMKeys />);
    await waitFor(() => {
      expect(screen.getByText("Failed to fetch LLM Keys")).toBeInTheDocument();
    });
  });

  it("shows no error when a cached list whose refetch failed reloads on mount", async () => {
    // A list loaded elsewhere (e.g. the Advisor), then a refetch failed: the
    // cache holds the list with status "error", which it keeps while it
    // refetches on this page's mount.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(["llmKeys", 1], [buildKey()]);
    await queryClient
      .fetchQuery({ queryKey: ["llmKeys", 1], queryFn: () => Promise.reject(new Error("blip")) })
      .catch(() => undefined);
    expect(queryClient.getQueryState(["llmKeys", 1])?.status).toBe("error");

    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    renderWithProviders(<LLMKeys />, { queryClient });

    await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());
    expect(screen.queryByText("Failed to fetch LLM Keys")).not.toBeInTheDocument();
  });

  it("opens the add-key modal and creates a key using a custom endpoint", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());

    await user.click(screen.getByText("Add API key"));
    expect(screen.getByRole("heading", { name: "Add API key" })).toBeInTheDocument();

    await user.click(screen.getByText("Custom"));
    await user.type(screen.getByLabelText(/Endpoint URL/), "https://my-proxy.example.com/v1");
    await user.type(screen.getByLabelText(/^API key/), "sk-custom-newkey");
    await waitForModels();

    mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey({ name: "Custom" })] } });

    await user.click(screen.getByText("Add key"));

    await waitFor(() => {
      expect(mockCreateLLMKey).toHaveBeenCalled();
    });
    const [{ body }] = mockCreateLLMKey.mock.calls[0];
    expect(body.name).toBe("Custom");
    expect(body.url).toBe("https://my-proxy.example.com/v1");
    expect(body.model).toBe("model-b");
  });

  it("does not flash the empty state while the list refreshes after adding a key", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());

    await user.click(screen.getByText("Add API key"));
    await user.click(screen.getByText("Custom"));
    await user.type(screen.getByLabelText(/Endpoint URL/), "https://my-proxy.example.com/v1");
    await user.type(screen.getByLabelText(/^API key/), "sk-custom-newkey");
    await waitForModels();

    mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
    let resolveList!: (value: unknown) => void;
    mockGetLLMKeys.mockReturnValue(new Promise((resolve) => (resolveList = resolve)));

    await user.click(screen.getByText("Add key"));
    await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalled());
    await waitFor(() => expect(mockGetLLMKeys).toHaveBeenCalledTimes(2));

    // Still refreshing: a spinner, not "no keys".
    expect(screen.queryByText("No LLM keys yet")).not.toBeInTheDocument();

    resolveList({ data: { data: [buildKey({ name: "Custom" })] } });
    await waitFor(() => expect(screen.getByText("Custom endpoint")).toBeInTheDocument());
  });

  it("shows a custom endpoint URL field when Custom provider is selected", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
    await user.click(screen.getByText("Add API key"));

    await user.click(screen.getByText("Custom"));
    expect(screen.getByLabelText(/Endpoint URL/)).toBeInTheDocument();
    expect(
      screen.getByText("Enter the endpoint URL and API key to load the models they offer."),
    ).toBeInTheDocument();
  });

  it("opens the edit modal pre-filled with existing key data", async () => {
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());

    const editButtons = screen.getAllByRole("button");
    const editIcon = editButtons.find((btn) =>
      btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"),
    );
    expect(editIcon).toBeTruthy();
    await user.click(editIcon!);
    expect(screen.getByText("Edit API key")).toBeInTheDocument();
  });

  it("deletes a key via the delete confirmation modal", async () => {
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    mockDeleteLLMKey.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());

    const buttons = screen.getAllByRole("button");
    const deleteBtn = buttons.find((btn) => btn.querySelector("svg.lucide-trash"));
    await user.click(deleteBtn!);
    expect(screen.getByText("Delete API key")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Features that used this key, including the advisor, may switch to another saved key or stop working.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/will lose access/)).not.toBeInTheDocument();

    await user.click(screen.getByText("Delete"));
    await waitFor(() => {
      expect(mockDeleteLLMKey).toHaveBeenCalledWith("1");
    });
  });

  it("shows an error alert when delete fails", async () => {
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    mockDeleteLLMKey.mockRejectedValue(new Error("fail"));
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());

    const buttons = screen.getAllByRole("button");
    const deleteBtn = buttons.find((btn) => btn.querySelector("svg.lucide-trash"));
    await user.click(deleteBtn!);
    await user.click(screen.getByText("Delete"));

    await waitFor(() => {
      expect(screen.getByText("Failed to delete LLM Key")).toBeInTheDocument();
    });
  });

  it("disables the create button for non-admin roles", async () => {
    mockUserRoleName = "Editor";
    mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey()] } });
    renderWithProviders(<LLMKeys />);
    await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());
    expect(screen.getByText("Create new LLM key").closest("button")).toBeDisabled();
  });

  it("opens the create form when the addKey query is present", async () => {
    renderWithProviders(<LLMKeys />, { route: "/settings/apikeys?addKey=1" });
    expect(await screen.findByRole("heading", { name: "Add API key" })).toBeInTheDocument();
  });

  it("does not open the create form from the deep link for non-admins", async () => {
    mockUserRoleName = "Editor";
    renderWithProviders(<LLMKeys />, { route: "/settings/apikeys?addKey=1" });
    await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
    expect(screen.queryByRole("heading", { name: "Add API key" })).not.toBeInTheDocument();
  });

  it("removes the addKey flag from the URL once the form is open", async () => {
    renderWithProviders(
      <>
        <LLMKeys />
        <SearchProbe />
      </>,
      { route: "/settings/apikeys?addKey=1" },
    );
    expect(await screen.findByRole("heading", { name: "Add API key" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent(/^$/));
  });

  it("removes the addKey flag for non-admins too", async () => {
    mockUserRoleName = "Editor";
    renderWithProviders(
      <>
        <LLMKeys />
        <SearchProbe />
      </>,
      { route: "/settings/apikeys?addKey=1" },
    );
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent(/^$/));
  });

  it("stays closed after the deep-linked form is cancelled", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LLMKeys />, { route: "/settings/apikeys?addKey=1" });
    await screen.findByRole("heading", { name: "Add API key" });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Add API key" })).not.toBeInTheDocument(),
    );
  });

  describe("check on save", () => {
    const checkError = listError;

    /** Opens the add form on Anthropic, with the key's default model selected. */
    const openAnthropicForm = async (user: ReturnType<typeof userEvent.setup>) => {
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
      await user.click(screen.getByText("Anthropic"));
      await user.type(screen.getByLabelText(/^API key/), "sk-ant-usr-abc");
      await waitForModels();
    };

    it("masks the API key input", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      expect(screen.getByLabelText(/^API key/)).toHaveAttribute("type", "password");
    });

    it("sends the Anthropic workspace ID as the anthropic-workspace-id header", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      expect(
        screen.getByText("Only for keys that are not tied to a workspace."),
      ).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^Workspace ID/), " wrkspc_01abc ");

      mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Add key"));

      await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalled());
      const [{ body }] = mockCreateLLMKey.mock.calls[0];
      expect(body.custom_headers).toEqual({ "anthropic-workspace-id": "wrkspc_01abc" });
      expect(body.skip_verification).toBeUndefined();
    });

    it("refuses a workspace ID with spaces", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      await user.type(screen.getByLabelText(/^Workspace ID/), "wrkspc 01");
      expect(screen.getByText("Workspace ID cannot contain spaces.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add key" })).toBeDisabled();
    });

    it("shows a workspace refusal under the workspace field and keeps the form open", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      const message =
        "This Anthropic key is not tied to a workspace. Create the key inside a workspace in the Anthropic Console, or enter the workspace ID.";
      mockCreateLLMKey.mockRejectedValue(checkError("workspace_required", message));

      await user.click(screen.getByText("Add key"));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Workspace ID/)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("heading", { name: "Add API key" })).toBeInTheDocument();
      expect(screen.queryByText("API key added successfully")).not.toBeInTheDocument();
    });

    it("shows a rejected key under the API key field", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      const message = "The provider rejected this key. Check that you copied all of it.";
      mockCreateLLMKey.mockRejectedValue(checkError("invalid_key", message));

      await user.click(screen.getByText("Add key"));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByLabelText(/^API key/)).toHaveAttribute("aria-invalid", "true");
    });

    it("clears the refusal when the field changes", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      const message = "The provider rejected this key. Check that you copied all of it.";
      mockCreateLLMKey.mockRejectedValue(checkError("invalid_key", message));
      await user.click(screen.getByText("Add key"));
      await screen.findByText(message);

      await user.type(screen.getByLabelText(/^API key/), "d");
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it("offers Save anyway when the provider could not be reached, and resends with skip_verification", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      mockCreateLLMKey.mockRejectedValueOnce(
        checkError("unreachable", "Could not reach Anthropic to check this key."),
      );

      await user.click(screen.getByText("Add key"));
      expect(
        await screen.findByText("Could not reach Anthropic to check this key."),
      ).toBeInTheDocument();

      mockCreateLLMKey.mockResolvedValueOnce({ data: { data: {} } });
      await user.click(screen.getByText("Save anyway"));

      await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalledTimes(2));
      expect(mockCreateLLMKey.mock.calls[1][0].body.skip_verification).toBe(true);
      await waitFor(() =>
        expect(screen.queryByRole("heading", { name: "Add API key" })).not.toBeInTheDocument(),
      );
    });

    it("says it is checking the key while saving", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      mockCreateLLMKey.mockReturnValue(new Promise(() => undefined));

      await user.click(screen.getByText("Add key"));
      expect(await screen.findByText("Checking key…")).toBeInTheDocument();
    });

    it("reads the workspace ID back when editing an Anthropic key", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: {
          data: [
            buildKey({
              custom_headers: { "anthropic-workspace-id": "wrkspc_saved", "x-other": "kept" },
            }),
          ],
        },
      });
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("Anthropic")).toBeInTheDocument());
      const editIcon = screen
        .getAllByRole("button")
        .find((btn) => btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"));
      await user.click(editIcon!);

      expect(screen.getByLabelText(/^Workspace ID/)).toHaveValue("wrkspc_saved");

      await user.type(screen.getByLabelText(/^API key/), "sk-ant-new");
      mockEditLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Save changes"));

      await waitFor(() => expect(mockEditLLMKey).toHaveBeenCalled());
      expect(mockEditLLMKey.mock.calls[0][0].body.custom_headers).toEqual({
        "x-other": "kept",
        "anthropic-workspace-id": "wrkspc_saved",
      });
    });

    it("has no workspace field for other providers", async () => {
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
      await user.click(screen.getByText("OpenAI"));
      expect(screen.queryByLabelText(/^Workspace ID/)).not.toBeInTheDocument();
    });

    it("shows a soft warning in the server's words and still offers Save anyway", async () => {
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
      await user.click(screen.getByText("Custom"));
      // An endpoint that lists no chat models: the model is typed in.
      mockListModels.mockResolvedValue(modelList([]));
      await user.type(screen.getByLabelText(/Endpoint URL/), "https://proxy.example.com/v1");
      await user.type(screen.getByLabelText(/^API key/), "sk-custom");
      expect(
        await screen.findByText(
          "No chat models found for this key. Enter the model name.",
          {},
          LIST_TIMEOUT,
        ),
      ).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^Model name/), "llama-3");
      mockCreateLLMKey.mockRejectedValueOnce(
        checkError("unreachable", "llama-3 is not in this endpoint's model list."),
      );

      await user.click(screen.getByText("Add key"));

      expect(
        await screen.findByText("llama-3 is not in this endpoint's model list."),
      ).toBeInTheDocument();
      expect(screen.getByText("Save anyway")).toBeInTheDocument();
    });

    it("keeps the form open and shows the server's message for another refusal", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      mockCreateLLMKey.mockRejectedValue(
        Object.assign(new Error("Endpoint URL is required for Custom provider"), {
          status: 400,
          response: {
            message: "Bad Request",
            data: "Endpoint URL is required for Custom provider",
          },
        }),
      );
      await user.click(screen.getByText("Add key"));

      expect(
        await screen.findByText("Endpoint URL is required for Custom provider"),
      ).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Add API key" })).toBeInTheDocument();
    });

    it("shows a generic message for a server or network failure", async () => {
      const user = userEvent.setup();
      await openAnthropicForm(user);
      mockCreateLLMKey.mockRejectedValue(
        Object.assign(new Error("Network Error"), { status: undefined, response: undefined }),
      );
      await user.click(screen.getByText("Add key"));
      expect(await screen.findByText("Failed to add API key")).toBeInTheDocument();
    });

    it("sends no custom headers for a new OpenAI key", async () => {
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
      await user.click(screen.getByText("OpenAI"));
      await user.type(screen.getByLabelText(/^API key/), "sk-proj-1");
      await waitForModels();
      mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Add key"));
      await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalled());
      expect(mockCreateLLMKey.mock.calls[0][0].body.custom_headers).toBeNull();
    });

    const editFirstKey = async (user: ReturnType<typeof userEvent.setup>) => {
      const editIcon = screen
        .getAllByRole("button")
        .find((btn) => btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"));
      await user.click(editIcon!);
    };

    it("drops a Custom key's headers when it is switched to OpenAI, and asks for the key again", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: {
          data: [
            buildKey({
              name: "Custom",
              url: "https://proxy.example.com/v1",
              model: "llama-3",
              custom_headers: { Authorization: "Bearer old-secret" },
            }),
          ],
        },
      });
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("Custom endpoint")).toBeInTheDocument());
      await editFirstKey(user);
      expect(
        screen.queryByText("You changed the provider or endpoint, so enter the API key again."),
      ).not.toBeInTheDocument();

      await user.click(screen.getByText("OpenAI"));
      expect(
        screen.getByText("You changed the provider or endpoint, so enter the API key again."),
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/^API key/), "sk-proj-new");
      await waitForModels();
      mockEditLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Save changes"));
      await waitFor(() => expect(mockEditLLMKey).toHaveBeenCalled());
      expect(mockEditLLMKey.mock.calls[0][0].body.custom_headers).toBeNull();
    });

    it("keeps an OpenAI key's own headers on edit", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: {
          data: [
            buildKey({
              name: "OpenAI",
              model: "gpt-4o",
              custom_headers: { "OpenAI-Organization": "org-1" },
            }),
          ],
        },
      });
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("OpenAI")).toBeInTheDocument());
      await editFirstKey(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-proj-new");
      mockEditLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Save changes"));
      await waitFor(() => expect(mockEditLLMKey).toHaveBeenCalled());
      expect(mockEditLLMKey.mock.calls[0][0].body.custom_headers).toEqual({
        "OpenAI-Organization": "org-1",
      });
    });

    it("asks for the key again when a Custom endpoint URL changes", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: {
          data: [buildKey({ name: "Custom", url: "https://proxy.example.com/v1", model: "m" })],
        },
      });
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("Custom endpoint")).toBeInTheDocument());
      await editFirstKey(user);
      await user.type(screen.getByLabelText(/Endpoint URL/), "/x");
      expect(
        screen.getByText("You changed the provider or endpoint, so enter the API key again."),
      ).toBeInTheDocument();
    });
  });

  describe("providers", () => {
    const openAddForm = async (user: ReturnType<typeof userEvent.setup>) => {
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
    };

    it("offers twelve providers as a radio group labelled Provider", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      const group = screen.getByRole("radiogroup", { name: "Provider" });
      const tiles = within(group).getAllByRole("radio");
      expect(tiles.map((tile) => tile.textContent)).toEqual([
        "Anthropic",
        "OpenAI",
        "Gemini",
        "Mistral",
        "xAI",
        "Cohere",
        "Groq",
        "DeepSeek",
        "Together",
        "Fireworks",
        "OpenRouter",
        "Custom",
      ]);
      expect(within(group).getByRole("radio", { name: "Anthropic" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      expect(within(group).getByRole("radio", { name: "Gemini" })).toHaveAttribute(
        "aria-checked",
        "false",
      );
    });

    it("lists the Gemini key's models with Other, hides the URL field and saves without a URL", async () => {
      mockListModels.mockResolvedValue(
        modelList(
          [
            ["gemini-3.8-flash", "Gemini 3.8 Flash"],
            ["gemini-2.5-pro", "Gemini 2.5 Pro"],
          ],
          "gemini-3.8-flash",
        ),
      );
      const user = userEvent.setup();
      await openAddForm(user);
      await user.click(screen.getByRole("radio", { name: "Gemini" }));
      expect(screen.getByRole("radio", { name: "Gemini" })).toHaveAttribute("aria-checked", "true");
      expect(screen.queryByLabelText(/Endpoint URL/)).not.toBeInTheDocument();

      await user.type(screen.getByLabelText(/^API key/), "gemini-key-1");
      await waitForModels("Gemini 3.8 Flash");
      expect(mockListModels.mock.calls[0][0].body).toEqual({
        name: "Gemini",
        key: "gemini-key-1",
        custom_headers: null,
      });

      await user.click(screen.getByRole("combobox"));
      const listbox = await screen.findByRole("listbox");
      expect(within(listbox).getByText("Gemini 2.5 Pro")).toBeInTheDocument();
      expect(within(listbox).getByText("Other (enter manually)")).toBeInTheDocument();
      await user.click(within(listbox).getByText("Gemini 2.5 Pro"));

      mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Add key"));
      await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalled());
      const { body } = mockCreateLLMKey.mock.calls[0][0];
      expect(body).toMatchObject({
        name: "Gemini",
        key: "gemini-key-1",
        model: "gemini-2.5-pro",
      });
      expect(body.url).toBeUndefined();
    });

    it("reaches each provider by Tab and selects it with Enter or Space", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      const anthropic = screen.getByRole("radio", { name: "Anthropic" });
      anthropic.focus();
      await user.tab();
      expect(screen.getByRole("radio", { name: "OpenAI" })).toHaveFocus();
      await user.tab();
      const gemini = screen.getByRole("radio", { name: "Gemini" });
      expect(gemini).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(gemini).toHaveAttribute("aria-checked", "true");
      expect(anthropic).toHaveAttribute("aria-checked", "false");
      await user.tab();
      const mistral = screen.getByRole("radio", { name: "Mistral" });
      expect(mistral).toHaveFocus();
      await user.keyboard(" ");
      expect(mistral).toHaveAttribute("aria-checked", "true");
      expect(gemini).toHaveAttribute("aria-checked", "false");
    });

    const openEditForm = async (user: ReturnType<typeof userEvent.setup>, model: string) => {
      mockGetLLMKeys.mockResolvedValue({
        data: { data: [buildKey({ name: "Gemini", key: "", model })] },
      });
      mockListStoredModels.mockResolvedValue(
        modelList(
          [
            ["gemini-3.8-flash", "Gemini 3.8 Flash"],
            ["gemini-2.5-pro", "Gemini 2.5 Pro"],
          ],
          "gemini-3.8-flash",
        ),
      );
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("Gemini")).toBeInTheDocument());
      const editIcon = screen
        .getAllByRole("button")
        .find((btn) => btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"));
      await user.click(editIcon!);
      expect(screen.getByText("Edit API key")).toBeInTheDocument();
    };

    it("keeps a saved Gemini model that is in the list selected when editing", async () => {
      const user = userEvent.setup();
      await openEditForm(user, "gemini-2.5-pro");
      await waitForModels("Gemini 2.5 Pro");
      expect(screen.queryByLabelText(/^Model name/)).not.toBeInTheDocument();
    });

    it("shows a saved Gemini model that is not in the list as Other when editing", async () => {
      const user = userEvent.setup();
      await openEditForm(user, "gemini-1.0-ultra");
      await waitForModels("Other (enter manually)");
      expect(screen.getByLabelText(/^Model name/)).toHaveValue("gemini-1.0-ultra");
    });

    it("shows the Groq logo on a saved Groq key", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: { data: [buildKey({ name: "Groq", model: "openai/gpt-oss-120b" })] },
      });
      renderWithProviders(<LLMKeys />);
      const logo = await screen.findByAltText("Groq");
      expect(logo).toHaveAttribute("src", groqLogo);
    });
  });

  describe("model list", () => {
    const openAddForm = async (user: ReturnType<typeof userEvent.setup>, provider = "OpenAI") => {
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("No LLM keys yet")).toBeInTheDocument());
      await user.click(screen.getByText("Add API key"));
      await user.click(screen.getByRole("radio", { name: provider }));
    };

    it("loads the key's models after typing stops and preselects the default model", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      expect(
        screen.getByText("Enter the API key to load the models it can use."),
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/^API key/), "sk-proj-1");
      // Debounced: nothing is asked while the key is still being typed.
      expect(mockListModels).not.toHaveBeenCalled();
      expect(screen.getByRole("combobox")).toHaveTextContent("Loading models…");
      expect(screen.getByRole("combobox")).toHaveAttribute("aria-disabled", "true");

      // The default is the second model, so this is not just the first one.
      await waitForModels("Model B");
      expect(mockListModels).toHaveBeenCalledTimes(1);
      expect(mockListModels.mock.calls[0][0].body).toEqual({
        name: "OpenAI",
        key: "sk-proj-1",
        custom_headers: null,
      });
      expect(mockListStoredModels).not.toHaveBeenCalled();

      await user.click(screen.getByRole("combobox"));
      const listbox = await screen.findByRole("listbox");
      expect(
        within(listbox)
          .getAllByRole("option")
          .map((o) => o.textContent?.trim()),
      ).toEqual(["Model A", "Model B", "Other (enter manually)"]);
    });

    it("preselects the first model when the list has no default", async () => {
      mockListModels.mockResolvedValue(
        modelList(
          [
            ["model-x", "Model X"],
            ["model-y", "Model Y"],
          ],
          null,
        ),
      );
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-proj-1");
      await waitForModels("Model X");
    });

    it("falls back to a text field when the provider cannot be reached, and still saves", async () => {
      mockListModels.mockRejectedValue(
        listError("unreachable", "Could not get the model list from OpenAI."),
      );
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-proj-1");

      expect(
        await screen.findByText(
          "Couldn't load models. Enter the model name instead.",
          {},
          LIST_TIMEOUT,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

      await user.type(screen.getByLabelText(/^Model name/), "gpt-custom");
      mockCreateLLMKey.mockResolvedValue({ data: { data: {} } });
      await user.click(screen.getByText("Add key"));
      await waitFor(() => expect(mockCreateLLMKey).toHaveBeenCalled());
      expect(mockCreateLLMKey.mock.calls[0][0].body).toMatchObject({
        name: "OpenAI",
        model: "gpt-custom",
      });
    });

    it("shows the same fallback for a network failure", async () => {
      mockListModels.mockRejectedValue(
        Object.assign(new Error("Network Error"), { status: undefined, response: undefined }),
      );
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-proj-1");
      expect(
        await screen.findByText(
          "Couldn't load models. Enter the model name instead.",
          {},
          LIST_TIMEOUT,
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/^Model name/)).toBeInTheDocument();
    });

    it("shows a refused key under the API key field", async () => {
      const message = "The provider rejected this key. Check that you copied all of it.";
      mockListModels.mockRejectedValue(listError("invalid_key", message));
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-wrong");

      expect(await screen.findByText(message, {}, LIST_TIMEOUT)).toBeInTheDocument();
      expect(screen.getByLabelText(/^API key/)).toHaveAttribute("aria-invalid", "true");
      expect(
        screen.queryByText("Couldn't load models. Enter the model name instead."),
      ).not.toBeInTheDocument();
    });

    it("lists a saved key's models with the stored key when the key field is left empty", async () => {
      mockGetLLMKeys.mockResolvedValue({
        data: { data: [buildKey({ name: "OpenAI", key: "", model: "model-a" })] },
      });
      const user = userEvent.setup();
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText("OpenAI")).toBeInTheDocument());
      const editIcon = screen
        .getAllByRole("button")
        .find((btn) => btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"));
      await user.click(editIcon!);

      // The saved model stays selected rather than the default.
      await waitForModels("Model A");
      expect(mockListStoredModels).toHaveBeenCalledTimes(1);
      expect(mockListStoredModels.mock.calls[0][0].id).toBe("1");
      expect(mockListModels).not.toHaveBeenCalled();
    });

    it("clears the key, the list and the model when the provider changes", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels("Model B");

      const gemini = deferred<ReturnType<typeof modelList>>();
      mockListModels.mockReturnValue(gemini.promise);
      await user.click(screen.getByRole("radio", { name: "Gemini" }));
      expect(screen.getByLabelText(/^API key/)).toHaveValue("");
      expect(screen.queryByRole("combobox")).not.toHaveTextContent("Model B");
      expect(screen.getByRole("button", { name: "Add key" })).toBeDisabled();

      await user.type(screen.getByLabelText(/^API key/), "gm-key");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(2), LIST_TIMEOUT);
      expect(mockListModels.mock.calls[1][0].body).toMatchObject({ name: "Gemini", key: "gm-key" });
      gemini.resolve(modelList([["gemini-flash", "Gemini Flash"]]));
      await waitForModels("Gemini Flash");
    });

    it("never sends the previous provider's key to the new provider's list", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-openai-secret");
      await waitForModels("Model B");
      expect(mockListModels).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole("radio", { name: "Mistral" }));
      // Longer than the list's debounce: a request would have gone out by now.
      await new Promise((r) => setTimeout(r, 800));
      expect(mockListModels).toHaveBeenCalledTimes(1);
      for (const [input] of mockListModels.mock.calls.slice(1)) {
        expect(input.body.key).not.toBe("sk-openai-secret");
      }
    });

    const editSavedKey = async (
      user: ReturnType<typeof userEvent.setup>,
      saved: Partial<LLMKeysModel>,
    ) => {
      mockGetLLMKeys.mockResolvedValue({ data: { data: [buildKey({ key: "", ...saved })] } });
      renderWithProviders(<LLMKeys />);
      await waitFor(() => expect(screen.getByText(saved.name!)).toBeInTheDocument());
      const editIcon = screen
        .getAllByRole("button")
        .find((btn) => btn.querySelector("svg.lucide-edit, svg.lucide-square-pen"));
      await user.click(editIcon!);
    };

    /** Waits until a list has loaded and the model select can be used. */
    const waitForListReady = () =>
      waitFor(
        () => expect(screen.getByRole("combobox")).not.toHaveAttribute("aria-disabled", "true"),
        LIST_TIMEOUT,
      );

    it("never sends a key typed while editing to the next provider's list", async () => {
      const user = userEvent.setup();
      await editSavedKey(user, { name: "OpenAI", model: "model-a" });
      await user.type(screen.getByLabelText(/^API key/), "sk-edit-secret");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(1), LIST_TIMEOUT);
      const before = mockListModels.mock.calls.length;

      await user.click(screen.getByRole("radio", { name: "Mistral" }));
      expect(screen.getByLabelText(/^API key/)).toHaveValue("");
      // Longer than the list's debounce: a request would have gone out by now.
      await new Promise((r) => setTimeout(r, 800));
      for (const [input] of mockListModels.mock.calls.slice(before)) {
        expect(input.body.key).not.toBe("sk-edit-secret");
      }
    });

    it("leaves the model empty for a saved key without one until the user picks", async () => {
      const user = userEvent.setup();
      await editSavedKey(user, { name: "OpenAI", model: null as unknown as string });
      await waitFor(() => expect(mockListStoredModels).toHaveBeenCalledTimes(1), LIST_TIMEOUT);
      await waitForListReady();
      expect(screen.getByRole("combobox")).not.toHaveTextContent("Model B");
      expect(screen.getByRole("combobox")).toHaveTextContent("Select a model");
      expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

      await user.click(screen.getByRole("combobox"));
      await user.click(within(await screen.findByRole("listbox")).getByText("Model A"));
      expect(screen.getByRole("combobox")).toHaveTextContent("Model A");
    });

    it("does not pick the list's default after switching away from the saved provider and back", async () => {
      const user = userEvent.setup();
      await editSavedKey(user, { name: "OpenAI", model: "model-a" });
      await waitForModels("Model A");

      await user.click(screen.getByRole("radio", { name: "Mistral" }));
      await user.click(screen.getByRole("radio", { name: "OpenAI" }));
      await waitFor(() => expect(mockListStoredModels).toHaveBeenCalledTimes(2), LIST_TIMEOUT);
      await waitForListReady();
      expect(screen.getByRole("combobox")).not.toHaveTextContent("Model B");
      expect(screen.getByRole("combobox")).toHaveTextContent("Select a model");
    });

    it("keeps the typed key and model when the selected provider is clicked again", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels("Model B");

      await user.click(screen.getByRole("radio", { name: "OpenAI" }));
      expect(screen.getByLabelText(/^API key/)).toHaveValue("sk-1");
      expect(screen.getByRole("combobox")).toHaveTextContent("Model B");
    });

    it("preselects the list's default once an edit moves the key to another provider", async () => {
      const user = userEvent.setup();
      await editSavedKey(user, { name: "OpenAI", model: "model-a" });
      await waitForModels("Model A");

      await user.click(screen.getByRole("radio", { name: "Mistral" }));
      await user.type(screen.getByLabelText(/^API key/), "ms-key");
      await waitForModels("Model B");
    });

    it("waits for the endpoint URL before listing a Custom key's models", async () => {
      const user = userEvent.setup();
      await openAddForm(user, "Custom");
      await user.type(screen.getByLabelText(/^API key/), "sk-custom");
      await new Promise((r) => setTimeout(r, 800));
      expect(mockListModels).not.toHaveBeenCalled();

      await user.type(screen.getByLabelText(/Endpoint URL/), "https://proxy.example.com/v1");
      await waitForModels();
      expect(mockListModels).toHaveBeenCalledTimes(1);
      expect(mockListModels.mock.calls[0][0].body).toEqual({
        name: "Custom",
        key: "sk-custom",
        url: "https://proxy.example.com/v1",
        custom_headers: null,
      });
    });

    it("says when the list was cut short", async () => {
      mockListModels.mockResolvedValue(modelList([["model-a", "Model A"]], "model-a", false));
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels("Model A");
      expect(
        screen.getByText("Showing the first models only. Use Other to enter a different one."),
      ).toBeInTheDocument();
    });

    it("does not show the complete list hint for a complete list", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels();
      expect(
        screen.queryByText("Showing the first models only. Use Other to enter a different one."),
      ).not.toBeInTheDocument();
    });

    it("ignores a late answer for an earlier key", async () => {
      const first = deferred<ReturnType<typeof modelList>>();
      const second = deferred<ReturnType<typeof modelList>>();
      mockListModels.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const user = userEvent.setup();
      await openAddForm(user);

      await user.type(screen.getByLabelText(/^API key/), "sk-old");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(1), LIST_TIMEOUT);
      await user.type(screen.getByLabelText(/^API key/), "-new");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(2), LIST_TIMEOUT);
      expect(mockListModels.mock.calls[1][0].body.key).toBe("sk-old-new");

      // The old key's list arrives after the new key was asked for: not shown.
      first.resolve(modelList([["old-model", "Old model"]]));
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getByRole("combobox")).toHaveTextContent("Loading models…");
      expect(screen.queryByText("Old model")).not.toBeInTheDocument();

      second.resolve(modelList([["new-model", "New model"]]));
      await waitForModels("New model");
    });

    it("keeps a model typed under Other when the list reloads", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels();

      await user.click(screen.getByRole("combobox"));
      await user.click(
        within(await screen.findByRole("listbox")).getByText("Other (enter manually)"),
      );
      await user.type(screen.getByLabelText(/^Model name/), "my-own-model");

      await user.type(screen.getByLabelText(/^API key/), "2");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(2), LIST_TIMEOUT);
      await waitForModels("Other (enter manually)");
      expect(screen.getByLabelText(/^Model name/)).toHaveValue("my-own-model");
    });

    it("keeps a picked model selected when the reloaded list has it", async () => {
      const user = userEvent.setup();
      await openAddForm(user);
      await user.type(screen.getByLabelText(/^API key/), "sk-1");
      await waitForModels("Model B");

      await user.click(screen.getByRole("combobox"));
      await user.click(within(await screen.findByRole("listbox")).getByText("Model A"));
      await user.type(screen.getByLabelText(/^API key/), "2");
      await waitFor(() => expect(mockListModels).toHaveBeenCalledTimes(2), LIST_TIMEOUT);
      await waitForModels("Model A");
    });
  });
});
