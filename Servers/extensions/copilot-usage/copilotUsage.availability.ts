import { COPILOT_USAGE_KEY } from "./copilotUsage.constants";

export interface CopilotUsageEnv {
  clientId: string;
  certificate: string;
  privateKey: string;
  hashKey: string;
}

function value(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

// PEM values set in one-line environment files carry literal "\n" escapes.
function expandNewlines(raw: string): string {
  return raw.replace(/\\n/g, "\n");
}

/** The deployment's Microsoft app credentials, or null when any is missing or blank. */
export function getCopilotUsageEnv(env: NodeJS.ProcessEnv = process.env): CopilotUsageEnv | null {
  const clientId = value(env.COPILOT_USAGE_CLIENT_ID);
  const certificate = value(env.COPILOT_USAGE_CERTIFICATE);
  const privateKey = value(env.COPILOT_USAGE_PRIVATE_KEY);
  const hashKey = value(env.COPILOT_USAGE_HASH_KEY);
  if (!clientId || !certificate || !privateKey || !hashKey) return null;
  return {
    clientId,
    certificate: expandNewlines(certificate),
    privateKey: expandNewlines(privateKey),
    hashKey,
  };
}

/**
 * Whether Copilot usage is open to the organization: all credentials are set
 * and the organization is listed in COPILOT_USAGE_ORG_IDS ("*" opens it to all).
 * Read from the environment on every call, never cached: a change applies once the
 * backend has restarted with it.
 */
export function isCopilotUsageAvailable(
  orgId: number,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!getCopilotUsageEnv(env)) return false;
  const list = (env.COPILOT_USAGE_ORG_IDS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (list.includes("*")) return true;
  return list.some((part) => /^\d+$/.test(part) && Number(part) === orgId);
}

/**
 * Whether this deployment shows the live prompt preview. Off unless the variable is exactly
 * "true": it lets an Admin read prompts that nobody flagged, so it is for test tenants.
 */
export function isPromptPreviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.COPILOT_USAGE_PROMPT_PREVIEW === "true";
}

/** True for every extension except Copilot usage, which is limited to pilot organizations. */
export function isExtensionAvailable(key: string, orgId: number): boolean {
  return key === COPILOT_USAGE_KEY ? isCopilotUsageAvailable(orgId) : true;
}
