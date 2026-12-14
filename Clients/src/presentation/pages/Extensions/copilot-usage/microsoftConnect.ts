/**
 * The round trip to Microsoft: an administrator sign-in, then admin consent. Both return to
 * COPILOT_USAGE_CALLBACK_PATH, and an error does not say which of the two it belongs to, so
 * the step's name is kept in sessionStorage. The code, the state and the addresses are never
 * stored.
 */

export const COPILOT_USAGE_CALLBACK_PATH = "/extensions/copilot-usage/callback";
export const COPILOT_USAGE_SETTINGS_PATH = "/extensions/copilot-usage/settings";

const STEP_KEY = "vw.copilotUsage.connectStep";

export type ConnectStep = "sign_in" | "consent";

export const NOT_MICROSOFT =
  "The page was not opened because its address is not a Microsoft sign-in address.";

/** Only https on exactly Microsoft's sign-in host, without credentials or another port. */
export function isMicrosoftSignInUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const { protocol, host, username, password } = new URL(value);
    return protocol === "https:" && host === "login.microsoftonline.com" && !username && !password;
  } catch {
    return false;
  }
}

/** Leaves for Microsoft. False, and nothing happens, when the address is not Microsoft's. */
export function openMicrosoftPage(url: unknown, step: ConnectStep): boolean {
  if (!isMicrosoftSignInUrl(url)) return false;
  try {
    sessionStorage.setItem(STEP_KEY, step);
  } catch {
    // Storage is blocked: readMicrosoftReturn works the step out where it can.
  }
  window.location.assign(url);
  return true;
}

/** The step the browser left for, once. */
export function takeConnectStep(): ConnectStep | null {
  try {
    const step = sessionStorage.getItem(STEP_KEY);
    sessionStorage.removeItem(STEP_KEY);
    return step === "sign_in" || step === "consent" ? step : null;
  } catch {
    return null;
  }
}

export type MicrosoftReturn =
  | { kind: "sign_in"; code: string; state: string }
  | { kind: "sign_in_error"; cancelled: boolean }
  | { kind: "consent"; state: string; error?: string }
  | { kind: "none" };

/** What Microsoft put in the query. Its `tenant` is ignored: the server knows the tenant. */
export function readMicrosoftReturn(search: string, step: ConnectStep | null): MicrosoftReturn {
  const params = new URLSearchParams(search);
  const error = params.get("error");
  const state = params.get("state");
  const code = params.get("code");
  if (error) {
    if ((step ?? (params.has("admin_consent") ? "consent" : "sign_in")) === "sign_in") {
      return { kind: "sign_in_error", cancelled: error === "access_denied" };
    }
    return state ? { kind: "consent", state, error } : { kind: "none" };
  }
  if (!state) return { kind: "none" };
  if (code) return { kind: "sign_in", code, state };
  return params.has("admin_consent") ? { kind: "consent", state } : { kind: "none" };
}
