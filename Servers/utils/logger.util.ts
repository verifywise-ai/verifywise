import { sequelize } from "../database/db";
import { QueryTypes } from "sequelize";
import * as fs from "fs";
import * as path from "path";
import { redactRowText } from "./logger/redact";

/**
 * Get event logs for an organization
 *
 * Descriptions are redacted on the way out as well as at write time
 * (logEvent): rows written before write-time redaction may still hold raw
 * error text, and every org member can read this list.
 *
 * @param {number} organizationId - Organization ID for tenant isolation
 * @param {{ limit: number; offset: number }} pagination - Page size (default 50, capped) and offset
 * @returns {Promise<{ events: any[]; total: number; limit: number; offset: number; hasMore: boolean }>}
 */
export const getEventsQuery = async (
  organizationId: number,
  { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {},
) => {
  const replacements = { organization_id: organizationId, limit, offset };
  const [countRow] = (await sequelize.query(
    `SELECT COUNT(*)::text AS count FROM event_logs WHERE organization_id = :organization_id`,
    { replacements, type: QueryTypes.SELECT },
  )) as Array<{ count: string }>;
  const total = parseInt(countRow?.count ?? "0", 10);

  const events = (await sequelize.query(
    `SELECT * FROM event_logs
     WHERE organization_id = :organization_id
     ORDER BY timestamp DESC, id DESC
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
