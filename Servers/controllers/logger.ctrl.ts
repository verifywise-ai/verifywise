import { Request, Response } from "express";
import { getEventsQuery, getLogsQuery, isEventSortBy } from "../utils/logger.util";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { parseLimitOffset } from "../utils/pagination.utils";

/** The most rows the legacy GET /api/logger/events returns in one answer. */
export const LEGACY_EVENTS_MAX_ROWS = 1000;

async function getEvents(req: Request, res: Response): Promise<any> {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }
    // Legacy contract (ADR 0001): a plain array, newest first. It used to hold
    // every event of the organization; it now stops at LEGACY_EVENTS_MAX_ROWS.
    const { limit, offset } = parseLimitOffset(req.query, {
      defaultLimit: LEGACY_EVENTS_MAX_ROWS,
      maxLimit: LEGACY_EVENTS_MAX_ROWS,
    });
    const { events } = await getEventsQuery(organizationId, { limit, offset });
    return res.status(200).json(STATUS_CODE[200](events));
  } catch (error) {
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to get events")));
  }
}

/** GET /api/v1/event-logs: one page of events with the total, sorted on the server. */
async function getEventsPage(req: Request, res: Response): Promise<any> {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }
    const { limit, offset } = parseLimitOffset(req.query);
    const result = await getEventsQuery(organizationId, {
      limit,
      offset,
      sortBy: isEventSortBy(req.query.sort_by) ? req.query.sort_by : undefined,
      sortDir: req.query.sort_dir === "asc" ? "asc" : "desc",
    });
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to get events")));
  }
}

async function getLogs(req: Request, res: Response): Promise<any> {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }
    const logs = await getLogsQuery(organizationId);
    return res.status(200).json(STATUS_CODE[200](logs));
  } catch (error) {
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to get logs")));
  }
}

export { getEvents, getEventsPage, getLogs };
