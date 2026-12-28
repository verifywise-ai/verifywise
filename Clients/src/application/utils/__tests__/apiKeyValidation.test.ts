import { describe, it, expect } from "vitest";
import { serviceAccountProjectId, validateApiKeyFormat } from "../apiKeyValidation";

describe("validateApiKeyFormat", () => {
  it("returns error for empty key", () => {
    const result = validateApiKeyFormat("openai", "");
    expect(result.valid).toBe(false);
    expect(result.error).toBe("API key is required");
  });

  it("returns error for whitespace-only key", () => {
    const result = validateApiKeyFormat("openai", "   ");
    expect(result.valid).toBe(false);
    expect(result.error).toBe("API key is required");
  });

  it("returns valid for unknown provider", () => {
    const result = validateApiKeyFormat("unknown-provider", "anything-works");
    expect(result.valid).toBe(true);
  });

  it("accepts valid OpenAI key", () => {
    const result = validateApiKeyFormat("openai", "sk-proj-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("accepts valid OpenAI key without proj- prefix", () => {
    const result = validateApiKeyFormat("openai", "sk-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("rejects invalid OpenAI key", () => {
    const result = validateApiKeyFormat("openai", "invalid-key");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Invalid key format");
  });

  it("accepts valid Anthropic key", () => {
    const result = validateApiKeyFormat("anthropic", "sk-ant-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("rejects invalid Anthropic key", () => {
    const result = validateApiKeyFormat("anthropic", "sk-invalid-abc");
    expect(result.valid).toBe(false);
  });

  it("accepts valid Gemini key", () => {
    const result = validateApiKeyFormat("gemini", "AIza0123456789012345678901234567890123");
    expect(result.valid).toBe(true);
  });

  // Google's newer key format starts with "AQ." instead of "AIza" (#5135).
  it("accepts the new AQ.-prefixed Gemini key", () => {
    const result = validateApiKeyFormat("gemini", "AQ.0123456789012345678901234567890123");
    expect(result.valid).toBe(true);
  });

  it("rejects invalid Gemini key", () => {
    const result = validateApiKeyFormat("gemini", "xxxxx");
    expect(result.valid).toBe(false);
  });

  it("accepts valid xAI key", () => {
    const result = validateApiKeyFormat("xai", "xai-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("accepts valid Mistral key", () => {
    const result = validateApiKeyFormat("mistral", "abcdef1234567890abcdef1234567890ab");
    expect(result.valid).toBe(true);
  });

  it("rejects short Mistral key", () => {
    const result = validateApiKeyFormat("mistral", "short");
    expect(result.valid).toBe(false);
  });

  it("accepts valid OpenRouter key", () => {
    const result = validateApiKeyFormat("openrouter", "sk-or-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("trims whitespace from key", () => {
    const result = validateApiKeyFormat("openai", "  sk-abcdef1234567890abcdef1234  ");
    expect(result.valid).toBe(true);
  });

  it("is case-insensitive for provider", () => {
    const result = validateApiKeyFormat("OpenAI", "sk-abcdef1234567890abcdef1234");
    expect(result.valid).toBe(true);
  });

  it("accepts an empty key for the custom provider", () => {
    expect(validateApiKeyFormat("custom_openai", "")).toEqual({ valid: true });
    expect(validateApiKeyFormat("custom_openai", "   ")).toEqual({ valid: true });
    expect(validateApiKeyFormat("custom_openai", "any-token")).toEqual({ valid: true });
  });

  describe("Google Vertex AI", () => {
    const accountType = "service_account";
    const account = { type: accountType, project_id: "my-project", private_key: "SECRET" };

    it("accepts an empty key, which means the gateway's own identity", () => {
      expect(validateApiKeyFormat("vertex_ai", "")).toEqual({ valid: true });
      expect(validateApiKeyFormat("vertex_ai", " \n ")).toEqual({ valid: true });
    });

    it("accepts a service account key", () => {
      const pasted = `\n${JSON.stringify(account, null, 2)}\n`;
      expect(validateApiKeyFormat("vertex_ai", pasted)).toEqual({ valid: true });
    });

    it.each([
      ["text that is not JSON", "SECRET"],
      ["cut off JSON", JSON.stringify(account).slice(0, -1)],
      ["another credential type", JSON.stringify({ ...account, type: "external_account" })],
      ["a JSON null", "null"],
      ["a JSON array", "[]"],
      ["a file path", "/etc/SECRET.json"],
    ])("refuses %s without quoting it", (_name, key) => {
      const result = validateApiKeyFormat("vertex_ai", key);
      expect(result.valid).toBe(false);
      expect(result.error).toBe(
        "This is not a service account key. Paste the whole content of the JSON key file.",
      );
    });

    it("reads the project ID of a service account key only", () => {
      expect(serviceAccountProjectId(JSON.stringify(account))).toBe("my-project");
      expect(serviceAccountProjectId(JSON.stringify({ ...account, project_id: 7 }))).toBe("");
      expect(serviceAccountProjectId(JSON.stringify({ ...account, type: "other" }))).toBe("");
      expect(serviceAccountProjectId("{")).toBe("");
    });
  });
});
