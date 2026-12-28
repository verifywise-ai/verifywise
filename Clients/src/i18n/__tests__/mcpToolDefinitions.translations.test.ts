import { describe, expect, it } from "vitest";
import { modulesForPath } from "../routeModules";

type Dictionary = Record<string, string>;
const modules = import.meta.glob<Record<"de" | "fr" | "es", Dictionary>>("../modules/*.ts");

// The strict audit passes when a key is in any module. These must be in one the
// page's route loads, or the page shows the English text.
const LOG_KEYS = [
  "New tool",
  "Tool changed",
  "Tool restored",
  "Tool approved",
  "Tool rejected",
  "Tool removed",
  "System",
  "Would have been blocked: tool definition not approved",
];

const KEYS_BY_ROUTE: Record<string, string[]> = {
  "/ai-gateway/mcp/servers": [
    "When a tool changes",
    "Hold the tool until it is approved",
    "Alert and keep the approved version",
    "New tools always wait for approval.",
    "Changed tools keep running on the approved version until you review them. After you reject a change, the tool is held on every later change until you approve one.",
    "Alert only",
    "{count} to review",
    "Tools checked {time}",
    "Never checked",
    "Run Discover tools to approve this server's tools",
    "Waiting for an Admin to run Discover tools",
    "{count} tool needs review",
    "{count} tools need review",
    "Server approved. Its tools could not be read: {error}. Run Discover tools to try again.",
  ],
  "/ai-gateway/mcp/tools": [
    "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.",
    "Accepted at upgrade",
    "This tool was already in use when definition checks were turned on. Nobody reviewed its definition.",
  ],
  "/ai-gateway/mcp/audit": LOG_KEYS,
  "/ai-gateway/mcp/agent-keys": LOG_KEYS,
};

describe("MCP tool definition check translations", () => {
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
