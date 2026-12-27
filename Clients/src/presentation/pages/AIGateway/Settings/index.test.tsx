import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const mockNavigate = vi.fn();
let mockParams: { tab?: string } = {};

vi.mock("react-router", async () => {
  const actual: any = await vi.importActual("react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useParams: () => mockParams,
  };
});

const authState = vi.hoisted(() => ({ role: "Admin" }));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: authState.role }),
}));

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
  PageHeaderExtended: ({ children, title }: any) => (
    <div data-testid="page-header">
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

// VirtualKeysTab has its own dedicated test file — stub it here to keep this
// page's test focused on Settings' own logic.
vi.mock("../VirtualKeys/index", () => ({
  default: () => <div data-testid="virtual-keys-tab" />,
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import CustomException from "../../../../infrastructure/exceptions/customException";
import AIGatewaySettingsPage from "./index";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const mockPost = apiServices.post as unknown as ReturnType<typeof vi.fn>;

// The key form shows a failure itself, so there is no toast
const shownInForm = { suppressGlobalErrorToast: true };
const mockPut = apiServices.put as unknown as ReturnType<typeof vi.fn>;
const mockDelete = apiServices.delete as unknown as ReturnType<typeof vi.fn>;

function makeApiKey(overrides: Record<string, any> = {}) {
  return {
    id: 1,
    key_name: "Prod OpenAI",
    provider: "openai",
    masked_key: "sk-...abcd",
    is_active: true,
    ...overrides,
  };
}

function mockLoad(overrides: { keys?: any[]; budget?: any; gs?: any } = {}) {
  mockGet.mockImplementation((url: string) => {
    if (url.includes("/ai-gateway/keys")) {
      return Promise.resolve({ data: { data: overrides.keys ?? [] } });
    }
    if (url.includes("/ai-gateway/budget")) {
      return Promise.resolve({ data: { data: overrides.budget ?? null } });
    }
    if (url.includes("/ai-gateway/providers")) {
      return Promise.resolve({ data: { data: { providers: [] } } });
    }
    if (url.includes("/ai-gateway/guardrails/settings")) {
      return Promise.resolve({ data: { settings: overrides.gs ?? null } });
    }
    return Promise.resolve({ data: {} });
  });
}

describe("AIGateway - Settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.role = "Admin";
    mockParams = {};
    mockLoad();
    mockPost.mockResolvedValue({ data: {} });
    mockPut.mockResolvedValue({ data: {} });
    mockDelete.mockResolvedValue({ data: {} });
  });

  it("shows a loading skeleton initially", () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<AIGatewaySettingsPage />);
    expect(document.querySelector(".MuiSkeleton-root")).toBeInTheDocument();
  });

  it("shows an error state with a working retry button", async () => {
    mockGet.mockRejectedValueOnce(new Error("boom"));
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load AI Gateway settings. Please try again."),
      ).toBeInTheDocument();
    });

    mockLoad({ keys: [makeApiKey()] });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Prod OpenAI")).toBeInTheDocument();
    });
  });

  it("shows the spend limits section below the budget on the Budget tab", async () => {
    mockParams = { tab: "budget" };
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No budget configured/)).toBeInTheDocument();
    });
    expect(screen.getByText("Spend limits")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith("/ai-gateway/spend-limits");
    });
  });

  it("shows an API-keys empty state with tips by default", async () => {
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No API keys configured/)).toBeInTheDocument();
    });
    expect(screen.getByText("Keys are encrypted at rest")).toBeInTheDocument();
  });

  it("renders API key rows with provider, masked key, and active status", async () => {
    mockLoad({
      keys: [makeApiKey(), makeApiKey({ id: 2, key_name: "Old key", is_active: false })],
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Prod OpenAI")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/sk-\.\.\.abcd/).length).toBeGreaterThan(0);
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();
  });

  it("validates the API key format before submitting", async () => {
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });

    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));

    fireEvent.change(screen.getByLabelText(/^API key/), { target: { value: "not-a-valid-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(screen.getByText(/Invalid key format/)).toBeInTheDocument();
    });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("verifies and creates a well-formed API key", async () => {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });

    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));

    fireEvent.change(screen.getByLabelText(/^API key/), {
      target: { value: "sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys/verify",
        { provider: "openai", api_key: "sk-abcdefghijklmnopqrstuvwxyz" },
        shownInForm,
      );
    });
    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        expect.objectContaining({ provider: "openai" }),
        shownInForm,
      );
    });
  });

  it("shows a verification failure message without saving the key", async () => {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({
          data: { data: { valid: false, message: "Key rejected by provider" } },
        });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));
    fireEvent.change(screen.getByLabelText(/^API key/), {
      target: { value: "sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(screen.getByText("Key rejected by provider")).toBeInTheDocument();
    });
    expect(mockPost.mock.calls.map(([url]) => url)).toEqual(["/ai-gateway/keys/verify"]);
  });

  it.each([
    ["a client error", new CustomException("x", 400, { detail: "Bad key" }), "Bad key"],
    ["a server error", new CustomException("x", 500, {}), "Failed to create API key"],
    ["an expired session", new CustomException("x", 401, {}), "Failed to create API key"],
    ["a network error", new Error("Network Error"), "Failed to create API key"],
  ])("shows %s in the form, for the check and for the save", async (_name, error, text) => {
    mockPost.mockRejectedValue(error);
    renderWithProviders(<AIGatewaySettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });
    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));
    fireEvent.change(screen.getByLabelText(/^API key/), {
      target: { value: "sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    expect(await screen.findByText(text)).toBeInTheDocument();

    mockPost.mockResolvedValueOnce({ data: { data: { valid: true } } });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    await waitFor(() => {
      expect(mockPost).toHaveBeenLastCalledWith("/ai-gateway/keys", expect.anything(), shownInForm);
    });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("shows base URL field and optional key for custom provider", async () => {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Lab vLLM" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "Custom (OpenAI-compatible)" }));

    const baseUrl = screen.getByLabelText(/^Base URL/);
    expect(baseUrl).toHaveAttribute("placeholder", "http://10.0.0.5:8000/v1");
    expect(
      screen.getByText("Address of an OpenAI-compatible server, usually ending in /v1"),
    ).toBeInTheDocument();
    expect(screen.getByText("API key (optional)")).toBeInTheDocument();

    fireEvent.change(baseUrl, { target: { value: " http://10.0.0.5:8000/v1 " } });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys/verify",
        { provider: "custom_openai", api_base: "http://10.0.0.5:8000/v1" },
        shownInForm,
      );
    });
    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        {
          key_name: "Lab vLLM",
          provider: "custom_openai",
          api_base: "http://10.0.0.5:8000/v1",
        },
        shownInForm,
      );
    });
  });

  it("shows unreachable notice after saving a custom key", async () => {
    const unreachable = "Could not reach the server at this address. The key was not checked.";
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true, message: unreachable } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Lab vLLM" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "Custom (OpenAI-compatible)" }));
    fireEvent.change(screen.getByLabelText(/^Base URL/), {
      target: { value: "http://10.0.0.5:8000/v1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        expect.objectContaining({ provider: "custom_openai" }),
        shownInForm,
      );
    });
    await waitFor(() => {
      expect(screen.getByText(unreachable)).toBeInTheDocument();
    });
    expect(screen.queryByLabelText(/^Base URL/)).not.toBeInTheDocument();
  });

  it("shows no notice after saving a valid hosted key", async () => {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true, message: "Key is valid" } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));
    fireEvent.change(screen.getByLabelText(/^API key/), {
      target: { value: "sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        expect.objectContaining({ provider: "openai" }),
        shownInForm,
      );
    });
    await waitFor(() => {
      expect(screen.queryByLabelText(/^API key/)).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Key is valid")).not.toBeInTheDocument();
  });

  async function saveCustomKeyWithVerifyMessage(message: string) {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true, message } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Lab vLLM" } });
    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
    fireEvent.click(screen.getByRole("option", { name: "Custom (OpenAI-compatible)" }));
    fireEvent.change(screen.getByLabelText(/^Base URL/), {
      target: { value: "http://10.0.0.5:8000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        expect.objectContaining({ provider: "custom_openai" }),
        shownInForm,
      );
    });
    await waitFor(() => {
      expect(screen.queryByLabelText(/^Base URL/)).not.toBeInTheDocument();
    });
  }

  it("shows the not-compatible notice after saving a custom key", async () => {
    const notCompatible =
      "The server answered, but not as an OpenAI-compatible API. Check the base URL, which usually ends in /v1.";
    await saveCustomKeyWithVerifyMessage(notCompatible);
    expect(screen.getByText(notCompatible)).toBeInTheDocument();
  });

  it.each(["Key is valid (rate limited)", "Key is valid", "Some other gateway message"])(
    "shows no notice for a custom key verified with %s",
    async (message) => {
      await saveCustomKeyWithVerifyMessage(message);
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    },
  );

  it("requires a base URL for the custom provider", async () => {
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Lab vLLM" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "Custom (OpenAI-compatible)" }));
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(screen.getByText("All fields are required")).toBeInTheDocument();
    });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("hides base URL for hosted providers", async () => {
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/keys/verify")) {
        return Promise.resolve({ data: { data: { valid: true } } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add key" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    expect(screen.queryByLabelText(/^Base URL/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Key name/), { target: { value: "Test key" } });
    const combos = screen.getAllByRole("combobox");
    fireEvent.mouseDown(combos[0]);
    fireEvent.click(screen.getByRole("option", { name: "OpenAI" }));
    expect(screen.queryByLabelText(/^Base URL/)).not.toBeInTheDocument();
    expect(screen.queryByText("API key (optional)")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^API key/), {
      target: { value: "sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/keys",
        {
          key_name: "Test key",
          provider: "openai",
          api_key: "sk-abcdefghijklmnopqrstuvwxyz",
        },
        shownInForm,
      );
    });
  });

  it("renders the base URL and no key for a keyless custom row", async () => {
    mockLoad({
      keys: [
        makeApiKey({
          id: 3,
          key_name: "Lab vLLM",
          provider: "custom_openai",
          api_base: "http://10.0.0.5:8000/v1",
          masked_key: "",
        }),
      ],
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Lab vLLM")).toBeInTheDocument();
    });
    expect(screen.getByText(/http:\/\/10\.0\.0\.5:8000\/v1/)).toBeInTheDocument();
    expect(screen.getByText(/No key/)).toBeInTheDocument();
  });

  describe("Google Vertex AI key", () => {
    const accountType = "service_account";
    const serviceAccount = JSON.stringify({
      type: accountType,
      project_id: "pasted-project",
      client_email: "gateway@pasted-project.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----\n",
    });

    // The development request log must not print a private key
    const unlogged = { ...shownInForm, omitBodyFromLog: true };

    function mockVerify(result: Record<string, unknown>) {
      mockPost.mockImplementation((url: string) =>
        Promise.resolve({ data: url.includes("/keys/verify") ? { data: result } : {} }),
      );
    }

    function selectProvider(name: string) {
      fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
      fireEvent.click(screen.getByRole("option", { name }));
    }

    function type(label: RegExp, value: string) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }

    const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add key" }));

    async function openVertexForm() {
      renderWithProviders(<AIGatewaySettingsPage />);
      fireEvent.click(await screen.findByRole("button", { name: "Add key" }));
      type(/^Key name/, "Vertex key");
      selectProvider("Google Vertex AI");
    }

    it("sends the trimmed project and region with the key, to verify and to save", async () => {
      mockVerify({ valid: true, message: "Google accepted the key." });
      await openVertexForm();
      expect(screen.queryByLabelText(/^API key/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/^Base URL/)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/^Service account key \(JSON\)/).tagName).toBe("TEXTAREA");

      type(/^Project ID/, " my-project ");
      type(/^Region/, " us-central1 ");
      type(/^Service account key/, `\n${serviceAccount}\n`);
      submit();

      const request = {
        provider: "vertex_ai",
        vertex_project: "my-project",
        vertex_location: "us-central1",
        api_key: serviceAccount,
      };
      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          "/ai-gateway/keys",
          { key_name: "Vertex key", ...request },
          unlogged,
        );
      });
      expect(mockPost).toHaveBeenCalledWith("/ai-gateway/keys/verify", request, unlogged);
      await waitFor(() => {
        expect(screen.queryByLabelText(/^Project ID/)).not.toBeInTheDocument();
      });
      expect(screen.queryByText("Google accepted the key.")).not.toBeInTheDocument();
    });

    it("keeps the browser's spellcheck and autofill away from the private key", async () => {
      await openVertexForm();
      const key = screen.getByLabelText(/^Service account key/);
      expect(key).toHaveAttribute("spellcheck", "false");
      expect(key).toHaveAttribute("autocomplete", "off");
      expect(screen.getByLabelText(/^Project ID/)).not.toHaveAttribute("spellcheck");
    });

    it("fills an empty project ID from the pasted key", async () => {
      await openVertexForm();
      type(/^Service account key/, serviceAccount);
      expect(screen.getByLabelText(/^Project ID/)).toHaveValue("pasted-project");
    });

    it("keeps a project ID the user entered", async () => {
      await openVertexForm();
      type(/^Project ID/, "my-project");
      type(/^Service account key/, serviceAccount);
      expect(screen.getByLabelText(/^Project ID/)).toHaveValue("my-project");
    });

    it("replaces the project ID of the key that was pasted before", async () => {
      await openVertexForm();
      type(/^Service account key/, serviceAccount);
      const other = serviceAccount.replace(/pasted-project/g, "other-project");
      type(/^Service account key/, other);
      expect(screen.getByLabelText(/^Project ID/)).toHaveValue("other-project");
      // Also when the field is emptied first
      type(/^Service account key/, "");
      type(/^Service account key/, serviceAccount);
      expect(screen.getByLabelText(/^Project ID/)).toHaveValue("pasted-project");
    });

    it("keeps a project ID typed after a key was pasted", async () => {
      await openVertexForm();
      type(/^Service account key/, serviceAccount);
      type(/^Project ID/, "my-project");
      type(/^Service account key/, serviceAccount.replace(/pasted-project/g, "other-project"));
      expect(screen.getByLabelText(/^Project ID/)).toHaveValue("my-project");
    });

    it("sends no api_key at all when the key is left empty", async () => {
      mockVerify({ valid: true });
      await openVertexForm();
      expect(
        screen.getByText(
          "Leave empty to use the gateway's own Google Cloud identity, if your deployment allows it.",
        ),
      ).toBeInTheDocument();
      type(/^Project ID/, "my-project");
      type(/^Region/, "global");
      type(/^Service account key/, "  ");
      submit();

      await waitFor(() => {
        expect(mockPost).toHaveBeenCalledWith(
          "/ai-gateway/keys",
          {
            key_name: "Vertex key",
            provider: "vertex_ai",
            vertex_project: "my-project",
            vertex_location: "global",
          },
          unlogged,
        );
      });
    });

    it("shows why the gateway's own identity is refused and saves nothing", async () => {
      const refused =
        "Enter a service account key. This deployment does not allow the gateway's own Google Cloud identity.";
      mockPost.mockRejectedValue(
        new CustomException("Request failed with status code 400", 400, { detail: refused }),
      );
      await openVertexForm();
      type(/^Project ID/, "my-project");
      type(/^Region/, "global");
      submit();

      expect(await screen.findByText(refused)).toBeInTheDocument();
      expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["project ID", /^Region/, "global"],
      ["region", /^Project ID/, "my-project"],
    ])("requires a %s", async (_name, filledLabel, value) => {
      await openVertexForm();
      type(filledLabel, value);
      submit();
      expect(
        await screen.findByText("Key name, project ID and region are required"),
      ).toBeInTheDocument();
      expect(mockPost).not.toHaveBeenCalled();
    });

    it("refuses another kind of key without calling the gateway or quoting it", async () => {
      await openVertexForm();
      type(/^Project ID/, "my-project");
      type(/^Region/, "global");
      type(/^Service account key/, "AIzaSECRET");
      submit();
      const error = await screen.findByText(/This is not a service account key/);
      expect(error.textContent).not.toContain("SECRET");
      expect(mockPost).not.toHaveBeenCalled();
    });

    it("tells the user when Google could not be reached", async () => {
      const unreachable = "Could not reach Google. The key was not checked.";
      mockVerify({ valid: true, message: unreachable });
      await openVertexForm();
      type(/^Region/, "us-central1");
      type(/^Service account key/, serviceAccount);
      submit();
      expect(await screen.findByText(unreachable)).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Project ID/)).not.toBeInTheDocument();
    });

    it("drops the pasted key when the provider changes", async () => {
      // A custom server takes any key: a private key left in the form would be sent to it
      await openVertexForm();
      type(/^Service account key/, serviceAccount);
      selectProvider("Custom (OpenAI-compatible)");
      expect(screen.getByLabelText(/^API key/)).toHaveValue("");

      type(/^API key/, "server-token");
      selectProvider("Google Vertex AI");
      expect(screen.getByLabelText(/^Service account key/)).toHaveValue("");
    });

    it("lists the project, the region and whose identity the key uses", async () => {
      const vertexRow = { provider: "vertex_ai", vertex_project: "my-project" };
      mockLoad({
        keys: [
          makeApiKey({
            ...vertexRow,
            id: 4,
            key_name: "With key",
            vertex_location: "us-central1",
            masked_key: "gateway@my-project.iam.gserviceaccount.com",
          }),
          makeApiKey({
            ...vertexRow,
            id: 5,
            key_name: "Without key",
            vertex_location: "global",
            masked_key: "",
          }),
        ],
      });
      renderWithProviders(<AIGatewaySettingsPage />);

      const withKey = (await screen.findByText("With key")).parentElement;
      expect(withKey).toHaveTextContent(
        "vertex_ai · my-project · us-central1 · gateway@my-project.iam.gserviceaccount.com",
      );
      expect(screen.getByText("Without key").parentElement).toHaveTextContent(
        "vertex_ai · my-project · global · Gateway identity",
      );
      expect(screen.queryByText(/No key/)).not.toBeInTheDocument();
    });
  });

  it("deletes an API key after confirming", async () => {
    mockLoad({ keys: [makeApiKey()] });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Prod OpenAI")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "" })); // trash icon button
    expect(screen.getByRole("heading", { name: "Remove API key" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove key" }));

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith("/ai-gateway/keys/1");
    });
  });

  it("shows a budget-empty state and creates a new budget", async () => {
    mockParams = { tab: "budget" };
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No budget configured/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Set budget" }));
    fireEvent.change(screen.getByLabelText(/^Monthly limit/), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Set budget" }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/budget",
        expect.objectContaining({ monthly_limit_usd: 100, alert_threshold_pct: 80 }),
      );
    });
  });

  it("renders existing budget details with usage bar", async () => {
    mockParams = { tab: "budget" };
    mockLoad({
      budget: {
        monthly_limit_usd: 100,
        current_spend_usd: 42.5,
        alert_threshold_pct: 80,
        is_hard_limit: true,
      },
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("$100.00")).toBeInTheDocument();
    });
    expect(screen.getByText("$42.5000")).toBeInTheDocument();
    expect(screen.getByText("Yes (requests rejected)")).toBeInTheDocument();
  });

  it("renders the embedded VirtualKeysTab on the virtual-keys tab", async () => {
    mockParams = { tab: "virtual-keys" };
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("virtual-keys-tab")).toBeInTheDocument();
    });
  });

  it("saves guardrail error-behavior and replacement settings", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("PII replacement format"), {
      target: { value: "<REDACTED>" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        expect.objectContaining({ pii_replacement_format: "<REDACTED>" }),
      );
    });
  });

  it("shows the original prompts card and counts originals in the deletion confirmation", async () => {
    mockParams = { tab: "guardrails" };
    mockLoad({ gs: { raw_prompt_retention_days: 30 } });
    const load = mockGet.getMockImplementation() as (url: string) => Promise<unknown>;
    mockGet.mockImplementation((url: string) =>
      url === "/ai-gateway/raw-prompts/status"
        ? Promise.resolve({ data: { enabled: false, key_problem: null, not_stored: 0 } })
        : load(url),
    );
    renderWithProviders(<AIGatewaySettingsPage />);

    expect(
      await screen.findByRole("switch", { name: "Keep original prompts in a restricted store" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Original prompts")).toBeInTheDocument();
    expect(
      screen.getByText(/cuts long text to 2,048 characters\. API calls are not cut\./),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Delete automatically" }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText("Original prompts older than 30 days are deleted too."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("This setting applies to guardrail logs, spend logs and original prompts."),
    ).toBeInTheDocument();
  });

  it("asks for confirmation before purging guardrail logs and shows the deleted count", async () => {
    mockParams = { tab: "guardrails" };
    mockLoad({ gs: { log_retention_days: 45 } });
    mockPost.mockResolvedValue({ data: { purged: true, total_deleted: 7, retention_days: 45 } });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Audit log retention")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Purge old logs" }));

    expect(
      await screen.findByText("Permanently delete guardrail logs older than 45 days?"),
    ).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Purge logs" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith("/ai-gateway/guardrails/logs/purge");
    });
    expect(await screen.findByText("7 logs deleted")).toBeInTheDocument();
  });

  it("does not purge when the confirmation is cancelled", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Audit log retention")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Purge old logs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(mockPost).not.toHaveBeenCalled();
  });

  it("shows the error message when the purge fails", async () => {
    mockParams = { tab: "guardrails" };
    // networkServices moves a 4xx reason from the response envelope into the message.
    mockPost.mockRejectedValue(new CustomException("Only admins can purge logs", 403, {}));
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Audit log retention")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Purge old logs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Purge logs" }));

    expect(await screen.findByText("Only admins can purge logs")).toBeInTheDocument();
  });

  it("seeds and sends the spend log retention and automatic deletion settings", async () => {
    mockParams = { tab: "guardrails" };
    mockLoad({ gs: { spend_log_retention_days: 30, auto_purge_enabled: false } });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toHaveValue("30");
    });

    fireEvent.change(screen.getByLabelText("Spend log retention (days)"), {
      target: { value: "14" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "Delete automatically" }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    // Turning automatic deletion on is confirmed first, naming both periods.
    expect(
      await screen.findByText(
        "Guardrail logs older than 90 days and spend logs older than 14 days will be deleted permanently every day. Deleted logs cannot be restored.",
      ),
    ).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete records" }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        expect.objectContaining({ spend_log_retention_days: 14, auto_purge_enabled: true }),
      );
    });
  });

  it("does not save when the automatic deletion confirmation is cancelled", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("switch", { name: "Delete automatically" }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(mockPut).not.toHaveBeenCalled();
  });

  it("confirms shortening a period while automatic deletion is on", async () => {
    mockParams = { tab: "guardrails" };
    mockLoad({
      gs: { log_retention_days: 60, spend_log_retention_days: 30, auto_purge_enabled: true },
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Retention period (days)")).toHaveValue("60");
    });

    fireEvent.change(screen.getByLabelText("Retention period (days)"), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText(
        "Guardrail logs older than 20 days and spend logs older than 30 days will be deleted permanently every day. Deleted logs cannot be restored.",
      ),
    ).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete records" }));
    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        expect.objectContaining({ log_retention_days: 20, auto_purge_enabled: true }),
      );
    });
  });

  it("saves a longer period without confirmation while automatic deletion is on", async () => {
    mockParams = { tab: "guardrails" };
    mockLoad({
      gs: { log_retention_days: 60, spend_log_retention_days: 30, auto_purge_enabled: true },
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toHaveValue("30");
    });

    fireEvent.change(screen.getByLabelText("Spend log retention (days)"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        expect.objectContaining({ spend_log_retention_days: 45 }),
      );
    });
    expect(screen.queryByText(/will be deleted permanently every day/)).not.toBeInTheDocument();
  });

  it("rejects more than 3650 days without calling the server", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Spend log retention (days)"), {
      target: { value: "3651" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText("Retention periods must be whole numbers from 1 to 3650 days"),
    ).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it("defaults to 90 days and no automatic deletion when settings are missing", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toHaveValue("90");
    });
    expect(screen.getByRole("switch", { name: "Delete automatically" })).not.toBeChecked();
  });

  it("rejects an invalid number of days without calling the server", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Spend log retention (days)")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Spend log retention (days)"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText("Retention periods must be whole numbers from 1 to 3650 days"),
    ).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it("shows the gateway detail from the error shape apiServices produces", async () => {
    mockParams = { tab: "guardrails" };
    // apiServices rejects with CustomException(message, status, rawBody)
    mockPut.mockRejectedValue(
      new CustomException("Request failed with status code 400", 400, {
        detail: "spend_log_retention_days must be an integer >= 1",
      }),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText("spend_log_retention_days must be an integer >= 1"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Request failed with status code 400")).not.toBeInTheDocument();
  });

  it("shows the gateway's message from an object detail", async () => {
    mockParams = { tab: "guardrails" };
    mockPut.mockRejectedValue(
      new CustomException("Request failed with status code 409", 409, {
        detail: { message: "Settings were changed by someone else", code: "settings_conflict" },
      }),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(await screen.findByText("Settings were changed by someone else")).toBeInTheDocument();
  });

  it("hides the gateway's internal key error behind the generic message", async () => {
    mockParams = { tab: "guardrails" };
    mockPut.mockRejectedValue(
      new CustomException("Request failed with status code 401", 401, {
        detail: { message: "Invalid internal key", code: "internal_key_rejected" },
      }),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(await screen.findByText("Failed to save settings")).toBeInTheDocument();
    expect(screen.queryByText("Invalid internal key")).not.toBeInTheDocument();
  });

  it.each([
    [
      "axios's generic message",
      new CustomException("Request failed with status code 500", 500, {}),
    ],
    ["a server error's reason", new CustomException("database exploded", 500, { error: "x" })],
    ["a network error", new Error("Network Error")],
  ])("shows the translated fallback instead of %s", async (_case, err) => {
    mockParams = { tab: "guardrails" };
    mockPut.mockRejectedValue(err);
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(await screen.findByText("Failed to save settings")).toBeInTheDocument();
    expect(screen.queryByText((err as Error).message)).not.toBeInTheDocument();
  });

  it("shows the server error when saving settings fails", async () => {
    mockParams = { tab: "guardrails" };
    mockPut.mockRejectedValue(
      new CustomException("spend_log_retention_days must be at least 1", 400, {}),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Error behavior")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(
      await screen.findByText("spend_log_retention_days must be at least 1"),
    ).toBeInTheDocument();
  });

  it("purges old spend logs and shows the deleted count", async () => {
    mockParams = { tab: "guardrails" };
    mockPost.mockImplementation((url: string) => {
      if (url.includes("/spend/logs/purge")) {
        return Promise.resolve({ data: { deleted: 42 } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Spend log cleanup")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Purge old spend logs" }));

    await waitFor(() => {
      expect(screen.getByText("Deleted 42 logs")).toBeInTheDocument();
    });
  });

  it("toggles global caching and saves cache settings", async () => {
    mockParams = { tab: "guardrails" };
    renderWithProviders(<AIGatewaySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Response caching")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Default TTL (seconds)"), {
      target: { value: "7200" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save cache settings" }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/cache/settings",
        expect.objectContaining({ cache_default_ttl_seconds: 7200 }),
      );
    });
  });

  it("shows a risks loading skeleton then renders risk conditions", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings")) {
        return Promise.resolve({
          data: {
            settings: [
              {
                condition_id: "pii_exposure",
                label: "PII exposure",
                default_threshold: { count: 5, period_days: 7 },
                default_severity: "high",
                is_enabled: true,
                threshold: { count: 5, period_days: 7 },
                severity_override: null,
              },
            ],
          },
        });
      }
      if (url.includes("/ai-gateway/risk/suggestions")) {
        return Promise.resolve({ data: { suggestions: [] } });
      }
      if (url.includes("/ai-gateway/keys")) return Promise.resolve({ data: { data: [] } });
      if (url.includes("/ai-gateway/budget")) return Promise.resolve({ data: { data: null } });
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("PII exposure")).toBeInTheDocument();
    });
    expect(screen.getByText(/No pending risk suggestions/)).toBeInTheDocument();
  });

  it("toggles a risk condition and saves settings", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings")) {
        return Promise.resolve({
          data: {
            settings: [
              {
                condition_id: "no_guardrails",
                label: "No guardrails",
                default_threshold: {},
                default_severity: "medium",
                is_enabled: true,
                threshold: {},
                severity_override: null,
              },
            ],
          },
        });
      }
      if (url.includes("/ai-gateway/risk/suggestions")) {
        return Promise.resolve({ data: { suggestions: [] } });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("No guardrails")).toBeInTheDocument();
    });

    const saveButton = screen.getByRole("button", { name: "Save settings" });
    expect(saveButton).toBeDisabled();

    fireEvent.click(screen.getByRole("switch"));
    expect(saveButton).not.toBeDisabled();

    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/risk/settings/no_guardrails",
        expect.objectContaining({ is_enabled: false }),
      );
    });
  });

  it("runs risk detection and shows the result message", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings"))
        return Promise.resolve({ data: { settings: [] } });
      if (url.includes("/ai-gateway/risk/suggestions"))
        return Promise.resolve({ data: { suggestions: [] } });
      return Promise.resolve({ data: { data: [] } });
    });
    mockPost.mockImplementation((url: string) => {
      if (url === "/ai-gateway/risk/detect") {
        return Promise.resolve({ data: { new_suggestions_count: 2 } });
      }
      return Promise.resolve({ data: {} });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No pending risk suggestions/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Run detection now" }));

    await waitFor(() => {
      expect(screen.getByText("2 new suggestions found")).toBeInTheDocument();
    });
  });

  it("accepts a pending risk suggestion", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings"))
        return Promise.resolve({ data: { settings: [] } });
      if (url.includes("/ai-gateway/risk/suggestions")) {
        return Promise.resolve({
          data: {
            suggestions: [
              {
                id: 9,
                condition_id: "budget_exhaustion",
                title: "Budget nearly exhausted",
                description: "Spend is at 90% of monthly budget.",
                severity: "high",
                evidence: { pct: 90 },
                compliance_tags: ["EU AI Act"],
                suggested_mitigation: "Increase budget or reduce usage.",
                status: "pending",
                created_at: "2025-01-01T00:00:00Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Budget nearly exhausted")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Accept as risk" }));
    expect(screen.getByRole("heading", { name: "Accept as risk" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create risk" }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/ai-gateway/risk/suggestions/9/accept",
        expect.objectContaining({ risk_name: "Budget nearly exhausted", severity: "high" }),
      );
    });
  });

  it("dismisses a pending risk suggestion with a reason", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings"))
        return Promise.resolve({ data: { settings: [] } });
      if (url.includes("/ai-gateway/risk/suggestions")) {
        return Promise.resolve({
          data: {
            suggestions: [
              {
                id: 9,
                condition_id: "budget_exhaustion",
                title: "Budget nearly exhausted",
                description: "Spend is at 90%.",
                severity: "high",
                evidence: {},
                compliance_tags: [],
                suggested_mitigation: null,
                status: "pending",
                created_at: "2025-01-01T00:00:00Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Budget nearly exhausted")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Already handled" } });

    const dismissButtons = screen.getAllByRole("button", { name: "Dismiss" });
    fireEvent.click(dismissButtons[dismissButtons.length - 1]);

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith("/ai-gateway/risk/suggestions/9/dismiss", {
        dismiss_reason: "Already handled",
      });
    });
  });

  it("lets only an Admin act on risks, as the gateway does", async () => {
    authState.role = "Editor";
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url === "/ai-gateway/risk/settings") {
        return Promise.resolve({
          data: {
            settings: [
              {
                condition_id: "no_guardrails",
                label: "No guardrails",
                default_threshold: {},
                default_severity: "medium",
                is_enabled: true,
                threshold: {},
                severity_override: null,
              },
            ],
          },
        });
      }
      if (url === "/ai-gateway/risk/suggestions") {
        return Promise.resolve({
          data: {
            suggestions: [
              {
                id: 9,
                condition_id: "budget_exhaustion",
                title: "Budget nearly exhausted",
                description: "Spend is at 90%.",
                severity: "high",
                evidence: {},
                compliance_tags: [],
                suggested_mitigation: null,
                status: "pending",
                created_at: "2025-01-01T00:00:00Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    expect(await screen.findByText("Budget nearly exhausted")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch"));
    for (const name of ["Run detection now", "Save settings", "Dismiss", "Accept as risk"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
  });

  it("expands the history section for reviewed suggestions", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings"))
        return Promise.resolve({ data: { settings: [] } });
      if (url.includes("/ai-gateway/risk/suggestions")) {
        return Promise.resolve({
          data: {
            suggestions: [
              {
                id: 3,
                condition_id: "budget_exhaustion",
                title: "Old suggestion",
                description: "desc",
                severity: "low",
                evidence: {},
                compliance_tags: [],
                suggested_mitigation: null,
                status: "accepted",
                reviewed_by_name: "Jane Doe",
                reviewed_at: "2025-01-05T00:00:00Z",
                created_at: "2025-01-01T00:00:00Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("History (1)")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("History (1)"));
    expect(screen.getByText("Old suggestion")).toBeInTheDocument();
    expect(screen.getByText(/Jane Doe/)).toBeInTheDocument();
  });

  it("names the things listed in a suggestion's evidence", async () => {
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url === "/ai-gateway/risk/settings") return Promise.resolve({ data: { settings: [] } });
      if (url === "/ai-gateway/risk/suggestions") {
        return Promise.resolve({
          data: {
            suggestions: [
              {
                id: 4,
                condition_id: "no_guardrails",
                title: "Active Endpoints Without Guardrails",
                description: "desc",
                severity: "medium",
                evidence: {
                  unprotected_endpoints: [{ id: 1, name: "Support bot" }],
                  breakdown: [{ provider: "openai", spend_usd: 2 }],
                },
                compliance_tags: [],
                suggested_mitigation: null,
                status: "pending",
                created_at: "2025-01-01T00:00:00Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    expect(
      await screen.findByText(/unprotected endpoints: Support bot · breakdown: openai/),
    ).toBeInTheDocument();
  });

  it("tolerates risk-settings/risk-suggestions fetch failures without crashing", async () => {
    // Both requests are individually `.catch(() => null)`-guarded in the
    // component, so a rejection here resolves to an empty risks view rather
    // than surfacing the (effectively unreachable) riskError state.
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (
        url.includes("/ai-gateway/risk/settings") ||
        url.includes("/ai-gateway/risk/suggestions")
      ) {
        return Promise.reject(new Error("boom"));
      }
      return Promise.resolve({ data: { data: [] } });
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No pending risk suggestions/)).toBeInTheDocument();
    });
  });
});

describe("AIGateway - Settings - risk detection", () => {
  const setting = {
    condition_id: "cost_anomaly",
    label: "Cost anomaly",
    is_enabled: true,
    default_threshold: { multiplier: 2 },
    default_severity: "medium",
    threshold: { multiplier: 2 },
    severity_override: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    authState.role = "Admin";
    mockParams = { tab: "risks" };
    mockGet.mockImplementation((url: string) => {
      if (url.includes("/ai-gateway/risk/settings"))
        return Promise.resolve({ data: { settings: [setting] } });
      if (url.includes("/ai-gateway/risk/suggestions"))
        return Promise.resolve({ data: { suggestions: [] } });
      return Promise.resolve({ data: { data: [] } });
    });
    mockPut.mockResolvedValue({ data: {} });
  });

  it("does not report a clean run when a condition could not be checked", async () => {
    mockPost.mockResolvedValue({
      data: { results: [{ error: "Evaluation failed" }], new_suggestions_count: 0 },
    });
    renderWithProviders(<AIGatewaySettingsPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Run detection now/ }));

    expect(
      await screen.findByText("Some risk conditions could not be checked"),
    ).toBeInTheDocument();
    expect(screen.queryByText("No new risks detected")).not.toBeInTheDocument();
  });

  it("takes a decimal threshold and saves it as a number", async () => {
    renderWithProviders(<AIGatewaySettingsPage />);
    const box = await screen.findByDisplayValue("2");

    fireEvent.change(box, { target: { value: "2." } });
    expect(box).toHaveValue("2.");
    fireEvent.change(box, { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: /Save settings/ }));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith("/ai-gateway/risk/settings/cost_anomaly", {
        is_enabled: true,
        threshold: { multiplier: 2.5 },
        severity_override: null,
      }),
    );
  });

  it("reads a decimal comma as a decimal point", async () => {
    renderWithProviders(<AIGatewaySettingsPage />);
    fireEvent.change(await screen.findByDisplayValue("2"), { target: { value: "1,5" } });
    fireEvent.click(screen.getByRole("button", { name: /Save settings/ }));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith("/ai-gateway/risk/settings/cost_anomaly", {
        is_enabled: true,
        threshold: { multiplier: 1.5 },
        severity_override: null,
      }),
    );
  });

  it.each(["1,000", "abc", ""])("does not save %j as some other number", async (value) => {
    renderWithProviders(<AIGatewaySettingsPage />);
    const box = await screen.findByDisplayValue("2");
    fireEvent.change(box, { target: { value } });

    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Enter a number of at least 0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save settings/ })).toBeDisabled();
  });

  it("still saves when a stored threshold is not a number", async () => {
    mockGet.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.includes("/ai-gateway/risk/settings")
          ? { settings: [{ ...setting, threshold: { multiplier: null } }] }
          : { suggestions: [], data: [] },
      }),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    await screen.findByDisplayValue("2");
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: /Save settings/ }));

    await waitFor(() => expect(mockPut).toHaveBeenCalled());
  });

  it("leaves a stored threshold without a box as it is", async () => {
    mockGet.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.includes("/ai-gateway/risk/settings")
          ? { settings: [{ ...setting, threshold: { multiplier: 2, old_key: null } }] }
          : { suggestions: [], data: [] },
      }),
    );
    renderWithProviders(<AIGatewaySettingsPage />);
    fireEvent.change(await screen.findByDisplayValue("2"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: /Save settings/ }));

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith("/ai-gateway/risk/settings/cost_anomaly", {
        is_enabled: true,
        threshold: { multiplier: 4, old_key: null },
        severity_override: null,
      }),
    );
  });
});
