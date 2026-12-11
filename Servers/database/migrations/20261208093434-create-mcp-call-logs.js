"use strict";

/**
 * Log of every call to the deployment's MCP server (/api/mcp): one row per
 * JSON-RPC request an authenticated user sends (mcp/callLog.ts).
 *
 * organization_id is the organization of the token that made the call, and
 * the tenancy of the row: an organization's Admins read their organization's
 * rows (GET /api/v1/mcp-calls). It is null for a pure super admin, whose
 * calls are read only by super admins. Rows go with their organization
 * (ON DELETE CASCADE) and are pruned with its audit records
 * (AUDIT_RECORD_TABLES in utils/dataRetention.utils.ts).
 *
 * user_id, oauth_grant_id and api_token_id carry no foreign key: a row must
 * outlive the account, the connection (deleted 30 days after it is revoked)
 * and the token, so it keeps snapshots of the email, client name and token
 * name instead.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS verifywise.mcp_call_logs (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        organization_id INTEGER REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
        user_id INTEGER,
        user_email VARCHAR(255),
        auth_method VARCHAR(16) NOT NULL
          CHECK (auth_method IN ('oauth', 'api_token', 'session')),
        oauth_grant_id INTEGER,
        client_name VARCHAR(255),
        api_token_id INTEGER,
        api_token_name VARCHAR(255),
        method VARCHAR(128),
        tool_name VARCHAR(128),
        arguments JSONB,
        outcome VARCHAR(16) NOT NULL
          CHECK (outcome IN ('success', 'tool_error', 'protocol_error', 'denied', 'failed')),
        error_message VARCHAR(1000),
        http_status SMALLINT,
        duration_ms INTEGER,
        ip_address VARCHAR(64),
        user_agent VARCHAR(512)
      );
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS idx_mcp_call_logs_org_created
        ON verifywise.mcp_call_logs (organization_id, created_at DESC, id DESC);
    `);
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS idx_mcp_call_logs_org_tool_created
        ON verifywise.mcp_call_logs (organization_id, tool_name, created_at DESC, id DESC);
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS verifywise.mcp_call_logs;");
  },
};
