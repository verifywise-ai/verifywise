import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import {
  listSuperAdminActivityActorsQuery,
  listSuperAdminActivityQuery,
  type ActivityRow,
} from "../utils/superAdminActivity.utils";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
/** The last page that can be asked for: keeps the offset a small number (at most 999,900). */
export const MAX_PAGE = 10_000;

/** An action key: lowercase words joined by "." and "_" (see SUPER_ADMIN_ACTIONS). */
const ACTION_KEY = /^[a-z][a-z_]*(\.[a-z_]+)*$/;

const single = (value: unknown): string | undefined =>
  typeof value === "string" ? value : Array.isArray(value) ? String(value[0]) : undefined;

/** A positive integer from a query string, the fallback when absent, null when invalid. */
function positiveInt(value: unknown, fallback: number | undefined): number | null | undefined {
  const raw = single(value);
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function toEntry(row: ActivityRow) {
  return {
    id: Number(row.id),
    createdAt: row.created_at,
    action: row.action,
    channel: row.channel,
    actor: { userId: row.actor_user_id, name: row.actor_name, email: row.actor_email },
    target: { type: row.target_type, id: row.target_id, label: row.target_label },
    organization:
      row.target_organization_id === null && row.target_organization_name === null
        ? null
        : { id: row.target_organization_id, name: row.target_organization_name },
    details: row.details ?? {},
  };
}

/**
 * GET /api/v1/super-admin/activity
 *
 * Super admin actions, newest first. Query: action (an action key), actorUserId,
 * page (1 to 10,000, default 1), pageSize (1 to 100, default 25). The response also
 * lists everyone who has an entry, for the actor filter.
 */
export async function listSuperAdminActivity(req: Request, res: Response) {
  const page = positiveInt(req.query.page, 1);
  const pageSize = positiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE);
  const actorUserId = positiveInt(req.query.actorUserId, undefined);
  const action = single(req.query.action)?.trim() || undefined;

  if (page === null || page === undefined || page > MAX_PAGE) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid page")));
  }
  if (pageSize === null || pageSize === undefined || pageSize > MAX_PAGE_SIZE) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](req.t!("Page size must be between 1 and {max}", { max: MAX_PAGE_SIZE })),
      );
  }
  if (actorUserId === null) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid user id")));
  }
  if (action !== undefined && (action.length > 64 || !ACTION_KEY.test(action))) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid action")));
  }

  try {
    const [{ rows, total }, actors] = await Promise.all([
      listSuperAdminActivityQuery({
        action,
        actorUserId,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      }),
      listSuperAdminActivityActorsQuery(),
    ]);

    return res.status(200).json(
      STATUS_CODE[200]({
        entries: rows.map(toEntry),
        total,
        page,
        pageSize,
        actors: actors.map((a) => ({
          userId: a.actor_user_id,
          name: a.actor_name,
          email: a.actor_email,
        })),
      }),
    );
  } catch (error) {
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
