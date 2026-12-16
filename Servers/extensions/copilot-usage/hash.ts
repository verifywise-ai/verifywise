import { createHmac } from "node:crypto";

/**
 * Keyed hashes that stand for a person and for a prompt in the tables of the sync, so that
 * neither is stored in the clear where only an identity is needed. HMAC-SHA-256 in hex, with
 * the deployment's COPILOT_USAGE_HASH_KEY, read on every call like the other credentials and
 * never logged.
 *
 * The parts go in as a JSON array, so `("a", "bc")` and `("ab", "c")` differ, and the first
 * word names the kind, so a person and an interaction never share a hash. Tenant and user ids
 * are UUIDs that Microsoft may write in either case: they are lower-cased. An interaction id
 * is opaque, so it is used as it comes.
 */

function key(): string {
  const value = (process.env.COPILOT_USAGE_HASH_KEY ?? "").trim();
  if (!value) throw new Error("The Copilot usage hash key is not set");
  return value;
}

function digest(parts: string[]): string {
  return createHmac("sha256", key()).update(JSON.stringify(parts)).digest("hex");
}

export function personHash(tenantId: string, userId: string): string {
  return digest(["person", tenantId.toLowerCase(), userId.toLowerCase()]);
}

export function interactionHash(tenantId: string, userId: string, interactionId: string): string {
  return digest(["interaction", tenantId.toLowerCase(), userId.toLowerCase(), interactionId]);
}

/**
 * Stands for what a finding holds. Every prompt that joins raises promptCount, so the version
 * changes with it. Keyed, because the count itself is hidden for a small group.
 */
export function findingVersion(orgId: number, findingId: number, promptCount: number): string {
  return digest(["finding", String(orgId), String(findingId), String(promptCount)]);
}
