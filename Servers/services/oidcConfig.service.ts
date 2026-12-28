import { OidcConfigData, SsoRoleName } from "../domain.layer/interfaces/i.ssoConfig";
import { MASKED_SECRET } from "../utils/ssoConfig.utils";
import { normalizeIssuerUrl } from "./oidc.service";

// Highest privilege first; resolveMappedRole picks the first match.
export const ROLE_PRECEDENCE: SsoRoleName[] = ["Admin", "Reviewer", "Editor", "Auditor"];

const MAX_MAPPINGS = 50;
const MAX_DISPLAY_NAME = 40;
const SCOPES_PATTERN = /^[A-Za-z0-9_.:/\- ]+$/;

// `message` is a fixed locale key; `vars` fills its placeholders.
type ValidationResult =
  | { ok: true; config: OidcConfigData }
  | { ok: false; message: string; vars?: Record<string, number> };

const stripSlash = (s: string) => (s.endsWith("/") ? s.slice(0, -1) : s);

// An issuer that fails normalization counts as different from the stored one.
export function sameIssuer(a: string, b: string): boolean {
  try {
    return stripSlash(normalizeIssuerUrl(a)) === stripSlash(normalizeIssuerUrl(b));
  } catch {
    return false;
  }
}

const fail = (message: string, vars?: Record<string, number>): ValidationResult =>
  vars ? { ok: false, message, vars } : { ok: false, message };

const isRole = (v: unknown): v is SsoRoleName =>
  typeof v === "string" && (ROLE_PRECEDENCE as string[]).includes(v);

export function validateOidcConfigInput(
  body: unknown,
  existing?: OidcConfigData,
): ValidationResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Request body must be an object");
  }
  const b = body as Record<string, unknown>;

  const issuer_url = typeof b.issuer_url === "string" ? b.issuer_url.trim() : "";
  if (!issuer_url) return fail("issuer_url is required");

  const client_id = typeof b.client_id === "string" ? b.client_id.trim() : "";
  if (!client_id) return fail("client_id is required");

  const rawSecret = typeof b.client_secret === "string" ? b.client_secret.trim() : "";
  let client_secret: string;
  if (rawSecret && rawSecret !== MASKED_SECRET) {
    client_secret = rawSecret;
  } else if (existing?.client_secret) {
    // Never send the stored secret to a different issuer or client.
    if (client_id !== existing.client_id || !sameIssuer(issuer_url, existing.issuer_url)) {
      return fail("Enter the client secret again when you change the issuer URL or client ID");
    }
    client_secret = existing.client_secret;
  } else {
    return fail("client_secret is required");
  }

  let display_name: string | undefined;
  if (b.display_name != null && b.display_name !== "") {
    if (typeof b.display_name !== "string") return fail("display_name must be a string");
    display_name = b.display_name.trim();
    if (display_name.length > MAX_DISPLAY_NAME) {
      return fail("display_name must be at most {max} characters", { max: MAX_DISPLAY_NAME });
    }
  }

  let scopes: string | undefined;
  if (b.scopes != null && b.scopes !== "") {
    if (typeof b.scopes !== "string") return fail("scopes must be a string");
    scopes = b.scopes.trim();
    if (scopes && !SCOPES_PATTERN.test(scopes)) return fail("scopes contains invalid characters");
  }

  let groups_claim = "groups";
  if (b.groups_claim != null && b.groups_claim !== "") {
    if (typeof b.groups_claim !== "string") return fail("groups_claim must be a string");
    groups_claim = b.groups_claim.trim() || "groups";
  }

  let role_mappings: OidcConfigData["role_mappings"];
  if (b.role_mappings != null) {
    if (!Array.isArray(b.role_mappings)) return fail("role_mappings must be an array");
    if (b.role_mappings.length > MAX_MAPPINGS) {
      return fail("role_mappings can have at most {max} entries", { max: MAX_MAPPINGS });
    }
    role_mappings = [];
    for (const m of b.role_mappings as unknown[]) {
      const entry = m as { group?: unknown; role?: unknown } | null;
      const group = typeof entry?.group === "string" ? entry.group.trim() : "";
      if (!group) return fail("Each role mapping needs a group name");
      if (!isRole(entry?.role)) return fail("Each role mapping needs a valid role");
      role_mappings.push({ group, role: entry.role });
    }
  }

  let default_role: SsoRoleName = "Editor";
  if (b.default_role != null && b.default_role !== "") {
    if (!isRole(b.default_role)) return fail("default_role is not a valid role");
    default_role = b.default_role;
  }

  return {
    ok: true,
    config: {
      issuer_url,
      client_id,
      client_secret,
      ...(display_name ? { display_name } : {}),
      ...(scopes ? { scopes } : {}),
      groups_claim,
      ...(role_mappings ? { role_mappings } : {}),
      default_role,
    },
  };
}

/**
 * Highest-precedence mapped role for the user's groups, or null when none match.
 * Matching is exact (case-sensitive), as identity providers send group names.
 */
export function resolveMappedRole(
  groups: string[],
  mappings: OidcConfigData["role_mappings"],
): SsoRoleName | null {
  if (!mappings?.length || !groups?.length) return null;
  const set = new Set(groups);
  const matched = new Set(mappings.filter((m) => set.has(m.group)).map((m) => m.role));
  return ROLE_PRECEDENCE.find((r) => matched.has(r)) ?? null;
}
