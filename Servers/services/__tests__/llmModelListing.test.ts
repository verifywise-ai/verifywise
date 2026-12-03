import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../utils/safeOutboundUrl", () => ({ safeFetch: jest.fn() }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn() },
}));

import { listModelsForKey, MAX_MODEL_PAGES } from "../llmModelListing";
import { safeFetch } from "../../utils/safeOutboundUrl";
import { getProviderSpec, isChatModelId, LLMProvider } from "../../advisor/llmProviders";

const mockFetch = safeFetch as unknown as jest.Mock<any>;

// A real Response, so the capped body reader runs as in production.
const reply = (status: number, body: unknown = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

const sentUrl = (call = 0): string => mockFetch.mock.calls[call][0] as string;
const sentHeaders = (call = 0): Headers =>
  (mockFetch.mock.calls[call][1] as RequestInit).headers as Headers;

/** The stored row: url is the registry default (auto-filled on save). */
const keyFor = (name: LLMProvider, extra: Record<string, unknown> = {}) => ({
  name,
  key: "k",
  url: getProviderSpec(name)!.defaultUrl,
  ...extra,
});

const bearer: [string, string][] = [["authorization", "Bearer k"]];

interface Row {
  provider: LLMProvider;
  extra?: Record<string, unknown>;
  url: string;
  headers: [string, string][];
  body: unknown;
  models: { id: string; name: string }[];
  defaultModel: string | null;
}

const rows: Row[] = [
  {
    provider: "Anthropic",
    url: "https://api.anthropic.com/v1/models?limit=1000",
    headers: [
      ["x-api-key", "k"],
      ["anthropic-version", "2023-06-01"],
    ],
    body: {
      data: [
        { id: "claude-opus-4-1", display_name: "Claude Opus 4.1" },
        { id: "claude-sonnet-4-20250514", display_name: "Claude Sonnet 4" },
      ],
      has_more: false,
      last_id: "claude-sonnet-4-20250514",
    },
    models: [
      { id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4" },
      { id: "claude-opus-4-1", name: "Claude Opus 4.1" },
    ],
    defaultModel: "claude-sonnet-4-20250514",
  },
  {
    provider: "OpenAI",
    url: "https://api.openai.com/v1/models",
    headers: bearer,
    body: {
      data: [
        { id: "gpt-4o-mini" },
        { id: "text-embedding-3-small" },
        { id: "whisper-1" },
        { id: "gpt-4.1" },
        { id: "dall-e-3" },
        { id: "omni-moderation-latest" },
        { id: "gpt-4o-realtime-preview" },
        { id: "tts-1" },
        { id: "gpt-image-1" },
      ],
    },
    models: [
      { id: "gpt-4o-mini", name: "gpt-4o-mini" },
      { id: "gpt-4.1", name: "gpt-4.1" },
    ],
    defaultModel: "gpt-4o-mini",
  },
  {
    provider: "OpenRouter",
    url: "https://openrouter.ai/api/v1/models",
    headers: bearer,
    body: {
      data: [
        {
          id: "openai/gpt-4o",
          name: "OpenAI: GPT-4o",
          architecture: { output_modalities: ["text"] },
        },
        { id: "x/painter", name: "Painter", architecture: { output_modalities: ["image"] } },
        { id: "y/plain", name: "No architecture" },
        {
          id: "z/text-embedding",
          name: "Embedder",
          architecture: { output_modalities: ["text"] },
        },
      ],
    },
    models: [
      { id: "y/plain", name: "No architecture" },
      { id: "openai/gpt-4o", name: "OpenAI: GPT-4o" },
    ],
    defaultModel: "gpt-4o-mini",
  },
  {
    provider: "Custom",
    extra: { url: "https://gw.example/v1/" },
    url: "https://gw.example/v1/models",
    headers: bearer,
    body: { data: [{ id: "llama3:latest" }, { id: "nomic-embed-text" }] },
    models: [{ id: "llama3:latest", name: "llama3:latest" }],
    defaultModel: null,
  },
  {
    provider: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    headers: [["x-goog-api-key", "k"]],
    body: {
      models: [
        {
          name: "models/gemini-3.1-pro-preview",
          displayName: "Gemini 3.1 Pro Preview",
          supportedGenerationMethods: ["generateContent", "countTokens"],
        },
        {
          name: "models/text-embedding-004",
          displayName: "Text Embedding 004",
          supportedGenerationMethods: ["embedContent"],
        },
        {
          name: "models/gemini-3.8-flash",
          displayName: "Gemini 3.8 Flash",
          supportedGenerationMethods: ["generateContent"],
        },
      ],
    },
    models: [
      { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
      { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview" },
    ],
    defaultModel: "gemini-3.8-flash",
  },
  {
    provider: "Cohere",
    url: "https://api.cohere.com/v1/models?page_size=1000&endpoint=chat",
    headers: bearer,
    body: {
      models: [
        { name: "command-a-03-2025", endpoints: ["chat", "generate"] },
        { name: "embed-v4.0", endpoints: ["embed"] },
        { name: "command-r7b-12-2024", endpoints: ["chat"] },
      ],
    },
    models: [
      { id: "command-a-03-2025", name: "command-a-03-2025" },
      { id: "command-r7b-12-2024", name: "command-r7b-12-2024" },
    ],
    defaultModel: "command-a-03-2025",
  },
  {
    provider: "Together",
    url: "https://api.together.xyz/v1/models",
    headers: bearer,
    body: [
      { id: "meta-llama/Llama-4", display_name: "Llama 4", type: "chat" },
      { id: "BAAI/bge-large", display_name: "BGE large", type: "embedding" },
      { id: "Qwen/Qwen3.6-Plus", display_name: "Qwen3.6 Plus", type: "chat" },
    ],
    models: [
      { id: "Qwen/Qwen3.6-Plus", name: "Qwen3.6 Plus" },
      { id: "meta-llama/Llama-4", name: "Llama 4" },
    ],
    defaultModel: "Qwen/Qwen3.6-Plus",
  },
  ...(
    [
      ["Mistral", "https://api.mistral.ai/v1/models"],
      ["xAI", "https://api.x.ai/v1/models"],
      ["Groq", "https://api.groq.com/openai/v1/models"],
      ["DeepSeek", "https://api.deepseek.com/models"],
      ["Fireworks", "https://api.fireworks.ai/inference/v1/models"],
    ] as [LLMProvider, string][]
  ).map(([provider, url]): Row => ({
    provider,
    url,
    headers: bearer,
    body: { data: [{ id: "b-chat" }, { id: "a-embed-large" }, { id: "A-chat" }] },
    models: [
      { id: "A-chat", name: "A-chat" },
      { id: "b-chat", name: "b-chat" },
    ],
    defaultModel: getProviderSpec(provider)!.defaultModel,
  })),
];

describe("listModelsForKey", () => {
  beforeEach(() => jest.clearAllMocks());

  it("covers every provider", () => {
    expect(new Set(rows.map((r) => r.provider)).size).toBe(12);
  });

  it.each(rows.map((r) => [r.provider, r] as const))(
    "%s: lists its chat models",
    async (_name, row) => {
      mockFetch.mockResolvedValue(reply(200, row.body));
      await expect(listModelsForKey(keyFor(row.provider, row.extra))).resolves.toEqual({
        ok: true,
        models: row.models,
        defaultModel: row.defaultModel,
        complete: true,
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(sentUrl()).toBe(row.url);
      for (const [name, value] of row.headers) expect(sentHeaders().get(name)).toBe(value);
    },
  );

  it("uses the registry default URL when the key has none stored", async () => {
    mockFetch.mockResolvedValue(reply(200, { data: [] }));
    await listModelsForKey({ name: "Fireworks", key: "k", url: null });
    expect(sentUrl()).toBe("https://api.fireworks.ai/inference/v1/models");
  });

  it("returns an empty list when no chat model is left", async () => {
    mockFetch.mockResolvedValue(reply(200, { data: [{ id: "text-embedding-3-large" }] }));
    await expect(listModelsForKey(keyFor("OpenAI"))).resolves.toEqual({
      ok: true,
      models: [],
      defaultModel: "gpt-4o-mini",
      complete: true,
    });
  });

  it("sends the key's custom headers, which override the auth header", async () => {
    mockFetch.mockResolvedValue(reply(200, { data: [] }));
    await listModelsForKey(
      keyFor("Custom", {
        url: "https://gw.example/v1",
        custom_headers: { authorization: "Bearer other", "x-team": "t1" },
      }),
    );
    expect(sentHeaders().get("authorization")).toBe("Bearer other");
    expect(sentHeaders().get("x-team")).toBe("t1");
  });

  it("Gemini: drops TTS and image models marked generateContent", async () => {
    const gen = ["generateContent"];
    mockFetch.mockResolvedValue(
      reply(200, {
        models: [
          {
            name: "models/gemini-3.8-flash",
            displayName: "Gemini 3.8 Flash",
            supportedGenerationMethods: gen,
          },
          {
            name: "models/gemini-2.5-flash-preview-tts",
            displayName: "TTS",
            supportedGenerationMethods: gen,
          },
          {
            name: "models/gemini-2.5-flash-image",
            displayName: "Image",
            supportedGenerationMethods: gen,
          },
        ],
      }),
    );
    const result = await listModelsForKey(keyFor("Gemini"));
    expect(result.ok && result.models).toEqual([
      { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
    ]);
  });

  it("Together: drops a chat-typed guard model", async () => {
    mockFetch.mockResolvedValue(
      reply(200, [
        { id: "Qwen/Qwen3.6-Plus", display_name: "Qwen3.6 Plus", type: "chat" },
        { id: "meta-llama/Llama-Guard-4-12B", display_name: "Llama Guard 4", type: "chat" },
      ]),
    );
    const result = await listModelsForKey(keyFor("Together"));
    expect(result.ok && result.models).toEqual([{ id: "Qwen/Qwen3.6-Plus", name: "Qwen3.6 Plus" }]);
  });

  it("Cohere: applies the name rules on top of the chat endpoint", async () => {
    mockFetch.mockResolvedValue(
      reply(200, {
        models: [
          { name: "command-a-03-2025", endpoints: ["chat"] },
          { name: "command-a-vision-image", endpoints: ["chat"] },
        ],
      }),
    );
    const result = await listModelsForKey(keyFor("Cohere"));
    expect(result.ok && result.models.map((m) => m.id)).toEqual(["command-a-03-2025"]);
  });

  it.each([
    ["Custom", { url: "https://gw.example/v1" }],
    ["OpenAI", {}],
  ] as [LLMProvider, Record<string, unknown>][])(
    "%s: keeps models/ ids as listed",
    async (provider, extra) => {
      mockFetch.mockResolvedValue(reply(200, { data: [{ id: "models/x" }] }));
      const result = await listModelsForKey(keyFor(provider, extra));
      expect(result.ok && result.models).toEqual([{ id: "models/x", name: "models/x" }]);
    },
  );

  describe("pagination", () => {
    it("Anthropic: follows has_more with after_id and merges the pages", async () => {
      mockFetch
        .mockResolvedValueOnce(
          reply(200, {
            data: [{ id: "claude-b", display_name: "Claude B" }],
            has_more: true,
            last_id: "claude-b",
          }),
        )
        .mockResolvedValueOnce(
          reply(200, {
            data: [{ id: "claude-a", display_name: "Claude A" }],
            has_more: false,
            last_id: "claude-a",
          }),
        );
      await expect(listModelsForKey(keyFor("Anthropic"))).resolves.toEqual({
        ok: true,
        models: [
          { id: "claude-a", name: "Claude A" },
          { id: "claude-b", name: "Claude B" },
        ],
        defaultModel: "claude-sonnet-4-20250514",
        complete: true,
      });
      expect(sentUrl(1)).toBe("https://api.anthropic.com/v1/models?limit=1000&after_id=claude-b");
      expect(sentHeaders(1).get("x-api-key")).toBe("k");
    });

    it("Gemini: follows nextPageToken with pageToken and merges the pages", async () => {
      mockFetch
        .mockResolvedValueOnce(
          reply(200, {
            models: [
              {
                name: "models/gemini-b",
                displayName: "Gemini B",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
            nextPageToken: "tok/2",
          }),
        )
        .mockResolvedValueOnce(
          reply(200, {
            models: [
              {
                name: "models/gemini-a",
                displayName: "Gemini A",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          }),
        );
      const result = await listModelsForKey(keyFor("Gemini"));
      expect(result).toEqual({
        ok: true,
        models: [
          { id: "gemini-a", name: "Gemini A" },
          { id: "gemini-b", name: "Gemini B" },
        ],
        defaultModel: "gemini-3.8-flash",
        complete: true,
      });
      expect(sentUrl(1)).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=tok%2F2",
      );
    });

    it("Cohere: follows next_page_token with page_token", async () => {
      mockFetch
        .mockResolvedValueOnce(
          reply(200, { models: [{ name: "c-1", endpoints: ["chat"] }], next_page_token: "p2" }),
        )
        .mockResolvedValueOnce(
          reply(200, { models: [{ name: "c-2", endpoints: ["chat"] }], next_page_token: "" }),
        );
      const result = await listModelsForKey(keyFor("Cohere"));
      expect(result).toMatchObject({ ok: true, complete: true });
      expect(sentUrl(1)).toBe(
        "https://api.cohere.com/v1/models?page_size=1000&endpoint=chat&page_token=p2",
      );
    });

    it(`stops after ${MAX_MODEL_PAGES} pages and reports the list incomplete`, async () => {
      let page = 0;
      mockFetch.mockImplementation(async () => {
        page += 1;
        return reply(200, {
          models: [
            {
              name: `models/gemini-${page}`,
              displayName: `Gemini ${page}`,
              supportedGenerationMethods: ["generateContent"],
            },
          ],
          nextPageToken: `t${page}`,
        });
      });
      const result = await listModelsForKey(keyFor("Gemini"));
      expect(mockFetch).toHaveBeenCalledTimes(MAX_MODEL_PAGES);
      expect(result).toMatchObject({ ok: true, complete: false });
      expect(result.ok && result.models).toHaveLength(MAX_MODEL_PAGES);
    });

    it("keeps the pages read when a later page fails, as incomplete", async () => {
      mockFetch
        .mockResolvedValueOnce(
          reply(200, {
            data: [{ id: "claude-b", display_name: "Claude B" }],
            has_more: true,
            last_id: "claude-b",
          }),
        )
        .mockResolvedValueOnce(reply(500));
      await expect(listModelsForKey(keyFor("Anthropic"))).resolves.toEqual({
        ok: true,
        models: [{ id: "claude-b", name: "Claude B" }],
        defaultModel: "claude-sonnet-4-20250514",
        complete: false,
      });
    });

    it("drops an id repeated across pages", async () => {
      mockFetch
        .mockResolvedValueOnce(
          reply(200, { data: [{ id: "m", display_name: "M" }], has_more: true, last_id: "m" }),
        )
        .mockResolvedValueOnce(
          reply(200, { data: [{ id: "m", display_name: "M" }], has_more: false }),
        );
      const result = await listModelsForKey(keyFor("Anthropic"));
      expect(result.ok && result.models).toEqual([{ id: "m", name: "M" }]);
    });
  });

  describe("errors", () => {
    it("reports 401 as invalid_key", async () => {
      mockFetch.mockResolvedValue(reply(401, { error: { message: "Invalid API Key" } }));
      await expect(listModelsForKey(keyFor("Groq"))).resolves.toEqual({
        ok: false,
        code: "invalid_key",
      });
    });

    it("reports a Gemini 400 API_KEY_INVALID as invalid_key", async () => {
      mockFetch.mockResolvedValue(
        reply(
          400,
          '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}',
        ),
      );
      await expect(listModelsForKey(keyFor("Gemini"))).resolves.toEqual({
        ok: false,
        code: "invalid_key",
      });
    });

    it("reports a 403 for a key that may not list models as unreachable", async () => {
      mockFetch.mockResolvedValue(
        reply(403, { error: { message: "Missing scopes: api.model.read" } }),
      );
      await expect(listModelsForKey(keyFor("OpenAI"))).resolves.toEqual({
        ok: false,
        code: "unreachable",
      });
    });

    it.each([
      ["500", () => mockFetch.mockResolvedValue(reply(500))],
      ["429", () => mockFetch.mockResolvedValue(reply(429))],
      [
        "a network error",
        () =>
          mockFetch.mockRejectedValue(
            Object.assign(new Error("aborted"), { name: "TimeoutError" }),
          ),
      ],
      ["a 2xx that is not JSON", () => mockFetch.mockResolvedValue(reply(200, "not json"))],
      ["a 2xx that is not a list", () => mockFetch.mockResolvedValue(reply(200, { ok: 1 }))],
    ])("reports %s as unreachable", async (_label, arrange) => {
      arrange();
      await expect(listModelsForKey(keyFor("Mistral"))).resolves.toEqual({
        ok: false,
        code: "unreachable",
      });
    });

    it("reports a Custom key without a URL as unreachable, without a request", async () => {
      await expect(listModelsForKey({ name: "Custom", key: "k", url: null })).resolves.toEqual({
        ok: false,
        code: "unreachable",
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("reports a key with characters no key has as invalid_key, without a request", async () => {
      await expect(listModelsForKey(keyFor("OpenAI", { key: "sk-“abc”" }))).resolves.toEqual({
        ok: false,
        code: "invalid_key",
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("reports an unknown provider as unreachable", async () => {
      await expect(
        listModelsForKey({ name: "Nope" as LLMProvider, key: "k", url: "https://x.example" }),
      ).resolves.toEqual({ ok: false, code: "unreachable" });
    });

    it("never logs the key or the custom headers", async () => {
      const logger = (await import("../../utils/logger/fileLogger")).default as unknown as {
        debug: jest.Mock;
      };
      mockFetch.mockResolvedValue(reply(401));
      await listModelsForKey(
        keyFor("xAI", { key: "secret-key-123", custom_headers: { "x-h": "secret-header" } }),
      );
      const logged = JSON.stringify(logger.debug.mock.calls);
      expect(logged).not.toContain("secret-key-123");
      expect(logged).not.toContain("secret-header");
    });
  });
});

describe("isChatModelId", () => {
  it.each([
    "text-embedding-3-small",
    "whisper-1",
    "tts-1-hd",
    "gpt-4o-mini-tts",
    "gpt-4o-transcribe",
    "dall-e-3",
    "gpt-image-1",
    "imagen-4.0",
    "omni-moderation-latest",
    "rerank-v3.5",
    "llama-guard-4-12b",
    "gpt-4o-realtime-preview",
    "veo-3",
    "lyria-2",
    "mistral-ocr-latest",
    "gpt-4o-audio-preview",
    "playai-speech",
    "EMBED-V4",
  ])("excludes %s", (id) => expect(isChatModelId(id)).toBe(false));

  it.each(["gpt-4o-mini", "claude-sonnet-4-20250514", "mistral-large-latest", "grok-4.7"])(
    "keeps %s",
    (id) => expect(isChatModelId(id)).toBe(true),
  );
});
