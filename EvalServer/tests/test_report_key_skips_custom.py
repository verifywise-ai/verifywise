"""Report summaries cannot use a custom server or Google Vertex AI: those key rows are never picked."""

from __future__ import annotations

import os
import re
from unittest.mock import AsyncMock, MagicMock

import pytest

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")

from controllers.reports import _get_best_api_key  # noqa: E402


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["custom_openai", "vertex_ai"])
async def test_best_api_key_query_excludes_provider(provider):
    result = MagicMock()
    result.fetchall.return_value = []
    db = MagicMock()
    db.execute = AsyncMock(return_value=result)

    assert await _get_best_api_key(db, 1) is None

    sql = str(db.execute.await_args.args[0]).lower()
    excluded = re.search(r"lower\(provider\) not in \(([^)]*)\)", sql)
    assert excluded and f"'{provider}'" in excluded.group(1)
