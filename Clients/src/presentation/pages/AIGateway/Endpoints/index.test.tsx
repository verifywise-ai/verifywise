import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import CustomException from "../../../../infrastructure/exceptions/customException";

// ─── Mocks ──────────────────────────────────────────────────────────────────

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
      <div data-testid="action-button">{actionButton}</div>
      {children}
    </div>
  ),
}));

vi.mock("../../../components/EmptyState", () => ({
  EmptyState: ({ message, children }: any) => (
    <div data-testid="empty-state">
      <p>{message}</p>
      {children}
    </div>
  ),
}));

vi.mock("../../../components/EmptyState/EmptyStateTip", () => ({
  default: ({ title }: any) => <div data-testid="empty-state-tip">{title}</div>,
}));

vi.mock("../../../components/Skeletons", () => ({
  default: () => <div data-testid="skeleton" />,
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import EndpointsPage from "./index";

// ─── Fixtures ───────────────────────────────────────────────────────────────

const mockApiKeys = [
  { id: 1, key_name: "OpenAI Key", provider: "openai", is_active: true },
  { id: 2, key_name: "Old Key", provider: "openai", is_active: false },
];

const mockEndpoints = [
  {
    id: 1,
    display_name: "Production GPT-4o",
    slug: "production-gpt-4o",
    provider: "openai",
    model: "openai/gpt-4o",
    api_key_id: 1,
    key_name: "OpenAI Key",
    max_tokens: 4096,
    temperature: 0.7,
    system_prompt: "",
    rate_limit_rpm: 60,
    fallback_endpoint_id: null,
    prompt_id: null,
    prompt_label: "production",
    cache_enabled: true,
    cache_ttl_seconds: 7200,
    is_active: true,
    created_by_name: "Jane Doe",
    created_at: "2025-01-01T00:00:00Z",
  },
  {
    id: 2,
    display_name: "Fallback Claude",
    slug: "fallback-claude",
    provider: "anthropic",
    model: "anthropic/claude-3",
    api_key_id: 1,
    key_name: "OpenAI Key",
    max_tokens: null,
    temperature: null,
    system_prompt: "",
    rate_limit_rpm: 0,
    fallback_endpoint_id: 1,
    prompt_id: null,
    prompt_label: "production",
    cache_enabled: false,
    cache_ttl_seconds: 14400,
    is_active: false,
    created_by_name: null,
    created_at: "2025-02-01T00:00:00Z",
  },
];

const mockGuardrailRules = [
  { id: 1, is_active: true },
  { id: 2, is_active: false },
];

const mockProvidersData = {
  providers: ["openai", "anthropic"],
  models: {
    openai: [{ id: "gpt-4o", provider: "openai", mode: "chat" }],
    anthropic: [{ id: "claude-3", provider: "anthropic", mode: "chat" }],
  },
};

/** Route apiServices.get calls to the right fixture based on URL. */
function mockGetImplementation(
  overrides: {
    endpoints?: any[];
    apiKeys?: any[];
    guardrails?: any[];
  } = {},
) {
  return (url: string) => {
    if (url.includes("/ai-gateway/endpoints")) {
      return Promise.resolve({ data: { endpoints: overrides.endpoints ?? mockEndpoints } });
    }
    if (url.includes("/ai-gateway/keys")) {
      return Promise.resolve({ data: { data: overrides.apiKeys ?? mockApiKeys } });
    }
    if (url.includes("/ai-gateway/guardrails")) {
      return Promise.resolve({ data: { rules: overrides.guardrails ?? mockGuardrailRules } });
    }
    if (url.includes("/ai-gateway/providers")) {
      return Promise.resolve({ data: { data: mockProvidersData } });
    }
    return Promise.resolve({ data: {} });
  };
}

/**
 * The house `Select` component's visible combobox `div[role="combobox"]`
 * isn't associated with its label (the label targets a hidden native input
 * used only for form semantics), so it has no accessible name. Select by
 * DOM order instead — modal fields render Provider, Model, API key (in that
 * order) — then click the option by its visible text.
 */
function selectComboboxOption(index: number, optionName: string) {
  const combos = screen.getAllByRole("combobox");
  fireEvent.mouseDown(combos[index]);
  fireEvent.click(screen.getByRole("option", { name: optionName }));
}

describe("AIGateway - Endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (apiServices.get as any).mockImplementation(mockGetImplementation());
    (apiServices.post as any).mockResolvedValue({ data: {} });
    (apiServices.patch as any).mockResolvedValue({ data: {} });
    (apiServices.delete as any).mockResolvedValue({ data: {} });
  });

  it("shows a loading skeleton while fetching data", () => {
    (apiServices.get as any).mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<EndpointsPage />);
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
  });

  it("shows an error state and retries on button click", async () => {
    (apiServices.get as any).mockRejectedValue(new Error("network down"));
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText(/Failed to load endpoints/)).toBeInTheDocument();
    });

    (apiServices.get as any).mockImplementation(mockGetImplementation());
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });
  });

  it("shows empty state with API-key warning and disables Add endpoint when there are no endpoints or keys", async () => {
    (apiServices.get as any).mockImplementation(
      mockGetImplementation({ endpoints: [], apiKeys: [] }),
    );
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No endpoints configured yet/)).toBeInTheDocument();
    });

    expect(screen.getByText("No API keys configured")).toBeInTheDocument();
    expect(screen.getByText("Step 1: Add an API key in Settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add endpoint" })).toBeDisabled();
  });

  it("shows empty state without the API-key warning when keys already exist", async () => {
    (apiServices.get as any).mockImplementation(mockGetImplementation({ endpoints: [] }));
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No endpoints configured yet/)).toBeInTheDocument();
    });

    expect(screen.queryByText("No API keys configured")).not.toBeInTheDocument();
    expect(screen.getByText("Route requests through a unified gateway")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
  });

  it("renders endpoint rows with provider, model, RPM, fallback, guardrail count, and cache info", async () => {
    const { container } = renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    expect(container.textContent).toContain("openai / openai/gpt-4o");
    expect(container.textContent).toContain("OpenAI Key");
    expect(container.textContent).toContain("60 RPM");
    expect(container.textContent).toContain("1 guardrail");
    expect(container.textContent).toContain("cached 2h");
    expect(container.textContent).toContain("Added by Jane Doe");

    // Second row: inactive, no created_by_name, has a fallback endpoint
    expect(screen.getByText("Fallback Claude")).toBeInTheDocument();
    expect(container.textContent).toContain("has fallback");
    expect(container.textContent).toContain("Added ");

    const toggles = screen.getAllByRole("switch");
    expect(toggles[0]).toBeChecked();
    expect(toggles[1]).not.toBeChecked();
  });

  describe("opened from Add on the Models page", () => {
    it("opens the create form with the provider, model and the provider's only key", async () => {
      renderWithProviders(<EndpointsPage />, {
        route: "/ai-gateway/endpoints?add=gpt-4o&provider=openai",
      });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Create endpoint" })).toBeInTheDocument();
      });
      const combos = screen.getAllByRole("combobox");
      expect(combos[0]).toHaveTextContent("openai");
      expect(combos[1]).toHaveTextContent("gpt-4o");
      expect(combos[2]).toHaveTextContent("OpenAI Key (openai)");
    });

    it("accepts a catalog id that already carries the provider prefix", async () => {
      renderWithProviders(<EndpointsPage />, {
        route: "/ai-gateway/endpoints?add=openai%2Fgpt-4o&provider=openai",
      });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Create endpoint" })).toBeInTheDocument();
      });
      expect(screen.getAllByRole("combobox")[1]).toHaveTextContent("gpt-4o");
    });

    it("leaves the key empty when the provider has more than one", async () => {
      (apiServices.get as any).mockImplementation(
        mockGetImplementation({
          apiKeys: [
            ...mockApiKeys,
            { id: 3, key_name: "Team key", provider: "openai", is_active: true },
          ],
        }),
      );
      renderWithProviders(<EndpointsPage />, {
        route: "/ai-gateway/endpoints?add=gpt-4o&provider=openai",
      });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Create endpoint" })).toBeInTheDocument();
      });
      const combos = screen.getAllByRole("combobox");
      expect(combos[1]).toHaveTextContent("gpt-4o");
      expect(combos[2]).toHaveTextContent("Select an API key");
    });

    it("opens the form without calling the model unusable when the catalog came back empty", async () => {
      const base = mockGetImplementation();
      (apiServices.get as any).mockImplementation((url: string) =>
        url.includes("/ai-gateway/providers")
          ? Promise.resolve({ data: { data: { providers: [], models: {} } } })
          : base(url),
      );
      renderWithProviders(<EndpointsPage />, {
        route: "/ai-gateway/endpoints?add=gpt-4o&provider=openai",
      });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Create endpoint" })).toBeInTheDocument();
      });
      expect(screen.queryByText(/can't be used for an endpoint/)).not.toBeInTheDocument();
    });

    describe("for a Vertex AI model", () => {
      beforeEach(() => {
        const base = mockGetImplementation({
          apiKeys: [
            ...mockApiKeys,
            { id: 9, key_name: "Google Cloud", provider: "vertex_ai", is_active: true },
          ],
        });
        (apiServices.get as any).mockImplementation((url: string) =>
          url.includes("/ai-gateway/providers")
            ? Promise.resolve({
                data: {
                  data: {
                    providers: ["vertex_ai-embedding-models", "vertex_ai-language-models"],
                    models: {
                      "vertex_ai-embedding-models": [
                        { id: "text-embedding-005", mode: "embedding" },
                      ],
                      "vertex_ai-language-models": [{ id: "gemini-2.5-pro", mode: "chat" }],
                    },
                  },
                },
              })
            : base(url),
        );
      });

      it.each([
        ["gemini-2.5-pro", "vertex_ai-language-models"],
        ["text-embedding-005", "vertex_ai-embedding-models"],
      ])("saves %s from %s as a vertex_ai model", async (model, group) => {
        renderWithProviders(<EndpointsPage />, {
          route: `/ai-gateway/endpoints?add=${model}&provider=${group}`,
        });

        const create = await screen.findByRole("button", { name: "Create endpoint" });
        const combos = screen.getAllByRole("combobox");
        expect(combos[0]).toHaveTextContent("Google Vertex AI");
        expect(combos[1]).toHaveTextContent(model);
        expect(combos[2]).toHaveTextContent("Google Cloud (vertex_ai)");

        fireEvent.change(screen.getByLabelText(/^Endpoint name/), { target: { value: "Vertex" } });
        fireEvent.click(create);
        await waitFor(() => {
          expect(apiServices.post).toHaveBeenCalledWith(
            "/ai-gateway/endpoints",
            expect.objectContaining({
              provider: "vertex_ai",
              model: `vertex_ai/${model}`,
              api_key_id: 9,
            }),
            expect.anything(),
          );
        });
      });

      it("says which Vertex AI models an endpoint can use", async () => {
        const model = "vertex_ai/meta/llama-3.3-70b-instruct-maas";
        renderWithProviders(<EndpointsPage />, {
          route: `/ai-gateway/endpoints?add=${encodeURIComponent(model)}&provider=vertex_ai-llama_models`,
        });
        expect(
          await screen.findByText(
            `${model} can't be used for an endpoint. Google Vertex AI endpoints use Gemini and Claude chat models and Google text embedding models.`,
          ),
        ).toBeInTheDocument();
      });
    });

    it("explains when the model cannot be used for an endpoint", async () => {
      renderWithProviders(<EndpointsPage />, {
        route: "/ai-gateway/endpoints?add=text-embedding-3-small&provider=openai",
      });

      await waitFor(() => {
        expect(
          screen.getByText(
            "text-embedding-3-small can't be used for an endpoint. From the model catalog, endpoints use chat and completion models of the providers listed here, and Google text embedding models on Vertex AI.",
          ),
        ).toBeInTheDocument();
      });
      expect(screen.getAllByRole("combobox")[0]).not.toHaveTextContent("openai");
    });
  });

  it("opens the edit modal pre-filled when a row is clicked", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Production GPT-4o"));

    await waitFor(() => {
      expect(screen.getByText("Edit endpoint")).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/^Endpoint name/)).toHaveValue("Production GPT-4o");
    expect(screen.getByText("production-gpt-4o")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("auto-generates a slug from the display name when creating an endpoint", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Endpoint name/), {
      target: { value: "My New Endpoint!" },
    });

    expect(screen.getByText("my-new-endpoint")).toBeInTheDocument();
  });

  it("shows a validation error when required fields are missing on submit", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Create endpoint" }));

    await waitFor(() => {
      expect(
        screen.getByText("Name, provider, model, and API key are required"),
      ).toBeInTheDocument();
    });
    expect(apiServices.post).not.toHaveBeenCalled();
  });

  it("creates an endpoint successfully and reloads the list", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText(/^Endpoint name/), {
      target: { value: "New Endpoint" },
    });

    // Provider, Model, API key selects (in DOM order)
    selectComboboxOption(0, "openai");
    selectComboboxOption(1, "gpt-4o");
    selectComboboxOption(2, "OpenAI Key (openai)");

    fireEvent.click(screen.getByRole("button", { name: "Create endpoint" }));

    await waitFor(() => {
      expect(apiServices.post).toHaveBeenCalledWith(
        "/ai-gateway/endpoints",
        expect.objectContaining({
          display_name: "New Endpoint",
          provider: "openai",
          model: "openai/gpt-4o",
          api_key_id: 1,
          slug: "new-endpoint",
        }),
        { suppressGlobalErrorToast: true },
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Add endpoint" })).not.toBeInTheDocument();
    });
    // Initial load + reload after create
    expect(
      (apiServices.get as any).mock.calls.filter((c: any[]) =>
        c[0].includes("/ai-gateway/endpoints"),
      ),
    ).toHaveLength(2);
  });

  it("custom provider shows a typed model field", async () => {
    (apiServices.get as any).mockImplementation(
      mockGetImplementation({
        apiKeys: [
          ...mockApiKeys,
          { id: 3, key_name: "Lab vLLM", provider: "custom_openai", is_active: true },
        ],
      }),
    );
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText(/^Endpoint name/), {
      target: { value: "Lab model" },
    });
    selectComboboxOption(0, "Custom (OpenAI-compatible)");

    const modelField = screen.getByLabelText(/^Model name/);
    expect(
      screen.getByText(
        "The model id your server expects, for example meta-llama/Llama-3.1-8B-Instruct",
      ),
    ).toBeInTheDocument();
    fireEvent.change(modelField, { target: { value: "openai/gpt-oss-20b" } });

    // Provider, then API key: the model is a text field, not a select.
    selectComboboxOption(1, "Lab vLLM (custom_openai)");
    fireEvent.click(screen.getByRole("button", { name: "Create endpoint" }));

    await waitFor(() => {
      expect(apiServices.post).toHaveBeenCalledWith(
        "/ai-gateway/endpoints",
        expect.objectContaining({
          provider: "custom_openai",
          model: "openai/gpt-oss-20b",
          api_key_id: 3,
        }),
        { suppressGlobalErrorToast: true },
      );
    });
  });

  it("updates an existing endpoint via patch", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Production GPT-4o"));
    await waitFor(() => expect(screen.getByText("Edit endpoint")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/^Endpoint name/), {
      target: { value: "Production GPT-4o (renamed)" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(apiServices.patch).toHaveBeenCalledWith(
        "/ai-gateway/endpoints/1",
        expect.objectContaining({ display_name: "Production GPT-4o (renamed)" }),
        { suppressGlobalErrorToast: true },
      );
    });
  });

  it("shows the API error message when create submission fails", async () => {
    // apiServices throws CustomException(message, status, body).
    (apiServices.post as any).mockRejectedValue(
      new CustomException("Request failed", 400, { detail: "Slug already exists" }),
    );
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText(/^Endpoint name/), { target: { value: "New One" } });
    selectComboboxOption(0, "openai");
    selectComboboxOption(1, "gpt-4o");
    selectComboboxOption(2, "OpenAI Key (openai)");

    fireEvent.click(screen.getByRole("button", { name: "Create endpoint" }));

    await waitFor(() => {
      expect(screen.getByText("Slug already exists")).toBeInTheDocument();
    });
  });

  it("toggles an endpoint's active state", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    const toggles = screen.getAllByRole("switch");
    fireEvent.click(toggles[0]);

    await waitFor(() => {
      expect(apiServices.patch).toHaveBeenCalledWith("/ai-gateway/endpoints/1", {
        is_active: false,
      });
    });
  });

  it("opens delete confirmation and deletes the endpoint on confirm", async () => {
    const { container } = renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    const trashIcon = container.querySelectorAll("svg.lucide-trash-2")[0];
    fireEvent.click(trashIcon.closest("button")!);

    await waitFor(() => {
      expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Are you sure you want to delete "Production GPT-4o"/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(apiServices.delete).toHaveBeenCalledWith("/ai-gateway/endpoints/1", {
        suppressGlobalErrorToast: true,
      });
    });
  });

  it("shows why a delete failed and keeps the dialog open", async () => {
    (apiServices.delete as any).mockRejectedValue(
      new CustomException("Request failed", 400, { detail: "Endpoint is busy" }),
    );
    const { container } = renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });

    fireEvent.click(container.querySelectorAll("svg.lucide-trash-2")[0].closest("button")!);
    await waitFor(() => {
      expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(screen.getByText("Endpoint is busy")).toBeInTheDocument();
    });
    expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
  });

  it("closes the dialog and reloads when the endpoint was already deleted", async () => {
    (apiServices.delete as any).mockRejectedValue(
      new CustomException("Request failed", 404, { detail: "Endpoint not found" }),
    );
    const { container } = renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });
    const loadsBefore = (apiServices.get as any).mock.calls.length;

    fireEvent.click(container.querySelectorAll("svg.lucide-trash-2")[0].closest("button")!);
    await waitFor(() => {
      expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(screen.queryByText("Delete endpoint")).not.toBeInTheDocument();
    });
    expect((apiServices.get as any).mock.calls.length).toBeGreaterThan(loadsBefore);
    expect(screen.queryByText("Endpoint not found")).not.toBeInTheDocument();
  });

  it("treats a generic 404 as a failure, not as already deleted", async () => {
    (apiServices.delete as any).mockRejectedValue(
      new CustomException("Request failed", 404, { detail: "Not Found" }),
    );
    const { container } = renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByText("Production GPT-4o")).toBeInTheDocument();
    });
    fireEvent.click(container.querySelectorAll("svg.lucide-trash-2")[0].closest("button")!);
    await waitFor(() => {
      expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(screen.getByText("Not Found")).toBeInTheDocument();
    });
    expect(screen.getByText("Delete endpoint")).toBeInTheDocument();
  });

  it("reveals the cache TTL field when response caching is enabled", async () => {
    renderWithProviders(<EndpointsPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add endpoint" })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add endpoint" })).toBeInTheDocument(),
    );

    expect(screen.queryByLabelText(/^Cache TTL \(seconds\)/)).not.toBeInTheDocument();

    const cacheToggle = screen.getByRole("switch");
    fireEvent.click(cacheToggle);

    expect(screen.getByLabelText(/^Cache TTL \(seconds\)/)).toBeInTheDocument();
  });
});
