/**
 * The LLM keys form (Clients/.../LLMKeys/providerModels.ts) preselects a
 * model for each provider, and the registry here uses its own default when a
 * key has no model. The two packages cannot import each other, so this test
 * reads the client source and fails when the two disagree.
 */
import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";

import { getProviderSpec, type LLMProvider } from "../llmProviders";

const CLIENT = join(__dirname, "../../../Clients/src/presentation");
const providerModels = readFileSync(
  join(CLIENT, "pages/SettingsPage/LLMKeys/providerModels.ts"),
  "utf8",
);
const catalogue = (provider: string): { models: { id: string; recommended?: boolean }[] } =>
  JSON.parse(readFileSync(join(CLIENT, `utils/providers/${provider}/models.json`), "utf8"));

const match = (pattern: RegExp): string => {
  const found = providerModels.match(pattern);
  if (!found) throw new Error(`providerModels.ts no longer matches ${pattern}`);
  return found[1];
};

/** The `recommended: true` id of a list declared in providerModels.ts. */
const recommendedIn = (listName: string): string => {
  const start = providerModels.indexOf(`const ${listName}: ModelInfo[] = [`);
  if (start < 0) throw new Error(`providerModels.ts has no ${listName}`);
  const block = providerModels.slice(start, providerModels.indexOf("];", start));
  const ids = [...block.matchAll(/id: "([^"]+)"[^}]*recommended: true/g)].map((m) => m[1]);
  expect(ids).toHaveLength(1);
  return ids[0];
};

const clientDefaults: Record<string, () => string> = {
  Gemini: () => {
    const id = match(/withDefault\(getModelsForProvider\("google"\),\s*"([^"]+)"\)/);
    // withDefault marks nothing when the shared list lacks the id.
    expect(catalogue("google").models.map((m) => m.id)).toContain(id);
    return id;
  },
  Mistral: () => match(/MISTRAL_LARGE_LATEST: ModelInfo = \{\s*id: "([^"]+)"/),
  xAI: () => {
    const { models } = catalogue("xai");
    return (models.find((m) => m.recommended) ?? models[0]).id;
  },
  Cohere: () => recommendedIn("COHERE_MODELS"),
  Groq: () => recommendedIn("GROQ_MODELS"),
  DeepSeek: () => recommendedIn("DEEPSEEK_MODELS"),
  Together: () => recommendedIn("TOGETHER_MODELS"),
  Fireworks: () => recommendedIn("FIREWORKS_MODELS"),
};

describe("LLM provider defaults match the LLM keys form", () => {
  it.each(Object.keys(clientDefaults))("%s", (name) => {
    expect(clientDefaults[name]()).toBe(getProviderSpec(name as LLMProvider)!.defaultModel);
  });
});
