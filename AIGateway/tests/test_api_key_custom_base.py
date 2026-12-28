"""API key crud: the api_base column and keyless rows. get_db is mocked."""

import os
import sys
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import pytest

import crud.api_keys as crud

pytestmark = pytest.mark.asyncio

NOW = datetime(2026, 12, 2)


def _fake_db(row=None, rows=None):
    """A get_db replacement; returns (factory, db) so tests can read db.execute calls."""
    db = MagicMock()
    result = MagicMock()
    result.mappings.return_value.fetchall.return_value = rows or []
    result.mappings.return_value.fetchone.return_value = row
    db.execute = AsyncMock(return_value=result)
    db.commit = AsyncMock()

    @asynccontextmanager
    async def factory():
        yield db

    return factory, db


def _row(**over):
    base = {
        "id": 1, "organization_id": 1, "provider": "custom_openai",
        "key_name": "vllm", "encrypted_key": None,
        "api_base": "http://10.0.0.5:8000/v1", "vertex_project": None, "vertex_location": None,
        "is_active": True,
        "created_at": NOW, "updated_at": NOW,
    }
    base.update(over)
    return base


async def test_list_includes_api_base_and_blank_mask_for_keyless_row():
    factory, _ = _fake_db(rows=[_row()])
    with patch.object(crud, "get_db", factory):
        out = await crud.get_all_api_keys(1)
    assert out[0]["masked_key"] == ""
    assert out[0]["api_base"] == "http://10.0.0.5:8000/v1"


async def test_create_passes_api_base_and_null_key():
    factory, db = _fake_db(row=_row())
    with patch.object(crud, "get_db", factory):
        await crud.create_api_key(1, "custom_openai", "vllm", None, api_base="http://10.0.0.5:8000/v1")
    params = db.execute.call_args[0][1]
    assert params["api_base"] == "http://10.0.0.5:8000/v1"
    assert params["encrypted_key"] is None


async def test_update_empty_key_sets_null():
    factory, db = _fake_db(row=_row())
    with patch.object(crud, "get_db", factory), patch.object(crud, "encrypt") as enc:
        await crud.update_api_key(1, 1, {"api_key": ""})
    enc.assert_not_called()
    assert db.execute.call_args[0][1]["encrypted_key"] is None


async def test_update_sets_api_base_only_when_present():
    factory, db = _fake_db(row=_row())
    with patch.object(crud, "get_db", factory):
        await crud.update_api_key(1, 1, {"api_base": "http://h/v1"})
    sql = str(db.execute.call_args[0][0])
    assert "api_base = :api_base" in sql
    assert "encrypted_key = " not in sql
