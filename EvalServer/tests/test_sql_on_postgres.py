"""
SQL that mocks cannot check. Opt-in: EVAL_TEST_DATABASE_URL points at a throwaway
database migrated by the Servers and EvalServer migrations. Everything is rolled back.
"""

from __future__ import annotations

import os
import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

DATABASE_URL = os.getenv("EVAL_TEST_DATABASE_URL", "")

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not DATABASE_URL, reason="EVAL_TEST_DATABASE_URL is not set"),
]


@pytest_asyncio.fixture
async def db_and_orgs():
    engine = create_async_engine(DATABASE_URL, connect_args={"server_settings": {"search_path": "verifywise"}})
    async with AsyncSession(engine) as db:
        orgs = []
        for _ in range(2):
            result = await db.execute(
                text("INSERT INTO organizations (name) VALUES (:name) RETURNING id"),
                {"name": f"eval-{uuid.uuid4().hex}"},
            )
            orgs.append(result.scalar_one())
        yield db, orgs[0], orgs[1]
        await db.rollback()
    await engine.dispose()


@pytest.mark.asyncio
async def test_renaming_a_bias_audit(db_and_orgs):
    from crud.bias_audits import create_bias_audit, update_bias_audit_system_name

    db, org, _ = db_and_orgs
    audit_id = f"audit-{uuid.uuid4().hex}"
    await create_bias_audit(
        organization_id=org, db=db, audit_id=audit_id, project_id=None, preset_id="custom",
        preset_name="Custom", mode="quantitative_audit", config={"systemName": "old"}, created_by="1",
    )
    updated = await update_bias_audit_system_name(org, db, audit_id, "new name")
    assert updated["config"]["systemName"] == "new name"


@pytest.mark.asyncio
async def test_a_linked_model_must_belong_to_the_organization(db_and_orgs):
    from crud.model_links import model_in_organization

    db, org, other = db_and_orgs
    result = await db.execute(
        text(
            "INSERT INTO model_inventories (organization_id, provider, model, version, status,"
            " status_date, created_at, updated_at)"
            " VALUES (:org, 'p', 'm', '1', 'Pending', now(), now(), now()) RETURNING id"
        ),
        {"org": org},
    )
    model_id = result.scalar_one()
    assert await model_in_organization(db, org, model_id) is True
    assert await model_in_organization(db, other, model_id) is False


@pytest.mark.asyncio
async def test_replacing_a_dataset_row(db_and_orgs):
    from crud.deepeval_datasets import create_user_dataset, list_user_datasets, replace_user_dataset

    db, org, other = db_and_orgs
    created = await create_user_dataset(org, db, name="Mine", path="data/uploads/x/mine.json", size=1)
    values = dict(
        db=db, old_path="data/uploads/x/mine.json", name="Renamed", path="data/uploads/x/renamed.json",
        size=2, prompt_count=3, dataset_type="rag", turn_type="multi-turn",
    )
    assert await replace_user_dataset(organization_id=other, **values) is False
    assert await replace_user_dataset(organization_id=org, **values) is True
    [row] = await list_user_datasets(org, db)
    assert (row["id"], row["name"], row["path"], row["promptCount"]) == (
        created["id"], "Renamed", "data/uploads/x/renamed.json", 3,
    )
