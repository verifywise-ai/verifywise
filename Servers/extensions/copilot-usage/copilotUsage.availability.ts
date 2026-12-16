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
 * Whether Copilot usage is open on this deployment: all of the Microsoft app
 * credentials are set. Every organization can then use it.
 * Read from the environment on every call, never cached: a change applies once the
 * backend has restarted with it.
 */
export function isCopilotUsageAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return getCopilotUsageEnv(env) !== null;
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
 * Whether the extension can be used on this deployment. Copilot usage needs the
 * deployment's Microsoft app credentials; every other extension is always available.
 * Read from the environment on every call, never cached.
 */
export function isExtensionAvailable(key: string): boolean {
  return key === COPILOT_USAGE_KEY ? isCopilotUsageAvailable() : true;
}
