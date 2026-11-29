/**
 * Super admin activity log entries (GET /api/v1/super-admin/activity).
 * Names and labels are snapshots taken when the action happened.
 */

export type SuperAdminActivityChannel = "console" | "mcp" | "api_token";

export interface SuperAdminActivityEntry {
  id: number;
  createdAt: string;
  /** An action key such as "user.update"; see ACTIVITY_ACTION_LABELS. */
  action: string;
  channel: SuperAdminActivityChannel;
  actor: { userId: number | null; name: string | null; email: string | null };
  target: { type: string; id: number | null; label: string | null };
  organization: { id: number | null; name: string | null } | null;
  details: Record<string, unknown>;
}

export interface SuperAdminActivityActor {
  userId: number;
  name: string | null;
  email: string | null;
}

export interface SuperAdminActivityPage {
  entries: SuperAdminActivityEntry[];
  total: number;
  page: number;
  pageSize: number;
  actors: SuperAdminActivityActor[];
}

export interface SuperAdminActivityQuery {
  /** From 1. */
  page: number;
  pageSize: number;
  action?: string;
  actorUserId?: number;
}
