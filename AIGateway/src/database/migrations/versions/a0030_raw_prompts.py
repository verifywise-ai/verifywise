"""store of original prompts: table and fourth sealed log type

ai_gateway_raw_prompts holds the prompt as the user sent it, encrypted, for
organizations that switch the store on (off by default). The other logs then
hold redacted text and point here by `ref`. `content` is base64 of nonce,
encrypted text and tag: as BYTEA its text form, which the seal hashes, would
depend on a session setting. created_at is the time of the insert, from which
sealing counts its hour; requested_at is the time of the request.

The table is sealed like the other logs (a0022) as log type raw_prompt. It has
the guard trigger, a row hash and a row text (a0024) over every column, and
ai_gateway_log_batch, ai_gateway_seal_logs and the log_type CHECKs know the new
type. The hashes of the old types do not change. The seal covers the encrypted
text, so verification needs no key.

requested_at is hashed as epoch seconds, as created_at is: the JSON text of a
timestamp depends on the session time zone, and a seal made by the gateway
would not verify in a session with another one.

A rollback (downgrade) refuses to run while the table has rows, or while seals,
checkpoints, removals or export progress of the type exist. Progress rows with
nothing copied are deleted instead.

Revision ID: a0030
Revises: a0029
Create Date: 2026-12-24
"""

import importlib.util
from pathlib import Path
from typing import Sequence, Union

from alembic import op

revision: str = "a0030"
down_revision: Union[str, None] = "a0029"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _load_migration(filename: str):
    # Alembic version files are not a package: load them by path.
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(f"_vw_gateway_a0030_{path.stem}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_a0022 = _load_migration("a0022_log_seals.py")
_a0024 = _load_migration("a0024_log_export.py")

LOG_TYPE = "raw_prompt"
TABLE = "ai_gateway_raw_prompts"
ROW_HASH_FUNCTION = f"ai_gateway_log_row_hash_{LOG_TYPE}"
# Every column but created_at, which the hash and text helpers add.
HASHED_COLUMNS = [
    "id", "organization_id", "ref", "source", "endpoint_id", "model",
    "virtual_key_id", "user_id", "agent_run_id", "guardrail_outcome",
    "incomplete", "key_fingerprint", "content", "requested_at",
]

GATEWAY_TYPES = tuple(_a0022.LOG_TABLES)
# Tables with a CHECK on log_type -> the types they took before this migration.
TYPED_TABLES = {
    "ai_gateway_log_seals": GATEWAY_TYPES,
    "ai_gateway_log_prune_checkpoints": GATEWAY_TYPES,
    "ai_gateway_log_removals": GATEWAY_TYPES,
    "ai_gateway_log_exports": (*GATEWAY_TYPES, "audit_ledger"),
}

# The line this migration adds to the type -> table CASE of the two functions
# below. The rest of their text is a0022's.
NEW_CASE_ARM = f"                WHEN '{LOG_TYPE}' THEN '{TABLE}'\n"


def _epoch_requested_at(sql: str) -> str:
    """The helpers' SQL with requested_at as epoch seconds, like created_at."""
    pair = "'requested_at', r.requested_at"
    if sql.count(pair) != 1:
        raise RuntimeError("requested_at not found in the row expression")
    return sql.replace(pair, "'requested_at', extract(epoch FROM r.requested_at)")


def _log_batch_function(arm: str) -> str:
    agg = _a0022.HASH_SQL.format("coalesce(string_agg(h, ',' ORDER BY id), '')")
    return f"""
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
{arm}            END;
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


def _seal_logs_function(arm: str) -> str:
    return f"""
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
{arm}            END;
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


def _set_log_types(table: str, log_types: tuple[str, ...]) -> None:
    # a0022 and a0024 created the CHECKs inline, so their names were generated:
    # drop every CHECK on the column, whatever it is called.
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
            WHERE con.contype = 'c'
              AND con.conrelid = to_regclass('{table}')
              AND a.attname = 'log_type'
          LOOP
            EXECUTE format('ALTER TABLE {table} DROP CONSTRAINT %I', c.conname);
          END LOOP;
        END $$
        """
    )
    names = ", ".join(f"'{t}'" for t in log_types)
    op.execute(
        f"ALTER TABLE {table} ADD CONSTRAINT {table}_log_type_check CHECK (log_type IN ({names}))"
    )


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")

    # No foreign key but the organization's: a log row keeps the ids it was
    # written with (a0022). model and agent_run_id are as wide as in
    # ai_gateway_spend_logs.
    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS {TABLE} (
            id BIGSERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL
                REFERENCES organizations(id) ON DELETE CASCADE,
            ref UUID NOT NULL,
            source VARCHAR(8) NOT NULL CHECK (source IN ('api', 'app')),
            endpoint_id INTEGER,
            model VARCHAR(255),
            virtual_key_id INTEGER,
            user_id INTEGER,
            agent_run_id TEXT,
            guardrail_outcome VARCHAR(8) NOT NULL
                CHECK (guardrail_outcome IN ('allowed', 'blocked')),
            incomplete BOOLEAN NOT NULL DEFAULT false,
            key_fingerprint VARCHAR(16) NOT NULL,
            content TEXT NOT NULL,
            requested_at TIMESTAMP WITH TIME ZONE NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            UNIQUE (organization_id, ref)
        )
        """
    )
    # Encrypted text does not compress: skip the attempt.
    op.execute(f"ALTER TABLE {TABLE} ALTER COLUMN content SET STORAGE EXTERNAL")
    op.execute(
        f"CREATE INDEX IF NOT EXISTS idx_{TABLE}_org_id ON {TABLE} (organization_id, id DESC)"
    )

    op.execute(
        _epoch_requested_at(_a0022._row_hash_function(TABLE, ROW_HASH_FUNCTION, HASHED_COLUMNS))
    )
    op.execute(_epoch_requested_at(_a0024._row_text_function(LOG_TYPE, TABLE, HASHED_COLUMNS)))
    op.execute(_log_batch_function(NEW_CASE_ARM))
    op.execute(_seal_logs_function(NEW_CASE_ARM))
    for table, log_types in TYPED_TABLES.items():
        _set_log_types(table, (*log_types, LOG_TYPE))

    op.execute(f"DROP TRIGGER IF EXISTS {TABLE}_seal_guard ON {TABLE}")
    op.execute(
        f"""
        CREATE TRIGGER {TABLE}_seal_guard
        BEFORE INSERT OR UPDATE OR DELETE ON {TABLE}
        FOR EACH ROW EXECUTE FUNCTION ai_gateway_log_guard('{LOG_TYPE}')
        """
    )

    # raw_prompt_retention_days NULL keeps the prompts indefinitely.
    op.execute(
        """
        ALTER TABLE ai_gateway_guardrail_settings
            ADD COLUMN IF NOT EXISTS store_raw_prompts BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS raw_prompt_retention_days INTEGER NULL
                CHECK (raw_prompt_retention_days BETWEEN 1 AND 3650),
            ADD COLUMN IF NOT EXISTS raw_prompts_not_stored INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS raw_prompts_not_stored_at TIMESTAMP WITH TIME ZONE NULL
        """
    )


def _refuse_while_rows(table: str, condition: str, what: str) -> None:
    op.execute(
        f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM {table} WHERE {condition}) THEN
            RAISE EXCEPTION '{table} still has {what}';
          END IF;
        END $$
        """
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")

    # Locked first, so that no prompt is written between the check and the drop.
    op.execute(f"LOCK TABLE {TABLE} IN ACCESS EXCLUSIVE MODE")
    _refuse_while_rows(TABLE, "true", "rows")
    # A copy run that failed writes a progress row for every organization and
    # type. One that holds nothing copied does not block the rollback.
    op.execute(
        f"""
        DELETE FROM ai_gateway_log_exports
        WHERE log_type = '{LOG_TYPE}'
          AND exported_through = 0 AND rows_pruned_before_copy = 0
        """
    )
    for table in TYPED_TABLES:
        _refuse_while_rows(table, f"log_type = '{LOG_TYPE}'", f"{LOG_TYPE} rows")

    op.execute(
        """
        ALTER TABLE ai_gateway_guardrail_settings
            DROP COLUMN IF EXISTS store_raw_prompts,
            DROP COLUMN IF EXISTS raw_prompt_retention_days,
            DROP COLUMN IF EXISTS raw_prompts_not_stored,
            DROP COLUMN IF EXISTS raw_prompts_not_stored_at
        """
    )
    for table, log_types in TYPED_TABLES.items():
        _set_log_types(table, log_types)
    op.execute(_seal_logs_function(""))
    op.execute(_log_batch_function(""))
    op.execute(f"DROP FUNCTION IF EXISTS ai_gateway_log_row_text_{LOG_TYPE}({TABLE})")
    op.execute(f"DROP FUNCTION IF EXISTS {ROW_HASH_FUNCTION}({TABLE})")
    op.execute(f"DROP TABLE IF EXISTS {TABLE}")
