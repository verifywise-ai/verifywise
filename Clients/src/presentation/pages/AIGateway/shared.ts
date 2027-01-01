import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useTheme } from "@mui/material";
import { PROVIDER_ICONS } from "../../components/ProviderIcons";
import { apiServices } from "../../../infrastructure/api/networkServices";
import { getCsrfHeaders } from "../../../infrastructure/api/csrf";
import CustomException from "../../../infrastructure/exceptions/customException";
import { getGatewayErrorDetail } from "../../../application/utils/apiErrorReason";
import palette from "../../themes/palette";
import { palette as vwPalette } from "../../themes/palette";

export const sectionTitleSx = { fontWeight: 600, fontSize: 16 };

/** Section label inside the agent-control drawers. */
export const drawerLabelSx = {
  fontSize: 11,
  fontWeight: 600,
  color: palette.text.tertiary,
  letterSpacing: "0.5px",
  mb: "6px",
};

/** Guardrail action colors — blocked (red) and masked (amber) */
export const GUARDRAIL_ACTION_COLORS = {
  blocked: vwPalette.riskMark.critical,
  masked: vwPalette.riskMark.medium,
} as const;

/** Format entity_type from DB snake_case to human-readable */
export const formatEntityType = (t?: string | null) => (t || "Unknown").replace(/_/g, " ");

/** MCP status chip colors — reused across Audit Log, Approvals, and other MCP pages */
export const MCP_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  success: { bg: vwPalette.status.success.bg, text: vwPalette.status.success.text },
  approved: { bg: vwPalette.status.success.bg, text: vwPalette.status.success.text },
  error: { bg: vwPalette.status.error.bg, text: vwPalette.status.error.text },
  denied: { bg: vwPalette.status.error.bg, text: vwPalette.status.error.text },
  blocked: { bg: vwPalette.accent.orange.bg, text: vwPalette.status.warning.text },
  pending: { bg: vwPalette.status.warning.bg, text: vwPalette.status.warning.text },
  rate_limited: { bg: vwPalette.status.warning.bg, text: vwPalette.status.warning.text },
  approval_required: { bg: vwPalette.accent.purple.bg, text: vwPalette.accent.purple.text },
  // A person's decision on a held action, logged when they approve or deny it.
  approval_approved: { bg: vwPalette.status.success.bg, text: vwPalette.status.success.text },
  approval_denied: { bg: vwPalette.status.error.bg, text: vwPalette.status.error.text },
  // A tool's definition: what a check found, and what an Admin decided.
  tool_new: { bg: vwPalette.status.warning.bg, text: vwPalette.status.warning.text },
  tool_changed: { bg: vwPalette.status.warning.bg, text: vwPalette.status.warning.text },
  tool_restored: { bg: vwPalette.status.success.bg, text: vwPalette.status.success.text },
  tool_approved: { bg: vwPalette.status.success.bg, text: vwPalette.status.success.text },
  tool_rejected: { bg: vwPalette.status.error.bg, text: vwPalette.status.error.text },
  tool_removed: { bg: vwPalette.status.warning.bg, text: vwPalette.status.warning.text },
  // Monitor-only keys: the call went through, so these use softer tones than
  // the blocked / denied / approval colours above.
  would_block: { bg: palette.status.warning.bg, text: palette.status.warning.text },
  would_need_approval: { bg: palette.status.default.bg, text: palette.status.default.text },
} as const;

export const MCP_STATUS_FALLBACK = {
  bg: vwPalette.background.hover,
  text: vwPalette.text.secondary,
} as const;

const MCP_STATUS_LABELS: Record<string, string> = {
  would_block: "Would block",
  would_need_approval: "Would need approval",
  approval_approved: "Approved by reviewer",
  approval_denied: "Denied by reviewer",
  tool_new: "New tool",
  tool_changed: "Tool changed",
  tool_restored: "Tool restored",
  tool_approved: "Tool approved",
  tool_rejected: "Tool rejected",
  tool_removed: "Tool removed",
};

const TOOL_DEFINITION_STATUSES = new Set([
  "tool_new",
  "tool_changed",
  "tool_restored",
  "tool_approved",
  "tool_rejected",
  "tool_removed",
]);

/**
 * Whether a log row is about a tool's definition. Such a row is not a tool
 * call: it has no agent key, arguments or result, only a summary.
 */
export const isToolDefinitionStatus = (status: string) => TOOL_DEFINITION_STATUSES.has(status);

/** A stored tool-call status ("approval_required") as screen text ("approval required"). */
export const formatMcpStatus = (status: string) =>
  MCP_STATUS_LABELS[status] ?? status.replace(/_/g, " ");

/**
 * An events-timeline entry type as screen text: the monitor only outcomes use
 * the same labels as the status chip; other types are shown as stored.
 */
export const formatMcpEventType = (type: string) => MCP_STATUS_LABELS[type] ?? type;

/**
 * Which check produced a monitor only outcome, as recorded by the gateway on
 * each would_* event: a guardrail, a require_approval rule (native hook), the
 * key's tool lists (MCP proxy, and native calls when the key opts in), the
 * key's tool roles, a tool's input schema, or a tool's requires-approval flag
 * (MCP proxy only).
 */
export type MonitorOutcomeSource =
  | "guardrail"
  | "approval_rule"
  | "tool_acl"
  | "tool_requires_approval"
  | "tool_role"
  | "schema"
  | "tool_definition";

/**
 * The decision-provenance line for an invocation: which rule blocked, paused,
 * or (for a monitor-only key) would have blocked or paused the call. Returns
 * an English template for `t()` plus the values to `fill()` it with, or null
 * when there is nothing to show. A monitor row without a rule names the tool
 * list or the tool's approval flag only when the gateway recorded that source.
 */
export function describeMcpDecision(
  status: string,
  ruleName: string | null | undefined,
  source?: string | null,
): { heading: string; template: string; values: Record<string, string> } | null {
  const monitor = (template: string, values: Record<string, string> = {}) => ({
    heading: "Monitor only",
    template,
    values,
  });
  if (status === "would_block") {
    if (ruleName) return monitor("Would have been blocked by {rule}", { rule: ruleName });
    if (source === "tool_acl") return monitor("Would have been blocked by this key's tool list");
    if (source === "tool_role") return monitor("Would have been blocked by this key's tool roles");
    if (source === "schema")
      return monitor("Would have been blocked: arguments did not match the tool's schema");
    if (source === "tool_definition")
      return monitor("Would have been blocked: tool definition not approved");
    return monitor("Would have been blocked by a guardrail");
  }
  if (status === "would_need_approval") {
    if (ruleName) return monitor("Would have needed approval: {rule}", { rule: ruleName });
    return source === "tool_requires_approval"
      ? monitor("Would have needed approval (tool requires approval)")
      : monitor("Would have needed approval");
  }
  if (!ruleName) return null;
  return {
    heading: status === "approval_required" ? "Approval required by rule" : "Blocked by rule",
    template: "{rule}",
    values: { rule: ruleName },
  };
}

/** How an agent key applies policy: "enforce" blocks and pauses, "monitor" only records. */
export type EnforcementMode = "enforce" | "monitor";

export const ENFORCEMENT_MODE_ITEMS: { _id: EnforcementMode; name: string }[] = [
  { _id: "enforce", name: "Enforce" },
  { _id: "monitor", name: "Monitor only" },
];

export const MONITOR_MODE_HELPER =
  "Rules are checked and logged but never block or pause calls. Rate limits still apply.";

export function useCardSx() {
  const theme = useTheme();
  return {
    background: theme.palette.background.paper,
    border: `1.5px solid ${theme.palette.border.light}`,
    borderRadius: theme.shape.borderRadius,
    p: "16px",
    boxShadow: "none",
  };
}

/**
 * Maps AI Gateway provider IDs (lowercase) to ProviderIcons keys.
 * Covers all top providers + common LiteLLM provider strings.
 */
const GATEWAY_PROVIDER_MAP: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google",
  google: "Google",
  mistral: "Mistral",
  xai: "Groq", // xAI uses Groq icon as closest match
  openrouter: "OpenRouter",
  bedrock: "Aws",
  azure: "Microsoft",
  azure_ai: "Microsoft",
  together_ai: "Together",
  cohere: "Cohere",
  groq: "Groq",
  deepseek: "DeepSeek",
  fireworks_ai: "Fireworks",
  replicate: "Replicate",
  perplexity: "Perplexity",
  ollama: "Ollama",
  huggingface: "HuggingFace",
  cerebras: "Cerebras",
  sambanova: "SambaNova",
  nvidia_nim: "Nvidia",
  meta_llama: "Meta",
  ai21: "Ai21",
  voyage: "Voyage",
  jina_ai: "Jina",
  // LiteLLM provider strings that belong to a provider above.
  vercel_ai_gateway: "Vercel",
  v0: "Vercel",
  vertex_ai: "Google",
  google_pse: "Google",
  sagemaker: "Aws",
  amazon_nova: "Aws",
  aws_polly: "Aws",
  agentcore: "Aws",
  transcribe: "Aws",
  chatgpt: "OpenAI",
  azure_text: "Microsoft",
  microsoft_365_copilot: "Microsoft",
  bing_grounding: "Microsoft",
  cohere_chat: "Cohere",
  codestral: "Mistral",
  meta: "Meta",
  anyscale: "Anyscale",
  baseten: "Baseten",
  stability: "Stability",
  elevenlabs: "ElevenLabs",
  assemblyai: "AssemblyAI",
  vllm: "Vllm",
  hosted_vllm: "Vllm",
};

/**
 * Reduce a LiteLLM provider string to a key of GATEWAY_PROVIDER_MAP:
 * "vertex_ai-anthropic_models" → "vertex_ai", "text-completion-openai" →
 * "openai", "fireworks_ai-embedding-models" → "fireworks_ai".
 */
function normalizeProvider(provider: string): string {
  const p = provider.toLowerCase().replace(/^text-completion-/, "");
  if (p.startsWith("vertex_ai")) return "vertex_ai";
  if (p.startsWith("bedrock")) return "bedrock";
  return p.replace(/-[a-z0-9_-]*models$/, "");
}

/**
 * Get the provider icon component for a gateway provider ID.
 * Returns null if no icon is available.
 */
export function getProviderIcon(
  provider: string,
): React.ComponentType<React.SVGProps<SVGSVGElement>> | null {
  const key = GATEWAY_PROVIDER_MAP[normalizeProvider(provider)];
  return key ? PROVIDER_ICONS[key] || null : null;
}

/**
 * Render a provider icon. A provider without a logo gets a neutral tile
 * with its initial, the same size as the logos, so rows line up.
 */
export function ProviderIcon({ provider, size = 16 }: { provider: string; size?: number }) {
  const IconComponent = getProviderIcon(provider);
  if (IconComponent) return React.createElement(IconComponent, { width: size, height: size });
  const initial = provider
    .replace(/[^a-z0-9]/gi, "")
    .charAt(0)
    .toUpperCase();
  if (!initial) return null;
  return React.createElement(
    "span",
    {
      "aria-hidden": true,
      "data-testid": "provider-icon-fallback",
      "style": {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: size,
        height: size,
        boxSizing: "border-box",
        border: `1px solid ${palette.border.dark}`,
        borderRadius: 4,
        background: palette.background.alt,
        color: palette.text.tertiary,
        fontSize: Math.max(8, Math.round(size * 0.55)),
        fontWeight: 600,
        lineHeight: 1,
      },
    },
    initial,
  );
}

// ─── Shared constants ─────────────────────────────────────────────────────────

/** Provider id of a self-hosted OpenAI-compatible server (vLLM, Ollama, ...). */
export const CUSTOM_OPENAI_PROVIDER = "custom_openai";
export const CUSTOM_OPENAI_PROVIDER_NAME = "Custom (OpenAI-compatible)";

/** Provider id of Google Vertex AI (Gemini, Claude and Google text embeddings on Google Cloud). */
export const VERTEX_PROVIDER = "vertex_ai";
export const VERTEX_PROVIDER_NAME = "Google Vertex AI";

/**
 * Providers an API key can be stored for. Must match VALID_PROVIDERS in
 * AIGateway/src/routers/api_keys.py, which rejects anything else. The custom
 * provider takes a base URL and an optional key, Vertex AI a project, a region
 * and a service account key; the others work with a single API key. Azure OpenAI
 * and AWS Bedrock, which need other settings, are not supported yet.
 */
export const API_KEY_PROVIDERS = [
  { _id: "openai", name: "OpenAI" },
  { _id: "anthropic", name: "Anthropic" },
  { _id: "gemini", name: "Google Gemini" },
  { _id: "mistral", name: "Mistral" },
  { _id: "xai", name: "xAI" },
  { _id: "openrouter", name: "OpenRouter" },
  { _id: "together_ai", name: "Together AI" },
  { _id: "cohere", name: "Cohere" },
  { _id: VERTEX_PROVIDER, name: VERTEX_PROVIDER_NAME },
  { _id: CUSTOM_OPENAI_PROVIDER, name: CUSTOM_OPENAI_PROVIDER_NAME },
];

const API_KEY_PROVIDER_IDS = new Set(API_KEY_PROVIDERS.map((p) => p._id));

/** Providers whose id is not what the user should read. */
const PROVIDER_ITEM_NAMES: Record<string, string> = {
  [CUSTOM_OPENAI_PROVIDER]: CUSTOM_OPENAI_PROVIDER_NAME,
  [VERTEX_PROVIDER]: VERTEX_PROVIDER_NAME,
};

/**
 * The gateway provider of a catalog provider. LiteLLM spreads Vertex AI models
 * over groups such as "vertex_ai-anthropic_models"; one key serves them all.
 */
export function gatewayProviderId(catalogProvider: string): string {
  return catalogProvider.startsWith(`${VERTEX_PROVIDER}-`) ? VERTEX_PROVIDER : catalogProvider;
}

type ModelItem = { _id: string; name: string };
const NO_MODEL_ITEMS: ModelItem[] = [];

/**
 * A model's endpoint value, "<provider>/<model>". LiteLLM lists some models
 * with the provider prefix ("gemini/gemini-2.5-flash") and some without
 * ("gpt-4o"); the value carries the prefix exactly once either way.
 */
export function endpointModelValue(provider: string, modelId: string): string {
  const prefix = `${provider}/`;
  return modelId.startsWith(prefix) ? modelId : `${prefix}${modelId}`;
}

// Must match _MODEL in AIGateway/src/utils/vertex.py, which refuses any other Vertex model.
const VERTEX_MODEL =
  /^vertex_ai\/(?:gemini-|claude-|text-embedding-|text-multilingual-embedding-)[a-z0-9.@-]+$/;

/** Whether an endpoint of this provider can use the catalog model. */
function isEndpointModel(provider: string, model: { id: string; mode: string }): boolean {
  if (provider === VERTEX_PROVIDER) {
    return (
      (model.mode === "chat" || model.mode === "embedding") &&
      VERTEX_MODEL.test(endpointModelValue(provider, model.id))
    );
  }
  return model.mode === "chat" || model.mode === "completion";
}

// The catalog never lists a custom server and its model names are typed by the
// user, so it is offered with no models before the catalog loads and if it fails.
const CUSTOM_ONLY_PROVIDERS = [CUSTOM_OPENAI_PROVIDER];
const CUSTOM_ONLY_MODELS: Record<string, { id: string; mode: string }[]> = {
  [CUSTOM_OPENAI_PROVIDER]: [],
};

/**
 * Hook: fetch models from the AI Gateway (LiteLLM registry) and provide
 * provider → model cascading data for Select components.
 *
 * Returns { providers, modelsByProvider, getModelsForProvider, loading, error, reload }
 */
export function useGatewayModels() {
  const [providers, setProviders] = useState<string[]>(CUSTOM_ONLY_PROVIDERS);
  const [modelsByProvider, setModelsByProvider] =
    useState<Record<string, { id: string; mode: string }[]>>(CUSTOM_ONLY_MODELS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiServices.get<Record<string, any>>("/ai-gateway/providers", { signal });
      const data = res?.data?.data;
      if (!signal?.aborted && data) {
        const allProviders: string[] = data.providers || [];
        const allModels: Record<string, { id: string; provider: string; mode: string }[]> =
          data.models || {};

        // Only keep providers that an API key can be stored for and that have usable models
        const filtered: Record<string, { id: string; mode: string }[]> = {};
        for (const p of allProviders) {
          const provider = gatewayProviderId(p);
          if (!API_KEY_PROVIDER_IDS.has(provider) || provider === CUSTOM_OPENAI_PROVIDER) continue;
          const models = (allModels[p] || []).filter((m) => isEndpointModel(provider, m));
          if (models.length > 0) filtered[provider] = [...(filtered[provider] ?? []), ...models];
        }
        for (const models of Object.values(filtered)) {
          models.sort((a, b) => a.id.localeCompare(b.id));
        }

        // The custom server comes after the catalog providers, with no models
        setProviders([...Object.keys(filtered).sort(), CUSTOM_OPENAI_PROVIDER]);
        filtered[CUSTOM_OPENAI_PROVIDER] = [];
        setModelsByProvider(filtered);
      }
    } catch {
      if (!signal?.aborted) setError("Unable to load AI Gateway providers.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  /**
   * Select-compatible items per provider, built once per load.
   * LiteLLM lists some models with the provider prefix ("gemini/gemini-2.5-flash")
   * and some without ("gpt-4o"), and a few both ways. The value is always
   * "<provider>/<model>" exactly once, and each model appears once.
   */
  const itemsByProvider = useMemo(() => {
    const result: Record<string, ModelItem[]> = {};
    for (const [provider, models] of Object.entries(modelsByProvider)) {
      const items = new Map<string, ModelItem>();
      for (const m of models) {
        const value = endpointModelValue(provider, m.id);
        const name = value.slice(provider.length + 1);
        items.set(name, { _id: value, name });
      }
      result[provider] = [...items.values()].sort((a, b) => a.name.localeCompare(b.name));
    }
    return result;
  }, [modelsByProvider]);

  /** Get Select-compatible items for a given provider (stable array identity) */
  const getModelsForProvider = useCallback(
    (provider: string) => itemsByProvider[provider] ?? NO_MODEL_ITEMS,
    [itemsByProvider],
  );

  /** Get Select-compatible provider items (memoized) */
  const providerItems = useMemo(
    () =>
      providers.map((p) => ({
        _id: p,
        name: PROVIDER_ITEM_NAMES[p] ?? p,
      })),
    [providers],
  );

  return {
    providers,
    providerItems,
    modelsByProvider,
    getModelsForProvider,
    loading,
    error,
    reload: load,
  };
}

/** Convert a display name to a URL-safe slug */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Base URL users put in front of /v1 in their own code. An explicit backend URL
 * wins (local development points at the backend on :3000). Otherwise it is the
 * page's own origin, port included: deployments serve /v1 on the same host and
 * port as the app, and the backend port itself is not reachable from outside.
 */
export function resolveGatewayUrl(
  env: { VITE_APP_API_URL?: string; VITE_APP_API_BASE_URL?: string },
  origin: string | undefined,
): string {
  const apiUrl = env.VITE_APP_API_URL || env.VITE_APP_API_BASE_URL;
  if (apiUrl) return apiUrl.replace(/\/+$/, "").replace(/\/api$/, "");
  return origin || "https://your-verifywise-host";
}

/** Gateway base URL for code examples */
export const GATEWAY_URL = resolveGatewayUrl(
  (import.meta as any)?.env ?? {},
  typeof window !== "undefined" ? window.location.origin : undefined,
);

/** Color constants for code blocks and warning banners */
export const CODE_BLOCK_BG = vwPalette.text.primary;
export const CODE_BLOCK_TEXT = vwPalette.border.dark;
export const WARNING_BG = vwPalette.status.warning.bg;
export const WARNING_BORDER = vwPalette.status.warning.border;
export const WARNING_TEXT = vwPalette.risk.high.text;
export const KEY_DISPLAY_BG = vwPalette.background.alt;

/** Full API URL for gateway requests (avoids concatenating "/api" in every file) */
export const GATEWAY_API_URL = GATEWAY_URL + "/api";

// ─── Prompt utilities (shared across Prompt editor, Compare, TestDataset) ────

const VARIABLE_PATTERN = /\{\{(\w+)\}\}/g;

/** Extract unique {{varName}} tokens from message content. */
export function extractVars(messages: Array<{ content: string }>): string[] {
  const vars = new Set<string>();
  for (const msg of messages) {
    for (const [, name] of msg.content.matchAll(VARIABLE_PATTERN)) {
      vars.add(name);
    }
  }
  return Array.from(vars);
}

/** Extract unique @prompt:slug references from message content. */
export function extractPromptRefs(messages: Array<{ content: string }>): string[] {
  const refs = new Set<string>();
  for (const msg of messages) {
    for (const [, slug] of msg.content.matchAll(/@prompt:([a-z0-9-]+)/g)) {
      refs.add(slug);
    }
  }
  return Array.from(refs);
}

/** Replace {{varName}} placeholders in messages with provided values. */
export function resolveMessageVariables(
  messages: Array<{ role: string; content: string }>,
  values: Record<string, string>,
): Array<{ role: string; content: string }> {
  return messages.map((m) => ({
    ...m,
    content: m.content.replace(VARIABLE_PATTERN, (_, name) =>
      values[name] !== undefined ? values[name] : `{{${name}}}`,
    ),
  }));
}

/** Label name → Chip variant mapping. Used by PromptEditor and Prompts list. */
export function getLabelVariant(labelName: string): "success" | "warning" | "info" {
  if (labelName === "production") return "success";
  if (labelName === "staging") return "warning";
  return "info";
}

/** Stream a prompt test request and return results via callbacks. */
export interface StreamPromptTestOptions {
  endpointSlug: string;
  messages: Array<{ role: string; content: string }>;
  variables?: Record<string, string>;
  config?: Record<string, any>;
  onDelta: (accumulated: string) => void;
  signal?: AbortSignal;
}

export interface StreamPromptTestResult {
  content: string;
  tokens: number;
  cost: number;
  latency: number;
}

/**
 * The gateway's own words for a chat it refused, such as "Response blocked by
 * guardrail: ...", from the status and body of the response. Null for any
 * other failure.
 */
export function gatewayRefusal(status: number, body: string): string | null {
  try {
    return getGatewayErrorDetail(new CustomException("", status, JSON.parse(body)));
  } catch {
    return null; // not JSON
  }
}

/**
 * The JSON of each `data:` line of an event stream. A checked answer arrives in
 * one go, so the network can cut it anywhere: a line is read once it is whole.
 */
export async function* readStreamEvents(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let rest = "";
  let isOpen = true;
  while (isOpen) {
    const { done, value } = await reader.read();
    isOpen = !done;
    rest += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      try {
        yield JSON.parse(line.slice(6));
      } catch {
        // [DONE], or a line that is no JSON
      }
    }
  }
}

// Raw fetch is intentional here — Axios does not support SSE streaming.
// See: https://github.com/axios/axios/issues/1474
export async function streamPromptTest(
  opts: StreamPromptTestOptions,
): Promise<StreamPromptTestResult> {
  const startTime = Date.now();

  const response = await fetch(`/api/ai-gateway/prompts/test`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...getCsrfHeaders("POST"),
    },
    body: JSON.stringify({
      content: opts.messages,
      variables: opts.variables || {},
      config: opts.config || {},
      endpoint_slug: opts.endpointSlug,
    }),
    signal: opts.signal,
  });

  if (!response.ok) {
    const err = await response.text();
    const content = gatewayRefusal(response.status, err) ?? `Error: ${err}`;
    opts.onDelta(content);
    return { content, tokens: 0, cost: 0, latency: Date.now() - startTime };
  }

  const reader = response.body?.getReader();
  if (!reader) {
    return { content: "", tokens: 0, cost: 0, latency: Date.now() - startTime };
  }

  let content = "";
  let tokens = 0;
  let cost = 0;
  let streamError = "";

  try {
    for await (const chunk of readStreamEvents(reader)) {
      if (typeof chunk?.error === "string") streamError = chunk.error;
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (delta) {
        content += delta;
        opts.onDelta(content);
      }
      if (chunk?.usage) tokens = chunk.usage.total_tokens || tokens;
      if (chunk?.cost_usd) cost = chunk.cost_usd;
    }
  } finally {
    reader.releaseLock();
  }

  if (!content && streamError) {
    content = streamError;
    opts.onDelta(content);
  } else if (!content) {
    content =
      "No response received from the model. Check that the endpoint has a valid API key configured.";
    opts.onDelta(content);
  }

  return { content, tokens, cost, latency: Date.now() - startTime };
}

/** Navigation state the MCP servers page sends when it opens the tools catalog. */
export const FROM_MCP_SERVERS = { from: "mcp-servers" } as const;

export const cameFromMcpServers = (state: unknown): boolean =>
  (state as { from?: unknown } | null)?.from === FROM_MCP_SERVERS.from;

/** Splits a comma-separated tool list from a form field into trimmed, non-empty names. */
export const parseToolList = (value: string): string[] =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Whether a text is a prompt or an answer. "Answer" alone is the verb of a
 * button in another dictionary, so the noun has a key of its own.
 */
export const sideLabel = (
  direction: string | null | undefined,
  t: (key: string) => string,
  lang: string,
): string => {
  if (direction !== "output") return t("Prompt");
  return lang === "en" ? "Answer" : t("Model answer");
};
