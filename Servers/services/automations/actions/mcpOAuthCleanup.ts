import { pruneMcpOAuthDataQuery, McpOAuthCleanupCounts } from "../../../utils/mcpOAuth.utils";
import logger from "../../../utils/logger/fileLogger";

/**
 * Daily cleanup of the MCP server's sign-in tables (oauth_clients, codes,
 * connections, refresh tokens): see pruneMcpOAuthDataQuery for what goes.
 * Deployment-wide, not per organization: clients belong to no organization.
 * Idempotent; a failure is logged and rethrown so the job is marked failed.
 */
export async function runMcpOAuthCleanup(): Promise<McpOAuthCleanupCounts> {
  try {
    const counts = await pruneMcpOAuthDataQuery();
    logger.info(
      `MCP sign-in cleanup: removed ${counts.authorizationCodes} codes, ${counts.refreshTokens} refresh tokens, ${counts.grants} connections, ${counts.clients} clients`,
    );
    return counts;
  } catch (error) {
    logger.error("MCP sign-in cleanup failed:", error);
    throw error;
  }
}
