"use strict";

/**
 * Outbound webhooks: endpoints, the events stored with each change, their
 * deliveries to endpoints and the delivery attempts.
 *
 * Links between these tables point at (id, organization_id), so a row cannot
 * point into another organization. webhook_events.actor_id has no foreign key:
 * the event keeps the id after the user is deleted.
 *
 * All four tables take the tenant_isolation policy of the other tenant tables.
 */
const TABLES = ["webhook_endpoints", "webhook_events", "webhook_deliveries", "webhook_attempts"];

const ERROR_REASONS =
  "'timeout', 'connection', 'dns', 'tls', 'redirect', 'blocked_address', 'http_status'";

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.webhook_endpoints (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          url TEXT NOT NULL,
          event_types TEXT[] NOT NULL CHECK (cardinality(event_types) >= 1),
          status TEXT NOT NULL DEFAULT 'enabled'
            CHECK (status IN ('enabled', 'paused', 'disabled')),
          disabled_reason TEXT CHECK (disabled_reason IN ('failing', 'gone')),
          secret TEXT NOT NULL,
          previous_secret TEXT,
          previous_secret_expires_at TIMESTAMP WITH TIME ZONE,
          header_name TEXT,
          header_value TEXT,
          failing_since TIMESTAMP WITH TIME ZONE,
          last_attempt_at TIMESTAMP WITH TIME ZONE,
          last_error_reason TEXT CHECK (last_error_reason IN (${ERROR_REASONS})),
          created_by INTEGER
            REFERENCES verifywise.users(id) ON DELETE SET NULL,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          CONSTRAINT webhook_endpoints_id_organization_id_key UNIQUE (id, organization_id)
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_org
          ON verifywise.webhook_endpoints (organization_id);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.webhook_events (
          id TEXT PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          event_type TEXT NOT NULL,
          record_type TEXT NOT NULL,
          record_id INTEGER,
          source_tx TEXT NOT NULL,
          changed_fields TEXT[] NOT NULL DEFAULT '{}',
          actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'system')),
          actor_id INTEGER,
          subject_type TEXT,
          subject_id INTEGER,
          body TEXT,
          occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
          fanned_out_at TIMESTAMP WITH TIME ZONE,
          CONSTRAINT webhook_events_record_id_check
            CHECK (record_id IS NOT NULL OR event_type = 'webhook.test'),
          CONSTRAINT webhook_events_id_organization_id_key UNIQUE (id, organization_id),
          CONSTRAINT webhook_events_source_key
            UNIQUE (organization_id, source_tx, event_type, record_type, record_id)
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_events_org_pending
          ON verifywise.webhook_events (organization_id, occurred_at)
          WHERE fanned_out_at IS NULL;
        CREATE INDEX IF NOT EXISTS idx_webhook_events_occurred
          ON verifywise.webhook_events (occurred_at);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.webhook_deliveries (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          event_id TEXT NOT NULL,
          endpoint_id INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled')),
          attempt_count INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 10,
          next_attempt_at TIMESTAMP WITH TIME ZONE,
          lease_until TIMESTAMP WITH TIME ZONE,
          lease_token UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
          finished_at TIMESTAMP WITH TIME ZONE,
          CONSTRAINT webhook_deliveries_id_organization_id_key UNIQUE (id, organization_id),
          CONSTRAINT webhook_deliveries_event_endpoint_key UNIQUE (event_id, endpoint_id),
          CONSTRAINT webhook_deliveries_event_org_fkey
            FOREIGN KEY (event_id, organization_id)
            REFERENCES verifywise.webhook_events (id, organization_id) ON DELETE CASCADE,
          CONSTRAINT webhook_deliveries_endpoint_org_fkey
            FOREIGN KEY (endpoint_id, organization_id)
            REFERENCES verifywise.webhook_endpoints (id, organization_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_org
          ON verifywise.webhook_deliveries (organization_id);
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_org_due
          ON verifywise.webhook_deliveries (organization_id, next_attempt_at)
          WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_endpoint_created
          ON verifywise.webhook_deliveries (endpoint_id, created_at DESC);
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        CREATE TABLE IF NOT EXISTS verifywise.webhook_attempts (
          id SERIAL PRIMARY KEY,
          organization_id INTEGER NOT NULL
            REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
          delivery_id INTEGER NOT NULL,
          started_at TIMESTAMP WITH TIME ZONE NOT NULL,
          duration_ms INTEGER,
          status_code INTEGER,
          error_reason TEXT CHECK (error_reason IN (${ERROR_REASONS})),
          manual BOOLEAN NOT NULL DEFAULT false,
          CONSTRAINT webhook_attempts_delivery_org_fkey
            FOREIGN KEY (delivery_id, organization_id)
            REFERENCES verifywise.webhook_deliveries (id, organization_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_attempts_org
          ON verifywise.webhook_attempts (organization_id);
        CREATE INDEX IF NOT EXISTS idx_webhook_attempts_delivery
          ON verifywise.webhook_attempts (delivery_id);
        `,
        { transaction },
      );

      for (const table of TABLES) {
        await queryInterface.sequelize.query(
          `
          ALTER TABLE verifywise.${table} ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS tenant_isolation ON verifywise.${table};
          CREATE POLICY tenant_isolation ON verifywise.${table}
            USING (organization_id = current_setting('app.current_org', true)::int)
            WITH CHECK (organization_id = current_setting('app.current_org', true)::int);
          `,
          { transaction },
        );
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        DROP TABLE IF EXISTS verifywise.webhook_attempts;
        DROP TABLE IF EXISTS verifywise.webhook_deliveries;
        DROP TABLE IF EXISTS verifywise.webhook_events;
        DROP TABLE IF EXISTS verifywise.webhook_endpoints;
        `,
        { transaction },
      );
    });
  },
};
