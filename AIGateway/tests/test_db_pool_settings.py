"""Database pool settings (DB_POOL_SIZE, DB_MAX_OVERFLOW).

Self-contained: the engine is created lazily, so nothing connects.
"""

import os
import sys

import pytest
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from database.config import Settings, settings  # noqa: E402
from database.db import engine  # noqa: E402


def test_defaults_are_sqlalchemys_own():
    assert Settings.model_fields["db_pool_size"].default == 5
    assert Settings.model_fields["db_max_overflow"].default == 10


def test_settings_read_the_environment(monkeypatch):
    monkeypatch.setenv("DB_POOL_SIZE", "20")
    monkeypatch.setenv("DB_MAX_OVERFLOW", "0")
    configured = Settings()
    assert (configured.db_pool_size, configured.db_max_overflow) == (20, 0)


@pytest.mark.parametrize("name, value", [("DB_POOL_SIZE", "0"), ("DB_POOL_SIZE", "-1"), ("DB_MAX_OVERFLOW", "-1")])
def test_a_pool_that_cannot_work_is_refused(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError):
        Settings()


def test_the_engine_uses_the_settings():
    assert engine.pool.size() == settings.db_pool_size
    assert engine.pool._max_overflow == settings.db_max_overflow
