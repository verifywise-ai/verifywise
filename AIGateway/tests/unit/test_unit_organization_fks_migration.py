"""Migration a0028: every gateway table goes with its organization.

There is no database in CI, so the statements are recorded instead of run.
"""

import contextlib
import importlib.util
import re
from pathlib import Path
from types import SimpleNamespace

VERSIONS = Path(__file__).resolve().parents[2] / "src/database/migrations/versions"


def _load():
    path = VERSIONS / "a0028_organization_fks_on_delete_cascade.py"
    spec = importlib.util.spec_from_file_location("a0028_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_covers_every_table_created_without_a_delete_rule():
    without_rule = set()
    for path in VERSIONS.glob("a00*.py"):
        for table, body in re.findall(
            r"CREATE TABLE (?:IF NOT EXISTS )?(?:verifywise\.)?(\w+) \((.*?)\n\s*\)", path.read_text(), re.S
        ):
            for rule in re.findall(r"organization_id\b[^,]*REFERENCES[^,]*organizations\s*\(id\)([^,]*)", body):
                if "ON DELETE" not in rule:
                    without_rule.add(table)
    assert without_rule, "the pattern no longer matches the migrations"
    assert set(_load().TABLES) == without_rule


def test_upgrade_cascades_and_validates_each_table(monkeypatch):
    migration = _load()
    statements: list[str] = []
    monkeypatch.setattr(migration.op, "execute", statements.append, raising=False)
    monkeypatch.setattr(
        migration.op,
        "get_context",
        lambda: SimpleNamespace(autocommit_block=contextlib.nullcontext),
        raising=False,
    )

    migration.upgrade()

    for table in migration.TABLES:
        name = f"{table}_organization_id_fkey"
        assert any(f"ADD CONSTRAINT {name}" in s and "ON DELETE CASCADE NOT VALID" in s for s in statements)
        assert any(f"VALIDATE CONSTRAINT {name}" in s for s in statements)
