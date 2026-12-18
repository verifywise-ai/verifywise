"""tamper-evident AI Gateway logs: sealed batches

Spend logs (prompts and responses when body logging is on), guardrail logs and
Agent Control logs are sealed in batches. A seal covers every row of one
organization and log type whose id is in (after_id, through_id]. It stores the
row count and a SHA-256 over the rows' hashes in id order, and it is chained to
the organization's previous seal of that log type:

    seal_hash = sha256(prev_seal_hash | organization | log type | seq | after_id
                       | through_id | row_count | last_created_at | batch_hash)

Rows are sealed once they have settled (an Agent Control row gets its tool
result after it is written), so sealing never sits on a gateway call.

Writes and sealing take one advisory lock per organization and log type
(9102, hashtext('<org>:<type>')): every INSERT, UPDATE and DELETE on a log
table takes it shared (in the guard trigger) and sealing takes it exclusive.
So a seal waits for every transaction still writing that organization's logs,
whichever database role runs it: no row can commit inside a range already
sealed, and no update or delete can race a seal. The
functions here hold every hash, so the gateway and the backend hash alike:

    ai_gateway_log_row_hash_<type>(row)   one row
    ai_gateway_log_batch(type, org, after, through)
                                          count and hash of a range, rows still
                                          there plus rows removed with a record
    ai_gateway_seal_logs(org, type, settle, max_rows)
                                          seal the next settled rows

Triggers on the three log tables:

* INSERT takes the shared lock above and nothing else.
* UPDATE of a sealed row is refused.
* DELETE needs the setting verifywise.gateway_log_delete. With 'retention' only
  rows at or below the organization's latest prune checkpoint may go (the
  retention purges write it, and only for whole seals older than the cutoff).
  With any other reason (demo data removal) a sealed row's hash is first kept
  in ai_gateway_log_removals, so verification still adds up and shows the
  removal. Rows of a deleted organization may always go.

Seals, prune checkpoints and removals are append-only (UPDATE and DELETE are
refused, except when the organization itself is deleted).

The foreign keys from the log tables to users, endpoints, virtual keys,
guardrails, agent keys and MCP servers were ON DELETE SET NULL: deleting one of
those rewrote old log rows and would break their seals. They are dropped, so a
log row keeps the id it was written with. organization_id keeps its key.

The row hash covers a fixed column list. A later migration that adds a column
to a log table leaves it out of the hash unless it adds a new hash version.

Revision ID: a0022
Revises: a0021
Create Date: 2026-12-15
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a0022"
down_revision: Union[str, None] = "a0021"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# log type -> (table, row hash function, hashed columns)
LOG_TABLES = {
    "spend": (
        "ai_gateway_spend_logs",
        "ai_gateway_log_row_hash_spend",
        [
            "id", "organization_id", "endpoint_id", "user_id", "virtual_key_id",
            "model", "provider", "prompt_tokens", "completion_tokens",
            "total_tokens", "cost_usd", "latency_ms", "status_code", "metadata",
            "request_messages", "response_text", "error_message",
            "agent_run_id", "agent_run_path",
        ],
    ),
    "guardrail": (
        "ai_gateway_guardrail_logs",
        "ai_gateway_log_row_hash_guardrail",
        [
            "id", "organization_id", "guardrail_id", "endpoint_id", "user_id",
            "guardrail_type", "action_taken", "matched_text", "entity_type",
            "execution_time_ms",
        ],
    ),
    "agent_control": (
        "ai_gateway_mcp_audit_logs",
        "ai_gateway_log_row_hash_agent_control",
        [
            "id", "organization_id", "agent_key_id", "server_id", "tool_name",
            "arguments", "result_status", "result_summary", "is_error",
            "latency_ms", "session_id", "metadata", "tool_use_id",
            "result_response", "result_truncated", "events", "agent_run_id",
            "agent_run_path", "matched_rule_id", "matched_rule_name",
        ],
    ),
}

# Foreign keys dropped from the log tables: (table, column).
DROPPED_FKS = [
    ("ai_gateway_spend_logs", "endpoint_id", "ai_gateway_endpoints"),
    ("ai_gateway_spend_logs", "user_id", "users"),
    ("ai_gateway_spend_logs", "virtual_key_id", "ai_gateway_virtual_keys"),
    ("ai_gateway_guardrail_logs", "guardrail_id", "ai_gateway_guardrails"),
    ("ai_gateway_guardrail_logs", "endpoint_id", "ai_gateway_endpoints"),
    ("ai_gateway_guardrail_logs", "user_id", "users"),
    ("ai_gateway_mcp_audit_logs", "agent_key_id", "ai_gateway_mcp_agent_keys"),
    ("ai_gateway_mcp_audit_logs", "server_id", "ai_gateway_mcp_servers"),
]

HASH_SQL = "encode(sha256(convert_to({}, 'UTF8')), 'hex')"


def _row_hash_function(table: str, fn: str, columns: list[str]) -> str:
    # jsonb text is canonical (keys sorted, no insignificant whitespace), and
    # created_at goes in as epoch seconds so the session time zone never
    # changes the hash.
    pairs = ", ".join(f"'{c}', r.{c}" for c in columns)
    body = HASH_SQL.format(
        f"jsonb_build_object({pairs}, 'created_at', extract(epoch FROM r.created_at))::text"
    )
    return f"""
        CREATE OR REPLACE FUNCTION {fn}(r {table}) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$ SELECT {body} $$
    """


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")

    for table, column, referenced in DROPPED_FKS:
        # Inline constraints have generated names: find them by column.
        op.execute(
            f"""
            DO $$
            DECLARE c record;
            BEGIN
              FOR c IN
                SELECT con.conname
                FROM pg_constraint con
                JOIN pg_attribute a
                  ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
                WHERE con.contype = 'f'
                  AND con.conrelid = to_regclass('{table}')
                  AND con.confrelid = to_regclass('{referenced}')
                  AND a.attname = '{column}'
              LOOP
                EXECUTE format('ALTER TABLE {table} DROP CONSTRAINT %I', c.conname);
              END LOOP;
            END $$
            """
        )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_log_seals (
            id BIGSERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            log_type VARCHAR(16) NOT NULL
                CHECK (log_type IN ('spend', 'guardrail', 'agent_control')),
            seq INTEGER NOT NULL CHECK (seq >= 1),
            after_id BIGINT NOT NULL,
            through_id BIGINT NOT NULL,
            row_count INTEGER NOT NULL CHECK (row_count >= 1),
            first_created_at TIMESTAMP WITH TIME ZONE NOT NULL,
            last_created_at TIMESTAMP WITH TIME ZONE NOT NULL,
            batch_hash CHAR(64) NOT NULL,
            prev_seal_hash CHAR(64) NOT NULL,
            seal_hash CHAR(64) NOT NULL,
            hash_version SMALLINT NOT NULL DEFAULT 1,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            CHECK (through_id > after_id),
            UNIQUE (organization_id, log_type, seq)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_log_prune_checkpoints (
            id BIGSERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            log_type VARCHAR(16) NOT NULL
                CHECK (log_type IN ('spend', 'guardrail', 'agent_control')),
            through_seq INTEGER NOT NULL,
            through_id BIGINT NOT NULL,
            cutoff TIMESTAMP WITH TIME ZONE NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_log_prune_org_type "
        "ON ai_gateway_log_prune_checkpoints (organization_id, log_type, through_seq DESC)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ai_gateway_log_removals (
            id BIGSERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            log_type VARCHAR(16) NOT NULL
                CHECK (log_type IN ('spend', 'guardrail', 'agent_control')),
            row_id BIGINT NOT NULL,
            row_hash CHAR(64) NOT NULL,
            reason VARCHAR(64) NOT NULL,
            removed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            UNIQUE (log_type, row_id)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_gw_log_removals_org_type "
        "ON ai_gateway_log_removals (organization_id, log_type, row_id)"
    )

    for table, fn, columns in LOG_TABLES.values():
        op.execute(_row_hash_function(table, fn, columns))

    # Count, hash and newest created_at of one organization's rows in
    # (after_id, through_id]: the rows still in the table plus the rows removed
    # with a record. Empty ranges hash the empty string.
    agg = HASH_SQL.format("coalesce(string_agg(h, ',' ORDER BY id), '')")
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION ai_gateway_log_batch(
            p_type text, p_org integer, p_after bigint, p_through bigint,
            OUT row_count integer, OUT batch_hash text,
            OUT first_created_at timestamptz, OUT last_created_at timestamptz
        )
        LANGUAGE plpgsql STABLE
        SET search_path = verifywise
        AS $fn$
        DECLARE
            v_table text;
            v_fn text;
        BEGIN
            v_table := CASE p_type
                WHEN 'spend' THEN 'ai_gateway_spend_logs'
                WHEN 'guardrail' THEN 'ai_gateway_guardrail_logs'
                WHEN 'agent_control' THEN 'ai_gateway_mcp_audit_logs'
            END;
            IF v_table IS NULL THEN
                RAISE EXCEPTION 'unknown log type %', p_type;
            END IF;
            v_fn := 'ai_gateway_log_row_hash_' || p_type;
            EXECUTE format(
                $q$
                SELECT count(*)::integer, {agg}, min(created_at), max(created_at)
                FROM (
                    SELECT t.id, %1$I(t) AS h, t.created_at
                    FROM %2$I t
                    WHERE t.organization_id = $1 AND t.id > $2 AND t.id <= $3
                    UNION ALL
                    SELECT r.row_id, r.row_hash::text, NULL
                    FROM ai_gateway_log_removals r
                    WHERE r.organization_id = $1 AND r.log_type = $4
                      AND r.row_id > $2 AND r.row_id <= $3
                ) x
                $q$, v_fn, v_table)
            INTO row_count, batch_hash, first_created_at, last_created_at
            USING p_org, p_after, p_through, p_type;
        END
        $fn$
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_gateway_log_seal_hash(
            p_prev text, p_org integer, p_type text, p_seq integer,
            p_after bigint, p_through bigint, p_count integer,
            p_last timestamptz, p_batch text
        ) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$
            SELECT encode(sha256(convert_to(concat_ws('|',
                p_prev, p_org, p_type, p_seq, p_after, p_through, p_count,
                extract(epoch FROM p_last), p_batch), 'UTF8')), 'hex')
        $$
        """
    )

    # Seals the next settled rows of one organization and log type; returns the
    # number of rows sealed (0 when nothing has settled, or when writers held
    # the lock for 5 seconds: the next run tries again). A row has settled when
    # it was written before now() - p_settle. The exclusive advisory lock waits
    # for every transaction still writing these logs (they hold it shared from
    # the guard trigger), so a row not yet committed can never fall inside a
    # seal, and one seal of an organization and type runs at a time.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_gateway_seal_logs(
            p_org integer, p_type text, p_settle interval, p_max_rows integer
        ) RETURNS integer
        LANGUAGE plpgsql VOLATILE
        SET search_path = verifywise
        AS $fn$
        DECLARE
            v_table text;
            v_last record;
            v_after bigint := 0;
            v_prev text := repeat('0', 64);
            v_seq integer := 1;
            v_cutoff timestamptz;
            v_first_unsettled bigint;
            v_through bigint;
            b record;
        BEGIN
            v_table := CASE p_type
                WHEN 'spend' THEN 'ai_gateway_spend_logs'
                WHEN 'guardrail' THEN 'ai_gateway_guardrail_logs'
                WHEN 'agent_control' THEN 'ai_gateway_mcp_audit_logs'
            END;
            IF v_table IS NULL THEN
                RAISE EXCEPTION 'unknown log type %', p_type;
            END IF;

            PERFORM set_config('lock_timeout', '5s', true);
            BEGIN
                PERFORM pg_advisory_xact_lock(9102, hashtext(p_org::text || ':' || p_type));
            EXCEPTION WHEN lock_not_available THEN
                RETURN 0;
            END;
            PERFORM set_config('lock_timeout', '0', true);

            SELECT seq, through_id, seal_hash INTO v_last
            FROM ai_gateway_log_seals
            WHERE organization_id = p_org AND log_type = p_type
            ORDER BY seq DESC LIMIT 1;
            IF FOUND THEN
                v_after := v_last.through_id;
                v_prev := v_last.seal_hash;
                v_seq := v_last.seq + 1;
            END IF;

            v_cutoff := clock_timestamp() - p_settle;

            EXECUTE format(
                'SELECT min(id) FROM %I WHERE organization_id = $1 AND id > $2'
                ' AND created_at >= $3', v_table)
            INTO v_first_unsettled USING p_org, v_after, v_cutoff;

            EXECUTE format(
                'SELECT max(id) FROM (SELECT id FROM %I WHERE organization_id = $1'
                ' AND id > $2 AND ($3::bigint IS NULL OR id < $3)'
                ' ORDER BY id LIMIT $4) x', v_table)
            INTO v_through USING p_org, v_after, v_first_unsettled, p_max_rows;
            IF v_through IS NULL THEN
                RETURN 0;
            END IF;

            SELECT * INTO b FROM ai_gateway_log_batch(p_type, p_org, v_after, v_through);
            IF b.row_count = 0 OR b.last_created_at IS NULL THEN
                RETURN 0;
            END IF;

            INSERT INTO ai_gateway_log_seals (
                organization_id, log_type, seq, after_id, through_id, row_count,
                first_created_at, last_created_at, batch_hash, prev_seal_hash, seal_hash
            ) VALUES (
                p_org, p_type, v_seq, v_after, v_through, b.row_count,
                b.first_created_at, b.last_created_at, b.batch_hash, v_prev,
                ai_gateway_log_seal_hash(v_prev, p_org, p_type, v_seq, v_after,
                    v_through, b.row_count, b.last_created_at, b.batch_hash)
            );
            RETURN b.row_count;
        END
        $fn$
        """
    )

    # Guard on the log tables. TG_ARGV[0] is the log type.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_gateway_log_guard() RETURNS trigger
        LANGUAGE plpgsql
        SET search_path = verifywise
        AS $fn$
        DECLARE
            v_type text := TG_ARGV[0];
            v_sealed bigint;
            v_pruned bigint;
            v_reason text;
            v_hash text;
            v_org integer;
        BEGIN
            -- Shared with every other writer, exclusive against sealing (see
            -- ai_gateway_seal_logs). Each later statement reads a fresh
            -- snapshot, so a seal that committed while this waited is seen.
            v_org := CASE WHEN TG_OP = 'INSERT' THEN NEW.organization_id ELSE OLD.organization_id END;
            PERFORM pg_advisory_xact_lock_shared(9102, hashtext(v_org::text || ':' || v_type));
            IF TG_OP = 'INSERT' THEN
                RETURN NEW;
            END IF;

            SELECT through_id INTO v_sealed
            FROM ai_gateway_log_seals
            WHERE organization_id = OLD.organization_id AND log_type = v_type
            ORDER BY seq DESC LIMIT 1;

            IF TG_OP = 'UPDATE' THEN
                IF v_sealed IS NOT NULL AND OLD.id <= v_sealed THEN
                    RAISE EXCEPTION 'AI Gateway log row % is sealed and cannot be changed', OLD.id
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN NEW;
            END IF;

            -- DELETE
            IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.organization_id) THEN
                RETURN OLD;
            END IF;
            v_reason := nullif(current_setting('verifywise.gateway_log_delete', true), '');
            IF v_reason IS NULL THEN
                RAISE EXCEPTION 'AI Gateway logs are deleted only by retention or a recorded removal'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_reason = 'retention' THEN
                SELECT through_id INTO v_pruned
                FROM ai_gateway_log_prune_checkpoints
                WHERE organization_id = OLD.organization_id AND log_type = v_type
                ORDER BY through_seq DESC LIMIT 1;
                IF v_pruned IS NULL OR OLD.id > v_pruned THEN
                    RAISE EXCEPTION 'AI Gateway log row % is not covered by a retention checkpoint', OLD.id
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
                RETURN OLD;
            END IF;
            IF v_sealed IS NOT NULL AND OLD.id <= v_sealed THEN
                EXECUTE format('SELECT %I($1)', 'ai_gateway_log_row_hash_' || v_type)
                    INTO v_hash USING OLD;
                INSERT INTO ai_gateway_log_removals
                    (organization_id, log_type, row_id, row_hash, reason)
                VALUES (OLD.organization_id, v_type, OLD.id, v_hash, left(v_reason, 64));
            END IF;
            RETURN OLD;
        END
        $fn$
        """
    )
    for log_type, (table, _fn, _cols) in LOG_TABLES.items():
        op.execute(f"DROP TRIGGER IF EXISTS {table}_seal_guard ON {table}")
        op.execute(
            f"""
            CREATE TRIGGER {table}_seal_guard
            BEFORE INSERT OR UPDATE OR DELETE ON {table}
            FOR EACH ROW EXECUTE FUNCTION ai_gateway_log_guard('{log_type}')
            """
        )

    # A prune checkpoint must end on a seal, and that seal and every earlier
    # one must be older than the cutoff, which is at least a day old (the
    # shortest period the gateway accepts).
    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_gateway_log_prune_check() RETURNS trigger
        LANGUAGE plpgsql
        SET search_path = verifywise
        AS $fn$
        BEGIN
            IF NEW.cutoff > now() - interval '1 day' THEN
                RAISE EXCEPTION 'retention cutoff must be at least a day old';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM ai_gateway_log_seals
                WHERE organization_id = NEW.organization_id AND log_type = NEW.log_type
                  AND seq = NEW.through_seq AND through_id = NEW.through_id
            ) OR EXISTS (
                SELECT 1 FROM ai_gateway_log_seals
                WHERE organization_id = NEW.organization_id AND log_type = NEW.log_type
                  AND seq <= NEW.through_seq AND last_created_at >= NEW.cutoff
            ) THEN
                RAISE EXCEPTION 'retention checkpoint must end on a seal older than its cutoff';
            END IF;
            RETURN NEW;
        END
        $fn$
        """
    )
    op.execute(
        "DROP TRIGGER IF EXISTS ai_gateway_log_prune_checkpoints_check "
        "ON ai_gateway_log_prune_checkpoints"
    )
    op.execute(
        """
        CREATE TRIGGER ai_gateway_log_prune_checkpoints_check
        BEFORE INSERT ON ai_gateway_log_prune_checkpoints
        FOR EACH ROW EXECUTE FUNCTION ai_gateway_log_prune_check()
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_gateway_log_append_only() RETURNS trigger
        LANGUAGE plpgsql
        SET search_path = verifywise
        AS $fn$
        BEGIN
            IF TG_OP = 'DELETE'
               AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.organization_id) THEN
                RETURN OLD;
            END IF;
            RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
                USING ERRCODE = 'integrity_constraint_violation';
        END
        $fn$
        """
    )
    for table in (
        "ai_gateway_log_seals",
        "ai_gateway_log_prune_checkpoints",
        "ai_gateway_log_removals",
    ):
        op.execute(f"DROP TRIGGER IF EXISTS {table}_append_only ON {table}")
        op.execute(
            f"""
            CREATE TRIGGER {table}_append_only
            BEFORE UPDATE OR DELETE ON {table}
            FOR EACH ROW EXECUTE FUNCTION ai_gateway_log_append_only()
            """
        )

    # Sealing, verifying and pruning read one organization's rows by id
    # range. Built concurrently, so the log tables stay writable while the
    # large ones are indexed (each statement commits on its own).
    with op.get_context().autocommit_block():
        op.execute("SET search_path TO verifywise")
        for table, _fn, _cols in LOG_TABLES.values():
            op.execute(
                f"CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_{table}_org_id "
                f"ON {table} (organization_id, id)"
            )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")
    for table, _fn, _cols in LOG_TABLES.values():
        op.execute(f"DROP TRIGGER IF EXISTS {table}_seal_guard ON {table}")
        op.execute(f"DROP INDEX IF EXISTS idx_{table}_org_id")
    op.execute("DROP TABLE IF EXISTS ai_gateway_log_removals")
    op.execute("DROP TABLE IF EXISTS ai_gateway_log_prune_checkpoints")
    op.execute("DROP TABLE IF EXISTS ai_gateway_log_seals")
    op.execute("DROP FUNCTION IF EXISTS ai_gateway_log_append_only()")
    op.execute("DROP FUNCTION IF EXISTS ai_gateway_log_prune_check()")
    op.execute("DROP FUNCTION IF EXISTS ai_gateway_log_guard()")
    op.execute("DROP FUNCTION IF EXISTS ai_gateway_seal_logs(integer, text, interval, integer)")
    op.execute(
        "DROP FUNCTION IF EXISTS ai_gateway_log_seal_hash("
        "text, integer, text, integer, bigint, bigint, integer, timestamptz, text)"
    )
    op.execute("DROP FUNCTION IF EXISTS ai_gateway_log_batch(text, integer, bigint, bigint)")
    for table, fn, _cols in LOG_TABLES.values():
        op.execute(f"DROP FUNCTION IF EXISTS {fn}({table})")
    # The keys come back NOT VALID: rows written while they were gone may
    # name a user, endpoint or key that no longer exists.
    for table, column, referenced in DROPPED_FKS:
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT {table}_{column}_fkey "
            f"FOREIGN KEY ({column}) REFERENCES {referenced}(id) ON DELETE SET NULL NOT VALID"
        )
