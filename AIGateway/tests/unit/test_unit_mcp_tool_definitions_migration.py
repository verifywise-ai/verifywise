"""Migration a0027: tool definitions, review columns and the rollback guard.

There is no database in CI, so the statements are recorded instead of run.
"""

import importlib.util
import re
from pathlib import Path

import pytest

MIGRATION = (
    Path(__file__).resolve().parents[2]
    / "src/database/migrations/versions/a0027_mcp_tool_definitions.py"
)


@pytest.fixture
def migration():
    spec = importlib.util.spec_from_file_location("a0027_under_test", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _record(migration, monkeypatch, direction: str) -> list[str]:
    """The statements of upgrade() or downgrade(), with whitespace collapsed."""
    statements: list[str] = []
    monkeypatch.setattr(
        migration.op,
        "execute",
        lambda sql: statements.append(re.sub(r"\s+", " ", str(sql)).strip()),
        raising=False,
    )
    getattr(migration, direction)()
    return statements


def _index(statements: list[str], prefix: str) -> int:
    matches = [i for i, sql in enumerate(statements) if sql.startswith(prefix)]
    assert len(matches) == 1, f"expected one statement starting with {prefix!r}"
    return matches[0]


def test_revision_chain(migration):
    assert migration.revision == "a0027"
    assert migration.down_revision == "a0026"


def test_upgrade_adds_the_server_columns(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "upgrade")
    sql = statements[_index(statements, "ALTER TABLE ai_gateway_mcp_servers")]
    assert "on_tool_change VARCHAR(10) NOT NULL DEFAULT 'hold'" in sql
    assert "CHECK (on_tool_change IN ('hold', 'alert'))" in sql
    for column in (
        "baseline_at",
        "last_tool_check_at",
        "last_tool_check_attempt_at",
        "last_tool_notice_at",
    ):
        assert f"{column} TIMESTAMP WITH TIME ZONE" in sql


def test_upgrade_creates_the_definitions_table(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "upgrade")
    sql = statements[
        _index(statements, "CREATE TABLE IF NOT EXISTS ai_gateway_mcp_tool_definitions")
    ]
    for fragment in (
        "id SERIAL PRIMARY KEY",
        "organization_id INTEGER NOT NULL",
        "tool_id INTEGER NOT NULL REFERENCES ai_gateway_mcp_tools(id) ON DELETE CASCADE",
        "definition_hash VARCHAR(64),",
        "definition JSONB NOT NULL",
        "first_offered_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()",
        "announced_at TIMESTAMP WITH TIME ZONE,",
        "decision VARCHAR(10) CHECK (decision IN ('approved', 'rejected'))",
        "decided_by INTEGER",
        "decided_at TIMESTAMP WITH TIME ZONE",
        "from_upgrade BOOLEAN NOT NULL DEFAULT FALSE",
        "UNIQUE (tool_id, definition_hash)",
    ):
        assert fragment in sql
    index = statements[_index(statements, "CREATE INDEX IF NOT EXISTS idx_gw_mcp_tool_def_org_tool")]
    assert "ON ai_gateway_mcp_tool_definitions(organization_id, tool_id)" in index


def test_upgrade_adds_the_tool_columns_after_the_table(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "upgrade")
    tools = _index(statements, "ALTER TABLE ai_gateway_mcp_tools")
    assert tools > _index(statements, "CREATE TABLE")
    sql = statements[tools]
    assert "review_state VARCHAR(10) NOT NULL DEFAULT 'approved'" in sql
    assert "CHECK (review_state IN ('approved', 'changed', 'new', 'rejected'))" in sql
    for column in ("approved_definition_id", "offered_definition_id"):
        assert (
            f"{column} INTEGER REFERENCES ai_gateway_mcp_tool_definitions(id) ON DELETE SET NULL"
            in sql
        )
    assert "hold_on_change BOOLEAN NOT NULL DEFAULT false" in sql
    assert "logged_at JSONB" in sql and "logged_at JSONB NOT NULL" not in sql


@pytest.mark.parametrize("which", ["approved", "offered"])
def test_the_references_to_a_definition_are_indexed(migration, monkeypatch, which):
    """Deleting a definition looks up the tools that point at it."""
    name = f"idx_gw_mcp_tool_{which}_def"
    statements = _record(migration, monkeypatch, "upgrade")
    index = _index(statements, f"CREATE INDEX IF NOT EXISTS {name} ")
    assert index > _index(statements, "ALTER TABLE ai_gateway_mcp_tools")
    column = f"{which}_definition_id"
    assert f"ON ai_gateway_mcp_tools({column}) WHERE {column} IS NOT NULL" in statements[index]

    statements = _record(migration, monkeypatch, "downgrade")
    assert _index(statements, f"DROP INDEX IF EXISTS {name}") < _index(
        statements, "ALTER TABLE ai_gateway_mcp_tools"
    )


def test_upgrade_accepts_the_existing_tools(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "upgrade")
    insert = _index(statements, "INSERT INTO ai_gateway_mcp_tool_definitions")
    point = _index(statements, "UPDATE ai_gateway_mcp_tools")
    baseline = _index(statements, "UPDATE ai_gateway_mcp_servers")
    assert _index(statements, "ALTER TABLE ai_gateway_mcp_tools") < insert < point

    assert (
        "jsonb_build_object( 'name', t.tool_name, 'description', t.description, "
        "'inputSchema', t.input_schema )" in statements[insert]
    )
    assert "decided_at, from_upgrade)" in statements[insert]
    assert "'approved', NOW(), TRUE" in statements[insert]
    # The hash and the person stay NULL, and inactive tools are included.
    assert "definition_hash" not in statements[insert]
    assert "decided_by" not in statements[insert]
    assert "is_active" not in statements[insert]

    assert "approved_definition_id = d.id" in statements[point]
    assert "offered_definition_id = d.id" in statements[point]
    assert "baseline_at = NOW()" in statements[baseline]
    assert "EXISTS" in statements[baseline]


def test_downgrade_deactivates_held_tools_before_dropping(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "downgrade")
    assert statements[0] == "SET search_path TO verifywise"
    guard = statements[1]
    assert guard.startswith("UPDATE ai_gateway_mcp_tools")
    assert "SET is_active = false" in guard
    assert "review_state IN ('new', 'rejected')" in guard
    assert "review_state = 'changed'" in guard
    assert "hold_on_change" in guard
    assert "on_tool_change <> 'alert'" in guard
    assert "DROP" not in guard


def test_downgrade_drops_everything_the_upgrade_added(migration, monkeypatch):
    statements = _record(migration, monkeypatch, "downgrade")
    tools = _index(statements, "ALTER TABLE ai_gateway_mcp_tools")
    servers = _index(statements, "ALTER TABLE ai_gateway_mcp_servers")
    table = _index(statements, "DROP TABLE IF EXISTS ai_gateway_mcp_tool_definitions")
    assert tools < table  # the tool columns reference the table
    for column in (
        "review_state",
        "approved_definition_id",
        "offered_definition_id",
        "hold_on_change",
    ):
        assert f"DROP COLUMN IF EXISTS {column}" in statements[tools]
    for column in (
        "on_tool_change",
        "baseline_at",
        "last_tool_check_at",
        "last_tool_check_attempt_at",
        "last_tool_notice_at",
    ):
        assert f"DROP COLUMN IF EXISTS {column}" in statements[servers]
