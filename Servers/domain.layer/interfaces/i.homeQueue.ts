/**
 * Home action queue contract (`GET /api/v1/home/queue`).
 *
 * The queue lists what needs the signed-in user's action, one source per kind
 * of item. Titles and context lines are built on the client from these
 * structured fields, so the server sends no English sentences.
 */

import type { PermissionKey } from "../../config/rolePermissions.config";

export type HomeQueueSourceId =
  | "approvals"
  | "tasks"
  | "intake"
  | "risks"
  | "policyReviews"
  | "vendorReviews"
  | "incidents"
  | "mrmFindings";

/** Sidebar group the item belongs to; "automate" is the top group (neutral dot). */
export type HomeQueuePart = "automate" | "record" | "track" | "enforce";

export interface HomeQueueItem {
  /** `${source}:${entityId}`, plus a suffix when one entity can appear twice. */
  id: string;
  source: HomeQueueSourceId;
  part: HomeQueuePart;
  entityType: string;
  entityId: number;
  name: string;
  /** Client route that opens the record or the page where it is decided. */
  url: string;
  /** `YYYY-MM-DD`, or null when the item has no due date. */
  dueDate: string | null;
  /** ISO timestamp the item has been waiting since, or null. */
  waitingSince: string | null;
  overdue: boolean;
  meta: Record<string, string | number | null>;
}

export interface HomeQueueSourceResult {
  status: "ok" | "unavailable";
  count: number;
}

export type HomeQueueCountId =
  | "intakeWaiting"
  | "agentsToReview"
  | "skillsToReview"
  | "aiOnRecord"
  | "untreatedRisks"
  | "vendorReviewsDue"
  | "policyReviewsDue"
  | "promptsBlockedMasked24h";

export interface HomeQueueResponse {
  items: HomeQueueItem[];
  /** A source the user may not see is absent, never zeroed. */
  sources: Partial<Record<HomeQueueSourceId, HomeQueueSourceResult>>;
  /**
   * null = the count failed to load; absent = the user may not see it, or it
   * does not apply on this deployment (prompts count without a gateway).
   */
  counts: Partial<Record<HomeQueueCountId, number | null>>;
}

export interface HomeQueueContext {
  organizationId: number;
  userId: number;
  /**
   * Same permission resolution as the authorize() middleware. Typed to the
   * permission catalog so a misspelled key is a compile error, not a source
   * silently hidden from everyone who could act on it.
   */
  can: (permissionKey: PermissionKey) => boolean;
  /**
   * The caller may decide any intake review lane (role name "Admin", the
   * intake controller's isAdminRequest). Used only where a decision rule is
   * itself role-based; visibility still goes through can().
   */
  isAdmin: boolean;
  /** Server's UTC date, `YYYY-MM-DD`. */
  today: string;
}

export interface HomeQueueSource {
  id: HomeQueueSourceId;
  part: HomeQueuePart;
  isVisible(ctx: HomeQueueContext): boolean;
  load(ctx: HomeQueueContext): Promise<HomeQueueItem[]>;
}
