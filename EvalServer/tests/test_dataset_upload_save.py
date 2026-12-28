"""An upload reports success only when the dataset is stored, and an edit replaces it safely."""

from __future__ import annotations

import io
import json
from contextlib import asynccontextmanager
from typing import Any, Dict

import pytest
from fastapi import HTTPException, UploadFile

from controllers import deepeval as controller
from utils import dataset_paths

OLD = [{"prompt": "old"}]
NEW = [{"prompt": "new"}]


def _upload(rows: list, filename: str = "mine.json") -> UploadFile:
    return UploadFile(
        file=io.BytesIO(json.dumps(rows).encode("utf-8")),
        filename=filename,
        headers={"content-type": "application/json"},
    )


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch, tmp_path) -> Dict[str, Any]:
    state: Dict[str, Any] = {"fail": False, "created": [], "updated": [], "found": True}
    (tmp_path / "1").mkdir()
    (tmp_path / "1" / "mine.json").write_text(json.dumps(OLD), encoding="utf-8")
    state["dir"] = tmp_path / "1"

    @asynccontextmanager
    async def fake_db():
        class _Db:
            async def commit(self) -> None:
                return None

        yield _Db()

    async def fake_create(**kwargs: Any) -> None:
        if state["fail"]:
            raise RuntimeError("database down")
        state["created"].append(kwargs)

    async def fake_replace(**kwargs: Any) -> bool:
        if state["fail"]:
            raise RuntimeError("database down")
        state["updated"].append(kwargs)
        return state["found"]

    monkeypatch.setattr(controller, "_get_uploads_root", lambda: tmp_path)
    monkeypatch.setattr(dataset_paths, "_get_uploads_root", lambda: tmp_path)
    monkeypatch.setattr(controller, "get_db", fake_db)
    monkeypatch.setattr(controller, "create_user_dataset", fake_create)
    monkeypatch.setattr(controller, "replace_user_dataset", fake_replace, raising=False)
    return state


def _files(state: Dict[str, Any]) -> Dict[str, Any]:
    return {p.name: json.loads(p.read_text()) for p in state["dir"].iterdir()}


async def _send(rows: list, filename: str = "mine.json", replace_path: str | None = None):
    kwargs: Dict[str, Any] = {"replace_path": replace_path} if replace_path else {}
    return await controller.upload_deepeval_dataset_controller(
        dataset=_upload(rows, filename), organization_id=1, org_id="1", **kwargs
    )


@pytest.mark.asyncio
async def test_a_failed_database_write_is_reported_and_leaves_no_file(store):
    store["fail"] = True
    with pytest.raises(HTTPException) as error:
        await _send(NEW, "other.json")
    assert error.value.status_code == 500
    assert error.value.detail == "Failed to upload dataset"
    assert _files(store) == {"mine.json": OLD}


@pytest.mark.asyncio
async def test_replacing_keeps_the_path(store):
    response = await _send(NEW, replace_path="data/uploads/1/mine.json")
    assert json.loads(response.body)["path"] == "data/uploads/1/mine.json"
    assert _files(store) == {"mine.json": NEW}
    assert store["created"] == []
    assert store["updated"][0]["old_path"] == "data/uploads/1/mine.json"


@pytest.mark.asyncio
async def test_replacing_under_a_new_name_removes_the_old_file(store):
    await _send(NEW, "renamed.json", replace_path="data/uploads/1/mine.json")
    assert _files(store) == {"renamed.json": NEW}


@pytest.mark.asyncio
@pytest.mark.parametrize("filename", ["mine.json", "renamed.json"])
async def test_a_failed_replace_keeps_the_old_dataset(store, filename):
    store["fail"] = True
    with pytest.raises(HTTPException):
        await _send(NEW, filename, replace_path="data/uploads/1/mine.json")
    assert _files(store) == {"mine.json": OLD}


@pytest.mark.asyncio
async def test_replacing_a_dataset_that_is_not_there_is_refused(store):
    store["found"] = False
    with pytest.raises(HTTPException) as error:
        await _send(NEW, "renamed.json", replace_path="data/uploads/1/mine.json")
    assert error.value.status_code == 404
    assert _files(store) == {"mine.json": OLD}


@pytest.mark.asyncio
async def test_another_organizations_file_cannot_be_replaced(store):
    with pytest.raises(HTTPException) as error:
        await _send(NEW, replace_path="data/uploads/2/mine.json")
    assert error.value.status_code == 400
    assert _files(store) == {"mine.json": OLD}
