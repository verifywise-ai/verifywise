import { renderHook, waitFor, act } from "@testing-library/react";
import { render } from "@testing-library/react";
import React from "react";
import { ThemeProvider } from "@mui/material/styles";
import { light } from "../../themes";
import {
  formatEntityType,
  formatMcpStatus,
  isToolDefinitionStatus,
  describeMcpDecision,
  formatMcpEventType,
  MCP_STATUS_COLORS,
  getProviderIcon,
  ProviderIcon,
  useCardSx,
  useGatewayModels,
  slugify,
  endpointModelValue,
  gatewayProviderId,
  extractVars,
  extractPromptRefs,
  resolveMessageVariables,
  getLabelVariant,
  streamPromptTest,
  GATEWAY_URL,
  resolveGatewayUrl,
} from "./shared";

const mockGet = vi.fn();

vi.mock("../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: (...args: any[]) => mockGet(...args),
  },
}));

describe("AIGateway shared utilities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("formatEntityType", () => {
    it("returns 'Unknown' for undefined", () => {
      expect(formatEntityType(undefined)).toBe("Unknown");
    });

    it("returns 'Unknown' for null", () => {
      expect(formatEntityType(null)).toBe("Unknown");
    });

    it("returns 'Unknown' for empty string", () => {
      expect(formatEntityType("")).toBe("Unknown");
    });

    it("replaces underscores with spaces", () => {
      expect(formatEntityType("credit_card_number")).toBe("credit card number");
    });

    it("leaves strings without underscores unchanged", () => {
      expect(formatEntityType("email")).toBe("email");
    });
  });

  describe("getProviderIcon", () => {
    it("returns an icon component for a known provider", () => {
      const icon = getProviderIcon("openai");
      expect(icon).not.toBeNull();
    });

    it("is case-insensitive", () => {
      const lower = getProviderIcon("anthropic");
      const upper = getProviderIcon("ANTHROPIC");
      expect(lower).toBe(upper);
      expect(upper).not.toBeNull();
    });

    it("returns null for an unknown provider", () => {
      expect(getProviderIcon("totally-unknown-provider")).toBeNull();
    });

    it("maps LiteLLM provider variants to their provider's icon", () => {
      expect(getProviderIcon("vercel_ai_gateway")).toBe(getProviderIcon("v0"));
      expect(getProviderIcon("vercel_ai_gateway")).not.toBeNull();
      expect(getProviderIcon("vertex_ai-anthropic_models")).toBe(getProviderIcon("gemini"));
      expect(getProviderIcon("bedrock_converse")).toBe(getProviderIcon("bedrock"));
      expect(getProviderIcon("text-completion-openai")).toBe(getProviderIcon("openai"));
      expect(getProviderIcon("fireworks_ai-embedding-models")).toBe(
        getProviderIcon("fireworks_ai"),
      );
      expect(getProviderIcon("fireworks_ai")).not.toBeNull();
    });
  });

  describe("ProviderIcon", () => {
    it("renders an svg icon for a known provider", () => {
      const { container } = render(React.createElement(ProviderIcon, { provider: "openai" }));
      expect(container.querySelector("svg")).toBeInTheDocument();
    });

    it("renders a same-size initial tile for a provider without a logo", () => {
      const { getByTestId } = render(
        React.createElement(ProviderIcon, { provider: "deepinfra", size: 20 }),
      );
      const tile = getByTestId("provider-icon-fallback");
      expect(tile).toHaveTextContent("D");
      expect(tile).toHaveStyle({ width: "20px", height: "20px" });
    });

    it("renders nothing when the provider has no letters or digits", () => {
      const { container } = render(React.createElement(ProviderIcon, { provider: "" }));
      expect(container).toBeEmptyDOMElement();
    });

    it("applies the given size to width/height", () => {
      const { container } = render(
        React.createElement(ProviderIcon, { provider: "openai", size: 32 }),
      );
      const svg = container.querySelector("svg");
      expect(svg).toHaveAttribute("width", "32");
      expect(svg).toHaveAttribute("height", "32");
    });
  });

  describe("useCardSx", () => {
    it("returns a style object derived from the theme", () => {
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(ThemeProvider, { theme: light }, children);
      const { result } = renderHook(() => useCardSx(), { wrapper });

      expect(result.current).toMatchObject({
        p: "16px",
        boxShadow: "none",
      });
      expect(result.current.background).toBe(light.palette.background.paper);
      expect(result.current.border).toContain(light.palette.border.light);
      expect(result.current.borderRadius).toBe(light.shape.borderRadius);
    });
  });

  describe("useGatewayModels", () => {
    it("starts in a loading state, already offering the custom provider", () => {
      // A custom server needs nothing from the catalog, so it is offered while the catalog loads
      mockGet.mockReturnValue(new Promise(() => {}));
      const { result } = renderHook(() => useGatewayModels());
      expect(result.current.loading).toBe(true);
      expect(result.current.providers).toEqual(["custom_openai"]);
      expect(result.current.providerItems).toEqual([
        { _id: "custom_openai", name: "Custom (OpenAI-compatible)" },
      ]);
      expect(result.current.getModelsForProvider("custom_openai")).toEqual([]);
    });

    it("loads and filters providers/models on success", async () => {
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["openai", "anthropic", "empty-provider"],
            models: {
              "openai": [
                { id: "gpt-4o", mode: "chat" },
                { id: "text-embedding-3", mode: "embedding" },
                { id: "gpt-3.5-turbo-instruct", mode: "completion" },
              ],
              "anthropic": [{ id: "claude-3-opus", mode: "chat" }],
              "empty-provider": [{ id: "x", mode: "embedding" }],
            },
          },
        },
      });

      const { result } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));

      // empty-provider had no chat/completion models so it's filtered out;
      // the custom provider is always offered after the catalog providers
      expect(result.current.providers).toEqual(["anthropic", "openai", "custom_openai"]);
      expect(result.current.modelsByProvider.openai.map((m) => m.id)).toEqual([
        "gpt-3.5-turbo-instruct",
        "gpt-4o",
      ]);
      expect(result.current.modelsByProvider["empty-provider"]).toBeUndefined();
      expect(result.current.error).toBeNull();

      expect(result.current.providerItems).toEqual([
        { _id: "anthropic", name: "anthropic" },
        { _id: "openai", name: "openai" },
        { _id: "custom_openai", name: "Custom (OpenAI-compatible)" },
      ]);
      expect(result.current.getModelsForProvider("anthropic")).toEqual([
        { _id: "anthropic/claude-3-opus", name: "claude-3-opus" },
      ]);
      expect(result.current.getModelsForProvider("unknown")).toEqual([]);
    });

    it("does not prefix model ids that already carry the provider", async () => {
      // LiteLLM lists most Gemini (and xAI, Mistral...) models as
      // "gemini/<model>"; prefixing them again gave "gemini/gemini/<model>",
      // which the provider rejects. Some keys appear both with and without
      // the prefix, so they must collapse into one item.
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["gemini"],
            models: {
              gemini: [
                { id: "gemini/gemini-2.5-flash", mode: "chat" },
                { id: "gemini-flash-latest", mode: "chat" },
                { id: "gemini/gemini-flash-latest", mode: "chat" },
              ],
            },
          },
        },
      });

      const { result } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.getModelsForProvider("gemini")).toEqual([
        { _id: "gemini/gemini-2.5-flash", name: "gemini-2.5-flash" },
        { _id: "gemini/gemini-flash-latest", name: "gemini-flash-latest" },
      ]);
    });

    it("returns the same array for a provider across calls and re-renders", async () => {
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["openai"],
            models: { openai: [{ id: "gpt-4o", mode: "chat" }] },
          },
        },
      });

      const { result, rerender } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));

      const first = result.current.getModelsForProvider("openai");
      const firstUnknown = result.current.getModelsForProvider("unknown");
      rerender();
      expect(result.current.getModelsForProvider("openai")).toBe(first);
      expect(result.current.getModelsForProvider("unknown")).toBe(firstUnknown);
    });

    it("drops providers that an API key cannot be stored for", async () => {
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["openai", "bedrock", "azure", "cohere"],
            models: {
              openai: [{ id: "gpt-4o", mode: "chat" }],
              bedrock: [{ id: "anthropic.claude-3", mode: "chat" }],
              azure: [{ id: "gpt-4o", mode: "chat" }],
              cohere: [{ id: "command-r", mode: "chat" }],
            },
          },
        },
      });

      const { result } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.providers).toEqual(["cohere", "openai", "custom_openai"]);
      expect(result.current.getModelsForProvider("bedrock")).toEqual([]);
    });

    it("merges the Vertex AI catalog groups into one provider the gateway accepts", async () => {
      // LiteLLM spreads Vertex models over several providers and lists some
      // without the "vertex_ai/" prefix, a few both ways. The gateway accepts
      // only Gemini, Claude and Google text embeddings, prefix included.
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: [
              "openai",
              "vertex_ai",
              "vertex_ai-anthropic_models",
              "vertex_ai-embedding-models",
              "vertex_ai-language-models",
              "vertex_ai-llama_models",
              "vertex_ai-text-models",
            ],
            models: {
              "openai": [
                { id: "gpt-4o", mode: "chat" },
                { id: "text-embedding-3-small", mode: "embedding" },
              ],
              "vertex_ai": [
                { id: "vertex_ai/gemini-3.5-flash", mode: "chat" },
                { id: "vertex_ai/gemini-2.5-flash-tts", mode: "audio_speech" },
                { id: "vertex_ai/xai/grok-4.3", mode: "chat" },
              ],
              "vertex_ai-anthropic_models": [
                { id: "vertex_ai/claude-haiku-4-5@20251001", mode: "chat" },
              ],
              "vertex_ai-embedding-models": [
                { id: "text-embedding-005", mode: "embedding" },
                { id: "text-multilingual-embedding-002", mode: "embedding" },
                { id: "multimodalembedding@001", mode: "embedding" },
              ],
              "vertex_ai-language-models": [
                { id: "gemini-3.5-flash", mode: "chat" },
                { id: "gemini-2.5-pro", mode: "chat" },
                { id: "gemini-2.5-flash-image", mode: "image_generation" },
                { id: "medlm-large", mode: "chat" },
              ],
              "vertex_ai-llama_models": [
                { id: "vertex_ai/meta/llama-3.3-70b-instruct-maas", mode: "chat" },
              ],
              "vertex_ai-text-models": [{ id: "text-unicorn", mode: "completion" }],
            },
          },
        },
      });

      const { result } = renderHook(() => useGatewayModels());
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.providerItems).toEqual([
        { _id: "openai", name: "openai" },
        { _id: "vertex_ai", name: "Google Vertex AI" },
        { _id: "custom_openai", name: "Custom (OpenAI-compatible)" },
      ]);
      expect(result.current.getModelsForProvider("vertex_ai")).toEqual([
        { _id: "vertex_ai/claude-haiku-4-5@20251001", name: "claude-haiku-4-5@20251001" },
        { _id: "vertex_ai/gemini-2.5-pro", name: "gemini-2.5-pro" },
        { _id: "vertex_ai/gemini-3.5-flash", name: "gemini-3.5-flash" },
        { _id: "vertex_ai/text-embedding-005", name: "text-embedding-005" },
        {
          _id: "vertex_ai/text-multilingual-embedding-002",
          name: "text-multilingual-embedding-002",
        },
      ]);
      // Embedding models stay out of the other providers
      expect(result.current.getModelsForProvider("openai")).toEqual([
        { _id: "openai/gpt-4o", name: "gpt-4o" },
      ]);
    });

    it("leaves Vertex AI out when the catalog has no model it can serve", async () => {
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["vertex_ai-llama_models"],
            models: {
              "vertex_ai-llama_models": [{ id: "vertex_ai/meta/llama-3.3-70b", mode: "chat" }],
            },
          },
        },
      });
      const { result } = renderHook(() => useGatewayModels());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.providers).toEqual(["custom_openai"]);
    });

    it("offers the custom provider with no catalog models", async () => {
      // The LiteLLM catalog never lists custom_openai; a custom server's
      // models are typed by the user, so the provider has an empty list.
      mockGet.mockResolvedValue({
        data: {
          data: {
            providers: ["openai"],
            models: { openai: [{ id: "gpt-4o", mode: "chat" }] },
          },
        },
      });

      const { result } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.providers).toContain("custom_openai");
      expect(result.current.providerItems).toContainEqual({
        _id: "custom_openai",
        name: "Custom (OpenAI-compatible)",
      });
      expect(result.current.modelsByProvider.custom_openai).toEqual([]);
      expect(result.current.getModelsForProvider("custom_openai")).toEqual([]);
    });

    it("sets an error message when the request fails", async () => {
      mockGet.mockRejectedValue(new Error("network down"));

      const { result } = renderHook(() => useGatewayModels());

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.error).toBe("Unable to load AI Gateway providers.");
      // A custom server needs nothing from the catalog, so it is still offered
      expect(result.current.providers).toEqual(["custom_openai"]);
      expect(result.current.providerItems).toEqual([
        { _id: "custom_openai", name: "Custom (OpenAI-compatible)" },
      ]);
      expect(result.current.modelsByProvider).toEqual({ custom_openai: [] });
    });

    it("does not update state after the component unmounts (abort)", async () => {
      let resolveFn: (value: any) => void = () => {};
      mockGet.mockReturnValue(
        new Promise((resolve) => {
          resolveFn = resolve;
        }),
      );

      const { result, unmount } = renderHook(() => useGatewayModels());
      expect(result.current.loading).toBe(true);

      unmount();

      // Resolve after unmount — the abort-guard branches should prevent any
      // state updates (and thus no act() warnings).
      await act(async () => {
        resolveFn({ data: { data: { providers: ["openai"], models: {} } } });
        await Promise.resolve();
      });

      // No assertion needed beyond "did not throw" — state after unmount is
      // inaccessible via `result.current` updates, this exercises the aborted
      // branches in the load() callback and cleanup in useEffect.
      expect(mockGet).toHaveBeenCalled();
    });

    it("reload() re-triggers the fetch", async () => {
      mockGet.mockResolvedValue({ data: { data: { providers: [], models: {} } } });
      const { result } = renderHook(() => useGatewayModels());
      await waitFor(() => expect(result.current.loading).toBe(false));

      mockGet.mockClear();
      await act(async () => {
        await result.current.reload();
      });
      expect(mockGet).toHaveBeenCalledWith(
        "/ai-gateway/providers",
        expect.objectContaining({ signal: undefined }),
      );
    });

    it("handles a response with no data gracefully", async () => {
      mockGet.mockResolvedValue({ data: {} });
      const { result } = renderHook(() => useGatewayModels());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.providers).toEqual(["custom_openai"]);
      expect(result.current.error).toBeNull();
    });
  });

  describe("gatewayProviderId", () => {
    it.each([
      "vertex_ai",
      "vertex_ai-language-models",
      "vertex_ai-anthropic_models",
      "vertex_ai-embedding-models",
    ])("maps the catalog group %s to the Vertex AI provider", (group) => {
      expect(gatewayProviderId(group)).toBe("vertex_ai");
    });

    it.each(["openai", "gemini", "vertex_ai_beta", ""])("keeps %j as it is", (provider) => {
      expect(gatewayProviderId(provider)).toBe(provider);
    });
  });

  describe("endpointModelValue", () => {
    it("adds the provider prefix when the catalog id has none", () => {
      expect(endpointModelValue("openai", "gpt-4o")).toBe("openai/gpt-4o");
    });

    it("keeps a prefix the catalog id already has", () => {
      expect(endpointModelValue("gemini", "gemini/gemini-2.5-flash")).toBe(
        "gemini/gemini-2.5-flash",
      );
    });
  });

  describe("slugify", () => {
    it("lowercases and replaces non-alphanumeric runs with a single dash", () => {
      expect(slugify("My Cool Prompt!!")).toBe("my-cool-prompt");
    });

    it("strips leading and trailing dashes", () => {
      expect(slugify("--Hello World--")).toBe("hello-world");
    });

    it("collapses multiple separators", () => {
      expect(slugify("a___b   c")).toBe("a-b-c");
    });

    it("handles an already-slugified string", () => {
      expect(slugify("already-a-slug")).toBe("already-a-slug");
    });
  });

  describe("extractVars", () => {
    it("extracts unique {{var}} tokens across messages", () => {
      const vars = extractVars([
        { content: "Hello {{name}}, your order {{orderId}} shipped." },
        { content: "Reminder for {{name}}." },
      ]);
      expect(vars).toEqual(["name", "orderId"]);
    });

    it("returns an empty array when no variables are present", () => {
      expect(extractVars([{ content: "no variables here" }])).toEqual([]);
    });
  });

  describe("extractPromptRefs", () => {
    it("extracts unique @prompt:slug references", () => {
      const refs = extractPromptRefs([
        { content: "Use @prompt:greeting and @prompt:signature." },
        { content: "Also @prompt:greeting again." },
      ]);
      expect(refs).toEqual(["greeting", "signature"]);
    });

    it("returns an empty array when there are no references", () => {
      expect(extractPromptRefs([{ content: "nothing to see here" }])).toEqual([]);
    });
  });

  describe("resolveMessageVariables", () => {
    it("replaces variables with provided values", () => {
      const resolved = resolveMessageVariables(
        [{ role: "user", content: "Hi {{name}}, welcome to {{place}}." }],
        { name: "Ada", place: "VerifyWise" },
      );
      expect(resolved[0].content).toBe("Hi Ada, welcome to VerifyWise.");
    });

    it("leaves unresolved variables as-is when no value is provided", () => {
      const resolved = resolveMessageVariables([{ role: "user", content: "Hi {{name}}." }], {});
      expect(resolved[0].content).toBe("Hi {{name}}.");
    });

    it("does not mutate the original messages array", () => {
      const original = [{ role: "user", content: "Hi {{name}}." }];
      const resolved = resolveMessageVariables(original, { name: "Ada" });
      expect(original[0].content).toBe("Hi {{name}}.");
      expect(resolved[0].content).toBe("Hi Ada.");
    });
  });

  describe("getLabelVariant", () => {
    it("returns 'success' for production", () => {
      expect(getLabelVariant("production")).toBe("success");
    });

    it("returns 'warning' for staging", () => {
      expect(getLabelVariant("staging")).toBe("warning");
    });

    it("returns 'info' for any other label", () => {
      expect(getLabelVariant("development")).toBe("info");
      expect(getLabelVariant("")).toBe("info");
    });
  });

  describe("GATEWAY_URL", () => {
    it("is a non-empty string", () => {
      expect(typeof GATEWAY_URL).toBe("string");
      expect(GATEWAY_URL.length).toBeGreaterThan(0);
    });
  });

  describe("resolveGatewayUrl", () => {
    it("keeps the page origin's port in deployments", () => {
      expect(resolveGatewayUrl({}, "https://vw.example.com:8443")).toBe(
        "https://vw.example.com:8443",
      );
      expect(resolveGatewayUrl({}, "https://app.verifywise.ai")).toBe("https://app.verifywise.ai");
    });

    it("uses VITE_APP_API_URL without its /api suffix", () => {
      expect(
        resolveGatewayUrl(
          { VITE_APP_API_URL: "http://localhost:3000/api/" },
          "http://localhost:5173",
        ),
      ).toBe("http://localhost:3000");
    });

    it("uses VITE_APP_API_BASE_URL, as local development sets it", () => {
      expect(
        resolveGatewayUrl(
          { VITE_APP_API_BASE_URL: "http://localhost:3000/" },
          "http://localhost:5173",
        ),
      ).toBe("http://localhost:3000");
    });

    it("treats an empty VITE_APP_API_BASE_URL as same origin", () => {
      expect(resolveGatewayUrl({ VITE_APP_API_BASE_URL: "" }, "https://vw.example.com")).toBe(
        "https://vw.example.com",
      );
    });

    it("falls back to a placeholder without a browser origin", () => {
      expect(resolveGatewayUrl({}, undefined)).toBe("https://your-verifywise-host");
    });
  });

  describe("streamPromptTest", () => {
    const encoder = new TextEncoder();

    function makeReader(chunks: string[]) {
      let i = 0;
      return {
        read: vi.fn(async () => {
          if (i < chunks.length) {
            const value = encoder.encode(chunks[i]);
            i += 1;
            return { done: false, value };
          }
          return { done: true, value: undefined };
        }),
        releaseLock: vi.fn(),
      };
    }

    let originalFetch: typeof global.fetch;

    beforeEach(() => {
      originalFetch = global.fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it("accumulates streamed delta content and reports usage/cost", async () => {
      const reader = makeReader([
        `data: ${JSON.stringify({ choices: [{ delta: { content: "Hel" } }] })}\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n` +
          `data: ${JSON.stringify({ usage: { total_tokens: 42 }, cost_usd: 0.002 })}\n` +
          `data: [DONE]\n`,
      ]);

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: { getReader: () => reader },
      }) as any;

      const onDelta = vi.fn();
      const result = await streamPromptTest({
        endpointSlug: "my-endpoint",
        messages: [{ role: "user", content: "hi" }],
        onDelta,
      });

      expect(result.content).toBe("Hello");
      expect(result.tokens).toBe(42);
      expect(result.cost).toBe(0.002);
      expect(onDelta).toHaveBeenCalledWith("Hel");
      expect(onDelta).toHaveBeenCalledWith("Hello");
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/ai-gateway/prompts/test",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        }),
      );
    });

    it("skips unparseable SSE chunks without throwing", async () => {
      const reader = makeReader([
        `data: not-json\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n`,
      ]);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: { getReader: () => reader },
      }) as any;

      const result = await streamPromptTest({
        endpointSlug: "e",
        messages: [],
        onDelta: vi.fn(),
      });
      expect(result.content).toBe("ok");
    });

    it("returns an error result when the response is not ok", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        text: async () => "Bad request",
      }) as any;

      const onDelta = vi.fn();
      const result = await streamPromptTest({
        endpointSlug: "e",
        messages: [],
        onDelta,
      });
      expect(onDelta).toHaveBeenCalledWith("Error: Bad request");
      expect(result.content).toBe("Error: Bad request");
      expect(result.tokens).toBe(0);
      expect(result.cost).toBe(0);
    });

    it("returns empty content when the response has no readable body", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: null,
      }) as any;

      const result = await streamPromptTest({
        endpointSlug: "e",
        messages: [],
        onDelta: vi.fn(),
      });
      expect(result.content).toBe("");
    });

    it("falls back to a 'no response' message when the stream ends with no content", async () => {
      const reader = makeReader([]);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: { getReader: () => reader },
      }) as any;

      const onDelta = vi.fn();
      const result = await streamPromptTest({ endpointSlug: "e", messages: [], onDelta });
      expect(result.content).toBe(
        "No response received from the model. Check that the endpoint has a valid API key configured.",
      );
      expect(onDelta).toHaveBeenCalledWith(result.content);
    });

    it("surfaces a chunk-level error when the stream ends with no content", async () => {
      const reader = makeReader([`data: ${JSON.stringify({ error: "guardrail blocked" })}\n`]);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: { getReader: () => reader },
      }) as any;

      const onDelta = vi.fn();
      const result = await streamPromptTest({ endpointSlug: "e", messages: [], onDelta });
      expect(result.content).toBe("guardrail blocked");
      expect(onDelta).toHaveBeenCalledWith("guardrail blocked");
    });

    it("shows a refusal as the gateway words it, not its JSON", async () => {
      const refusal = "Response blocked by guardrail: pii: EMAIL_ADDRESS detected";
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ detail: refusal }),
      }) as any;

      const onDelta = vi.fn();
      const result = await streamPromptTest({ endpointSlug: "e", messages: [], onDelta });
      expect(result.content).toBe(refusal);
      expect(onDelta).toHaveBeenCalledWith(refusal);
    });

    it("keeps the body of a failure that is not a refusal", async () => {
      const body = JSON.stringify({ detail: "upstream" });
      global.fetch = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 502, text: async () => body }) as any;

      const result = await streamPromptTest({ endpointSlug: "e", messages: [], onDelta: vi.fn() });
      expect(result.content).toBe(`Error: ${body}`);
    });

    it("reads an event that arrives in several pieces", async () => {
      const event = `: checking\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: "Grüße" } }] })}\n\n`;
      const bytes = encoder.encode(event);
      const pieces = Array.from(bytes, (byte) => new Uint8Array([byte]));
      const reader = {
        read: vi.fn(async () => ({ done: pieces.length === 0, value: pieces.shift() })),
        releaseLock: vi.fn(),
      };
      global.fetch = vi
        .fn()
        .mockResolvedValue({ ok: true, body: { getReader: () => reader } }) as any;

      const result = await streamPromptTest({ endpointSlug: "e", messages: [], onDelta: vi.fn() });
      expect(result.content).toBe("Grüße");
    });

    it("releases the reader lock even if reading fails midway", async () => {
      const reader = {
        read: vi.fn().mockRejectedValue(new Error("stream broke")),
        releaseLock: vi.fn(),
      };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: { getReader: () => reader },
      }) as any;

      await expect(
        streamPromptTest({ endpointSlug: "e", messages: [], onDelta: vi.fn() }),
      ).rejects.toThrow("stream broke");
      expect(reader.releaseLock).toHaveBeenCalled();
    });
  });

  describe("formatMcpStatus", () => {
    it("turns every underscore into a space", () => {
      expect(formatMcpStatus("approval_required")).toBe("approval required");
      expect(formatMcpStatus("a_b_c")).toBe("a b c");
      expect(formatMcpStatus("blocked")).toBe("blocked");
    });

    it("labels the approval decision statuses", () => {
      expect(formatMcpStatus("approval_approved")).toBe("Approved by reviewer");
      expect(formatMcpStatus("approval_denied")).toBe("Denied by reviewer");
    });

    it("labels the tool definition statuses", () => {
      expect(formatMcpStatus("tool_new")).toBe("New tool");
      expect(formatMcpStatus("tool_changed")).toBe("Tool changed");
      expect(formatMcpStatus("tool_restored")).toBe("Tool restored");
      expect(formatMcpStatus("tool_approved")).toBe("Tool approved");
      expect(formatMcpStatus("tool_rejected")).toBe("Tool rejected");
      expect(formatMcpStatus("tool_removed")).toBe("Tool removed");
    });

    it("tells tool definition rows from tool calls and approval decisions", () => {
      for (const status of [
        "tool_new",
        "tool_changed",
        "tool_restored",
        "tool_approved",
        "tool_rejected",
        "tool_removed",
      ]) {
        expect(isToolDefinitionStatus(status)).toBe(true);
      }
      for (const status of ["success", "blocked", "approval_approved", "would_block"]) {
        expect(isToolDefinitionStatus(status)).toBe(false);
      }
    });

    it("labels the monitor only statuses and event types", () => {
      expect(formatMcpEventType("would_block")).toBe("Would block");
      expect(formatMcpEventType("would_need_approval")).toBe("Would need approval");
      expect(formatMcpEventType("received")).toBe("received");
      expect(formatMcpStatus("would_block")).toBe("Would block");
      expect(formatMcpStatus("would_need_approval")).toBe("Would need approval");
    });
  });

  describe("MCP_STATUS_COLORS", () => {
    it("colours the tool definition statuses by what they ask for", () => {
      const colors = MCP_STATUS_COLORS;
      expect(colors.tool_new).toEqual(colors.pending);
      expect(colors.tool_changed).toEqual(colors.pending);
      expect(colors.tool_removed).toEqual(colors.pending);
      expect(colors.tool_rejected).toEqual(colors.denied);
      expect(colors.tool_approved).toEqual(colors.success);
      expect(colors.tool_restored).toEqual(colors.success);
    });

    it("gives the monitor only statuses their own colours, distinct from blocked and denied", () => {
      const { would_block, would_need_approval, blocked, denied, approval_required } =
        MCP_STATUS_COLORS;
      expect(would_block).toBeDefined();
      expect(would_need_approval).toBeDefined();
      for (const other of [blocked, denied, approval_required]) {
        expect(would_block.bg).not.toBe(other.bg);
        expect(would_need_approval.bg).not.toBe(other.bg);
      }
    });
  });

  describe("describeMcpDecision", () => {
    it("names the rule for monitor only rows", () => {
      expect(describeMcpDecision("would_block", "No emails")).toEqual({
        heading: "Monitor only",
        template: "Would have been blocked by {rule}",
        values: { rule: "No emails" },
      });
      expect(describeMcpDecision("would_need_approval", "Approve rm")?.template).toBe(
        "Would have needed approval: {rule}",
      );
    });

    it("names the tool roles and the schema as the source of a would-block", () => {
      expect(describeMcpDecision("would_block", null, "tool_role")?.template).toBe(
        "Would have been blocked by this key's tool roles",
      );
      expect(describeMcpDecision("would_block", null, "schema")?.template).toBe(
        "Would have been blocked: arguments did not match the tool's schema",
      );
    });

    it("names an unapproved tool definition as the source of a would-block", () => {
      expect(describeMcpDecision("would_block", null, "tool_definition")).toEqual({
        heading: "Monitor only",
        template: "Would have been blocked: tool definition not approved",
        values: {},
      });
    });

    it("names the tool list only when the outcome came from a tool list check", () => {
      expect(describeMcpDecision("would_block", null, "tool_acl")?.template).toBe(
        "Would have been blocked by this key's tool list",
      );
      expect(
        describeMcpDecision("would_need_approval", undefined, "tool_requires_approval")?.template,
      ).toBe("Would have needed approval (tool requires approval)");
    });

    it("never claims a tool list without a tool list source", () => {
      expect(describeMcpDecision("would_block", null)?.template).toBe(
        "Would have been blocked by a guardrail",
      );
      expect(describeMcpDecision("would_block", null, "guardrail")?.template).toBe(
        "Would have been blocked by a guardrail",
      );
      expect(describeMcpDecision("would_need_approval", null)?.template).toBe(
        "Would have needed approval",
      );
      expect(describeMcpDecision("would_need_approval", null, "approval_rule")?.template).toBe(
        "Would have needed approval",
      );
    });

    it("prefers the rule name when there is one", () => {
      expect(describeMcpDecision("would_block", "No emails", "guardrail")?.values).toEqual({
        rule: "No emails",
      });
    });

    it("keeps the existing labels for enforced rows", () => {
      expect(describeMcpDecision("blocked", "No emails")?.heading).toBe("Blocked by rule");
      expect(describeMcpDecision("approval_required", "Approve rm")?.heading).toBe(
        "Approval required by rule",
      );
      expect(describeMcpDecision("success", null)).toBeNull();
    });
  });
});
