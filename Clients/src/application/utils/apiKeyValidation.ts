/**
 * Client-side API key format validation for LLM providers.
 * Validates key format only — no network calls.
 */

interface ValidationResult {
  valid: boolean;
  error?: string;
}

const CUSTOM_OPENAI_PROVIDER = "custom_openai";
const VERTEX_PROVIDER = "vertex_ai";

const PROVIDER_PATTERNS: Record<string, { pattern: RegExp; hint: string }> = {
  openai: {
    pattern: /^sk-(proj-)?[a-zA-Z0-9_-]{20,}$/,
    hint: "OpenAI keys start with sk- followed by 20+ alphanumeric characters",
  },
  anthropic: {
    pattern: /^sk-ant-[a-zA-Z0-9_-]{20,}$/,
    hint: "Anthropic keys start with sk-ant- followed by 20+ alphanumeric characters",
  },
  gemini: {
    pattern: /^(AIza|AQ\.)[a-zA-Z0-9_-]{30,}$/,
    hint: "Google Gemini keys start with AIza or AQ. followed by 30+ characters",
  },
  xai: {
    pattern: /^xai-[a-zA-Z0-9_-]{20,}$/,
    hint: "xAI keys start with xai- followed by 20+ characters",
  },
  mistral: {
    pattern: /^[a-zA-Z0-9]{32,}$/,
    hint: "Mistral keys are 32+ alphanumeric characters",
  },
  openrouter: {
    pattern: /^sk-or-[a-zA-Z0-9_-]{20,}$/,
    hint: "OpenRouter keys start with sk-or- followed by 20+ characters",
  },
};

/** The service account key in the text, or null when it is anything else. */
function parseServiceAccount(text: string): Record<string, unknown> | null {
  try {
    const account = JSON.parse(text);
    return account?.type === "service_account" ? account : null;
  } catch {
    // The parser's message quotes the input, which may be a private key
    return null;
  }
}

/** The project ID in a Google service account key, or "" when there is none. */
export function serviceAccountProjectId(text: string): string {
  const projectId = parseServiceAccount(text)?.project_id;
  return typeof projectId === "string" ? projectId.trim() : "";
}

/**
 * Validate an API key's format for a given provider.
 * Returns { valid: true } if format is correct, the provider is unknown, or the
 * provider is a custom OpenAI-compatible server (key optional, any format).
 * A Google Vertex AI key is empty (the gateway's own identity) or the JSON of a
 * service account key.
 * Returns { valid: false, error: "..." } if format is wrong.
 */
export function validateApiKeyFormat(provider: string, apiKey: string): ValidationResult {
  // A custom OpenAI-compatible server may need no key, and its key has no fixed format.
  if (provider.toLowerCase() === CUSTOM_OPENAI_PROVIDER) {
    return { valid: true };
  }

  const trimmed = apiKey.trim();
  if (provider.toLowerCase() === VERTEX_PROVIDER) {
    return !trimmed || parseServiceAccount(trimmed)
      ? { valid: true }
      : {
          valid: false,
          error: "This is not a service account key. Paste the whole content of the JSON key file.",
        };
  }
  if (!trimmed) {
    return { valid: false, error: "API key is required" };
  }

  const rule = PROVIDER_PATTERNS[provider.toLowerCase()];
  if (!rule) {
    // Unknown provider — skip format validation, allow through
    return { valid: true };
  }

  if (!rule.pattern.test(trimmed)) {
    return { valid: false, error: `Invalid key format. ${rule.hint}` };
  }

  return { valid: true };
}
