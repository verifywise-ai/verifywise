import { describe, expect, it } from "vitest";
import { modulesForPath } from "../routeModules";

type Dictionary = Record<string, string>;
const modules = import.meta.glob<Record<"de" | "fr" | "es", Dictionary>>("../modules/*.ts");

// The strict audit passes when a key is in any module. These must be in one the
// page's route loads, or the page shows the English text.
const KEYS_BY_ROUTE: Record<string, string[]> = {
  "/ai-gateway/guardrails": [
    "Applies to",
    "Prompts",
    "Answers",
    "Prompts and answers",
    "Streamed answers arrive all at once, after the check.",
    "Answers often contain person names, places and dates, also in the tool calls of agents, so this rule can block or mask ordinary answers.",
    "Test as",
    "Prompt",
    "Model answer",
    "PII entities covered by this rule will no longer be detected or masked.",
    "Content filters execute in-process with no external API calls.",
  ],
  "/ai-gateway/logs": ["FOUND IN", "Prompt", "Model answer"],
};

describe("translations of what a guardrail rule checks", () => {
  for (const [route, keys] of Object.entries(KEYS_BY_ROUTE)) {
    it.each(["de", "fr", "es"] as const)(`${route} loads every string in %s`, async (lang) => {
      const dict: Dictionary = {};
      for (const name of modulesForPath(route)) {
        Object.assign(dict, (await modules[`../modules/${name}.ts`]())[lang]);
      }
      expect(keys.filter((key) => !dict[key])).toEqual([]);
    });
  }
});
