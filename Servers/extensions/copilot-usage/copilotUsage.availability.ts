import { logStructured } from "../../utils/logger/fileLogger";
import { COPILOT_USAGE_KEY } from "./copilotUsage.constants";
import { envValue } from "./credentials.service";

// Variables an older release read. Still set after an upgrade, they no longer do anything,
// so say so once: the pilot list no longer limits who sees the extension, and the old
// preview switch no longer turns the preview on.
const REMOVED_VARIABLES: Record<string, string> = {
  COPILOT_USAGE_ORG_IDS:
    "COPILOT_USAGE_ORG_IDS is no longer read: Copilot usage is open to every organization",
  COPILOT_USAGE_PROMPT_PREVIEW:
    "COPILOT_USAGE_PROMPT_PREVIEW is no longer read: list the test organizations in COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS instead",
};
const warned = new Set<string>();

function warnAboutRemovedVariables(env: NodeJS.ProcessEnv): void {
  for (const [name, message] of Object.entries(REMOVED_VARIABLES)) {
    if (warned.has(name) || !envValue(env[name])) continue;
    warned.add(name);
    logStructured("warn", message, "isExtensionAvailable", "copilotUsage.availability.ts");
  }
}

/**
 * Whether the organization gets the live prompt preview. It lets an Admin read prompts that
 * nobody flagged, so it is for test tenants only: on only for the organization ids listed in
 * COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS (comma separated). There is no wildcard, so it can
 * never open to every organization of a shared deployment.
 */
export function isPromptPreviewEnabled(
  orgId: number | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (typeof orgId !== "number") return false;
  return (env.COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS ?? "")
    .split(",")
    .map((part) => part.trim())
    .some((part) => /^\d+$/.test(part) && Number(part) === orgId);
}

/**
 * Whether the extension can be used on this deployment: every extension is. Copilot usage is
 * listed for every organization even without the deployment's Microsoft app credentials, since
 * an Admin can add the organization's own app registration (credentials.service). Reports, once
 * each, variables of an older release that are still set.
 */
export function isExtensionAvailable(key: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (key === COPILOT_USAGE_KEY) warnAboutRemovedVariables(env);
  return true;
}
