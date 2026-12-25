"""An experiment or bias audit can only be linked to the organization's own inventory model."""

from __future__ import annotations

import io
import json
from contextlib import asynccontextmanager
from typing import Any

import pytest
from fastapi import BackgroundTasks, HTTPException, UploadFile

from controllers import bias_audits, evaluation_logs


@pytest.fixture
def writes(monkeypatch: pytest.MonkeyPatch) -> list:
    """Model 5 belongs to organization 1. Records every create."""
    created: list = []

    @asynccontextmanager
    async def fake_db():
        class _Db:
            async def commit(self) -> None:
                return None

        yield _Db()

    async def owned(db: Any, organization_id: int, model_inventory_id: int) -> bool:
        return (organization_id, model_inventory_id) == (1, 5)

    async def fake_create(**kwargs: Any) -> dict:
        created.append(kwargs)
        return {"id": "x"}

    for module in (bias_audits, evaluation_logs):
        monkeypatch.setattr(module, "get_db", fake_db)
        monkeypatch.setattr(module, "model_in_organization", owned, raising=False)
    monkeypatch.setattr(evaluation_logs.crud, "create_experiment", fake_create)
    monkeypatch.setattr(bias_audits, "create_bias_audit", fake_create)
    return created


def _experiment(organization_id: int, model_id: Any):
    return evaluation_logs.create_experiment_controller(
        organization_id=organization_id,
        user_id=1,
        data={"project_id": "p", "name": "n", "config": {}, "model_inventory_id": model_id},
    )


def _audit(organization_id: int, model_id: Any):
    return bias_audits.create_bias_audit_controller(
        background_tasks=BackgroundTasks(),
        dataset=UploadFile(file=io.BytesIO(b"a,b\n1,2\n"), filename="d.csv"),
        config_json=json.dumps({"presetId": "custom", "orgId": "1", "modelInventoryId": model_id}),
        organization_id=organization_id,
        user_id="1",
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("create", [_experiment, _audit])
async def test_own_model_or_none_is_accepted(writes, create):
    await create(1, 5)
    await create(1, None)
    assert [w["model_inventory_id"] for w in writes] == [5, None]


@pytest.mark.asyncio
@pytest.mark.parametrize("create", [_experiment, _audit])
@pytest.mark.parametrize("model_id", [6, "abc"])
async def test_another_organizations_model_is_refused(writes, create, model_id):
    with pytest.raises(HTTPException) as error:
        await create(1, model_id)
    assert error.value.status_code == 400
    assert writes == []
