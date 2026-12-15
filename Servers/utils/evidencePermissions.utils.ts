import type { PermissionKey } from "../config/rolePermissions.config";

const hasLinks = (ids: unknown): boolean => Array.isArray(ids) && ids.length > 0;

/**
 * Each link field of a piece of evidence and the permission that changes
 * what it links to. There is no evidence edit permission of its own
 * (evidence.admin only runs the freshness sweep): evidence is written from the
 * model pages, the training registry and the risk screens.
 */
export const EVIDENCE_LINK_PERMISSIONS = [
  ["mapped_model_ids", "model.edit"],
  ["mapped_training_ids", "training.edit"],
  ["mapped_risk_ids", "risks.edit"],
] as const satisfies readonly (readonly [string, PermissionKey])[];

/**
 * Whether someone holding these permissions may write evidence whose rows (the
 * stored one and the requested one) carry these links. Deny by default: at
 * least one of the permissions above, and for every link field set on either
 * row, its own.
 */
export function mayWriteEvidence(
  held: ReadonlySet<string>,
  rows: (Record<string, unknown> | null | undefined)[],
): boolean {
  if (!EVIDENCE_LINK_PERMISSIONS.some(([, key]) => held.has(key))) return false;
  return EVIDENCE_LINK_PERMISSIONS.every(
    ([field, key]) => held.has(key) || !rows.some((row) => hasLinks(row?.[field])),
  );
}
