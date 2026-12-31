"""guardrail rules have a side, detections a direction

ai_gateway_guardrails.scope says what a rule checks: 'input' (prompts),
'output' (answers) or 'both'. The column exists since a0001, but nothing read
it: every rule checked prompts, whatever its scope said. So the UPDATE to
'input' keeps what each rule does today, and a rule that happened to hold
another value does not start to check answers, or stop checking prompts, with
the upgrade.

ai_gateway_guardrail_logs.direction says where a detection was: 'input' or
'output'. Rows written before were all in prompts.

The guardrail log is sealed (a0022): seals hold the hash of each row, and the
locked copy (a0024) the text that hash covers. `direction` is part of both only
when it is not 'input'. A row with 'input' therefore has the text and hash it
had before this migration, so older seals still verify, and a change of the
value in either direction changes the hash.

A rollback (downgrade) refuses to run while the log has rows with 'output':
without the column their hash would change and their seals would break. It
keeps the scope of the rules, but the older gateway does not read it: every
active rule checks prompts again, those for answers too.

Revision ID: a0031
Revises: a0030
Create Date: 2026-12-31
"""

import importlib.util
from pathlib import Path
from typing import Sequence, Union

from alembic import op

revision: str = "a0031"
down_revision: Union[str, None] = "a0030"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _load_migration(filename: str):
    # Alembic version files are not a package: load them by path.
    path = Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(f"_vw_gateway_a0031_{path.stem}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_a0022 = _load_migration("a0022_log_seals.py")
_a0024 = _load_migration("a0024_log_export.py")

LOG_TYPE = "guardrail"
LOG_TABLE, ROW_HASH_FUNCTION, HASHED_COLUMNS = _a0022.LOG_TABLES[LOG_TYPE]
RULES_TABLE = "ai_gateway_guardrails"
SCOPE_CHECK = f"{RULES_TABLE}_scope_check"


def _row_functions() -> list[str]:
    """The hash and the text function as a0022 and a0024 create them."""
    return [
        _a0022._row_hash_function(LOG_TABLE, ROW_HASH_FUNCTION, HASHED_COLUMNS),
        _a0024._row_text_function(LOG_TYPE, LOG_TABLE, HASHED_COLUMNS),
    ]


def _with_direction(sql: str) -> str:
    """The function with direction in the row's text, unless it is 'input'."""
    row_text = _a0024._row_text_sql(HASHED_COLUMNS)
    if sql.count(row_text) != 1:
        raise RuntimeError("row text expression not found in the function")
    row = row_text.removesuffix("::text")
    return sql.replace(
        row_text,
        f"({row} || CASE WHEN r.direction IS DISTINCT FROM 'input' "
        "THEN jsonb_build_object('direction', r.direction) ELSE '{}'::jsonb END)::text",
    )


def upgrade() -> None:
    op.execute("SET search_path TO verifywise")

    # The log before the rules, the order in which the Logs page reads them: the
    # other way round the two can deadlock. The rules are then not locked either
    # while the log is scanned for the new column's CHECK.
    op.execute(
        f"ALTER TABLE {LOG_TABLE} ADD COLUMN direction VARCHAR(10) NOT NULL DEFAULT 'input' "
        f"CONSTRAINT {LOG_TABLE}_direction_check CHECK (direction IN ('input', 'output'))"
    )
    for sql in _row_functions():
        op.execute(_with_direction(sql))

    # Locked before the UPDATE: a rule being saved could otherwise wait for a row
    # changed here while the ALTER waits for that save.
    op.execute(f"LOCK TABLE {RULES_TABLE} IN ACCESS EXCLUSIVE MODE")
    op.execute(f"UPDATE {RULES_TABLE} SET scope = 'input' WHERE scope <> 'input'")
    op.execute(
        f"ALTER TABLE {RULES_TABLE} ADD CONSTRAINT {SCOPE_CHECK} "
        "CHECK (scope IN ('input', 'output', 'both'))"
    )


def downgrade() -> None:
    op.execute("SET search_path TO verifywise")

    # Locked first, so that no detection is written between the check and the
    # drop, and before the rules, as in upgrade().
    op.execute(f"LOCK TABLE {LOG_TABLE} IN ACCESS EXCLUSIVE MODE")
    op.execute(
        f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM {LOG_TABLE} WHERE direction <> 'input') THEN
            RAISE EXCEPTION '{LOG_TABLE} still has detections in answers (direction output)';
          END IF;
        END $$
        """
    )
    for sql in _row_functions():
        op.execute(sql)
    # Its CHECK goes with it.
    op.execute(f"ALTER TABLE {LOG_TABLE} DROP COLUMN direction")
    op.execute(f"ALTER TABLE {RULES_TABLE} DROP CONSTRAINT {SCOPE_CHECK}")
