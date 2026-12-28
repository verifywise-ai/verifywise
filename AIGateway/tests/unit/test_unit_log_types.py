"""The sealed log types are listed once, in crud/log_types.py.

The SQL in crud/log_seals.py and crud/log_export.py is written out, and the
standalone verifier and the backend keep their own lists; these tests fail when
one of them does not follow the list.
"""

import importlib.util
import sys
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import ValidationError

GATEWAY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(GATEWAY / "src"))

import crud.log_export as log_export
import crud.log_seals as log_seals
from crud.log_types import LOG_TYPES
from routers.log_integrity import VerifyRequest

SQL_MAPS = ["_ORGS_WITH_UNSEALED_SQL", "_UNSEALED_COUNT_SQL", "_PRUNE_DELETE_SQL", "_PRUNE_REMAIN_SQL"]


def _load_script(name):
    spec = importlib.util.spec_from_file_location(name, GATEWAY / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("name", SQL_MAPS)
def test_every_type_has_its_sql_on_its_own_table(name):
    sql = getattr(log_seals, name)
    assert set(sql) == set(LOG_TYPES)
    for log_type, spec in LOG_TYPES.items():
        assert spec.table in sql[log_type]
        assert not any(o.table in sql[log_type] for t, o in LOG_TYPES.items() if t != log_type)


def test_the_values_are_unchanged():
    assert log_seals.SETTLE == {
        "spend": timedelta(hours=1),
        "guardrail": timedelta(hours=1),
        "agent_control": timedelta(hours=24),
        "raw_prompt": timedelta(hours=1),
    }
    assert log_seals.SEAL_MAX_ROWS == {
        "spend": 1_000,
        "guardrail": 5_000,
        "agent_control": 2_000,
        "raw_prompt": 100,
    }
    assert {log_type: spec.table for log_type, spec in LOG_TYPES.items()} == {
        "spend": "ai_gateway_spend_logs",
        "guardrail": "ai_gateway_guardrail_logs",
        "agent_control": "ai_gateway_mcp_audit_logs",
        "raw_prompt": "ai_gateway_raw_prompts",
    }
    assert log_seals.LOG_TYPES == log_export.GATEWAY_LOG_TYPES == tuple(LOG_TYPES)


def test_the_verify_route_takes_every_type_and_no_other():
    for log_type in LOG_TYPES:
        assert VerifyRequest(log_type=log_type).log_type == log_type
    with pytest.raises(ValidationError):
        VerifyRequest(log_type="audit_ledger")


def test_the_standalone_verifier_knows_every_type():
    # scripts/verify_log_copy.py runs without this package, so it has its own list.
    assert _load_script("verify_log_copy").LOG_TYPES == tuple(LOG_TYPES)


def test_the_backend_copies_every_type_from_the_same_table():
    types_ts = GATEWAY.parent / "Servers" / "services" / "logExport" / "types.ts"
    source = types_ts.read_text(encoding="utf-8")
    for log_type, spec in LOG_TYPES.items():
        assert f'{log_type}: "{spec.table}"' in source


async def test_export_status_asks_for_every_type(monkeypatch):
    # The query in export_status has its own written-out list.
    result = MagicMock()
    result.mappings.return_value.all.return_value = []
    db = MagicMock()
    db.execute = AsyncMock(return_value=result)

    @asynccontextmanager
    async def get_db():
        yield db

    monkeypatch.setattr(log_export, "get_db", get_db)
    monkeypatch.setattr(log_export.settings, "log_export_enabled", True)

    await log_export.export_status(7, {})

    sql = str(db.execute.await_args.args[0])
    assert "FROM ai_gateway_log_exports" in sql
    for log_type in LOG_TYPES:
        assert f"'{log_type}'" in sql
