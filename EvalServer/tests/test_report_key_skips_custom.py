"""Report summaries cannot call a customer's own server: its key row is never picked."""

from __future__ import annotations

import os
from unittest.mock import AsyncMock, MagicMock

import pytest

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")

from controllers.reports import _get_best_api_key  # noqa: E402


@pytest.mark.asyncio
async def test_best_api_key_query_excludes_custom_openai():
    result = MagicMock()
    result.fetchall.return_value = []
    db = MagicMock()
    db.execute = AsyncMock(return_value=result)

    assert await _get_best_api_key(db, 1) is None

    sql = str(db.execute.await_args.args[0]).lower()
    assert "lower(provider) <> 'custom_openai'" in sql
