import { sequelize } from "../database/db";
import { QueryTypes } from "sequelize";
import * as fs from "fs";
import * as path from "path";
import { redactRowText } from "./logger/redact";

/** Columns the event list can be sorted by, with the SQL each one orders on. */
const EVENT_SORT_SQL = {
  id: ["el.id"],
  event_type: ["el.event_type::text"],
  description: ["LOWER(el.description)"],
  user: ["LOWER(u.name)", "LOWER(u.surname)", "el.user_id"],
  timestamp: ["el.timestamp"],
} as const;

export type EventSortBy = keyof typeof EVENT_SORT_SQL;

export const isEventSortBy = (value: unknown): value is EventSortBy =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(EVENT_SORT_SQL, value);

export interface EventsQueryOptions {
  limit?: number;
  offset?: number;
  sortBy?: EventSortBy;
  sortDir?: "asc" | "desc";
}

export interface EventsPage {
  events: Array<Record<string, unknown>>;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

/**
 * Get event logs for an organization
 *
 * Descriptions are redacted on the way out as well as at write time
 * (logEvent): rows written before write-time redaction may still hold raw
 * error text, and every org member can read this list.
 *
 * @param {number} organizationId - Organization ID for tenant isolation
 * @param options - Page size, offset and sort; the default is newest first
 */
export const getEventsQuery = async (
  organizationId: number,
  { limit = 50, offset = 0, sortBy = "timestamp", sortDir = "desc" }: EventsQueryOptions = {},
): Promise<EventsPage> => {
  const replacements = { organization_id: organizationId, limit, offset };
  const [countRow] = (await sequelize.query(
    `SELECT COUNT(*)::text AS count FROM event_logs WHERE organization_id = :organization_id`,
    { replacements, type: QueryTypes.SELECT },
  )) as Array<{ count: string }>;
  const total = parseInt(countRow?.count ?? "0", 10);

  // Both come from fixed lists, never from the request text.
  const direction = sortDir === "asc" ? "ASC" : "DESC";
  const orderBy = EVENT_SORT_SQL[sortBy].map((column) => `${column} ${direction}`).join(", ");

  const events = (await sequelize.query(
    `SELECT el.* FROM event_logs el
     LEFT JOIN users u ON u.id = el.user_id
     WHERE el.organization_id = :organization_id
     ORDER BY ${orderBy}, el.id DESC
     LIMIT :limit OFFSET :offset`,
    {
      replacements,
      type: QueryTypes.SELECT,
    },
  )) as Array<Record<string, unknown>>;
  const redacted = events.map(redactRowText);
  return {
    events: redacted,
    total,
    limit,
    offset,
    hasMore: offset + redacted.length < total,
  };
};

/**
 * Get file-based logs for an organization
 *
 * @param {number} organizationId - Organization ID (used for log directory)
 * @returns {Promise<object>} Log file contents or error
 */
export const getLogsQuery = async (organizationId: number) => {
  try {
    // Get current date in YYYY-MM-DD format (UTC to match the logger)
    const currentDate = new Date().toISOString().split("T")[0];
    const logFileName = `app-${currentDate}.log`;
    const logFilePath = path.join(
      __dirname,
      "..",
      "..",
      "logs",
      String(organizationId),
      logFileName,
    );

    // Check if the log file exists
    if (!fs.existsSync(logFilePath)) {
      return {
        success: false,
        message: `Log file for today (${currentDate}) not found`,
        data: null,
      };
    }

    // Read the entire file
    const fileContent = fs.readFileSync(logFilePath, "utf8");
    const lines = fileContent.split("\n").filter((line) => line.trim() !== "");

    // Get the last 500 lines (or all lines if less than 500)
    const lastLines = lines.slice(-500);

    return {
      success: true,
      message: `Successfully read last ${lastLines.length} lines`,
      data: lastLines,
    };
  } catch (error) {
    return {
      success: false,
      message: `Error reading log file: ${error instanceof Error ? error.message : "Unknown error"}`,
      data: null,
    };
  }
};
