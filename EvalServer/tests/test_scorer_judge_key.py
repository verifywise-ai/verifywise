"""The API key of a self-hosted judge is stored for runs and never sent back to the browser."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from typing import Any, Dict

import pytest

from controllers import deepeval as controller
from crud import deepeval_scorers as crud_scorers

SECRET = "judge-secret-123"
URL = "http://judge.example:8000/v1"


def _row(config: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": "s1", "name": "Judge", "type": "llm", "config": config}


def _nested(**judge: Any) -> Dict[str, Any]:
    return {"provider": "self-hosted", "judgeModel": {"name": "m", "provider": "self-hosted", **judge}}


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> Dict[str, Any]:
    """One stored scorer; update_scorer records what would be written."""
    state: Dict[str, Any] = {"config": _nested(endpointUrl=URL, apiKey=SECRET), "written": None}

    @asynccontextmanager
    async def fake_db():
        class _Db:
            async def commit(self) -> None:
                return None

        yield _Db()

    async def fake_list(**_: Any):
        return [_row(state["config"])]

    async def fake_get(*_: Any, **__: Any):
        return _row(state["config"])

    async def fake_update(*_: Any, **kwargs: Any):
        state["written"] = kwargs["config"]
        return _row(kwargs["config"] if kwargs["config"] is not None else state["config"])

    async def fake_create(*_: Any, **kwargs: Any):
        return _row(kwargs["config"])

    monkeypatch.setattr(controller, "get_db", fake_db)
    monkeypatch.setattr(controller, "list_scorers", fake_list)
    monkeypatch.setattr(controller, "get_scorer_by_id", fake_get)
    monkeypatch.setattr(controller, "update_scorer", fake_update)
    monkeypatch.setattr(controller, "create_scorer", fake_create)
    monkeypatch.setattr(crud_scorers, "get_latest_scorer", fake_get)
    return state


def _body(response: Any) -> str:
    return response.body.decode("utf-8")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "config",
    [_nested(endpointUrl=URL, apiKey=SECRET), {"model": "m", "endpointUrl": URL, "apiKey": SECRET}],
    ids=["nested", "flat"],
)
async def test_no_response_carries_the_key(store, config):
    store["config"] = config
    responses = [
        await controller.list_deepeval_scorers_controller(organization_id=1),
        await controller.get_latest_scorer_controller(organization_id=1),
        await controller.update_deepeval_scorer_controller("s1", organization_id=1, payload={"name": "n"}),
        await controller.create_deepeval_scorer_controller(
            organization_id=1, payload={"name": "n", "metricKey": "k", "config": config}
        ),
    ]
    for response in responses:
        assert SECRET not in _body(response)
    assert json.loads(_body(responses[0]))["scorers"][0]["hasApiKey"] is True


async def _save(store: Dict[str, Any], config: Dict[str, Any]) -> Dict[str, Any]:
    await controller.update_deepeval_scorer_controller("s1", organization_id=1, payload={"config": config})
    return store["written"]["judgeModel"]


@pytest.mark.asyncio
async def test_saving_without_retyping_keeps_the_key(store):
    assert (await _save(store, _nested(endpointUrl=URL)))["apiKey"] == SECRET


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "config",
    [
        _nested(endpointUrl="http://other.example/v1"),
        _nested(),
        {"judgeModel": {"name": "gpt-4o", "provider": "openai", "endpointUrl": URL}},
    ],
    ids=["changed-url", "no-url", "changed-provider"],
)
async def test_the_key_does_not_follow_a_changed_destination(store, config):
    assert "apiKey" not in await _save(store, config)


@pytest.mark.asyncio
async def test_an_empty_key_removes_it_and_a_new_key_replaces_it(store):
    assert (await _save(store, _nested(endpointUrl=URL, apiKey="")))["apiKey"] == ""
    assert (await _save(store, _nested(endpointUrl=URL, apiKey="new")))["apiKey"] == "new"


@pytest.mark.asyncio
@pytest.mark.parametrize("config", ["abc", ["x"]], ids=["string", "list"])
async def test_a_config_that_is_not_an_object_is_still_listed_and_saved(store, config):
    store["config"] = config
    listed = await controller.list_deepeval_scorers_controller(organization_id=1)
    assert json.loads(_body(listed))["scorers"][0]["config"] == config
    await controller.update_deepeval_scorer_controller("s1", organization_id=1, payload={"config": config})
    assert store["written"] == config


@pytest.mark.asyncio
async def test_a_scorer_saved_with_a_malformed_provider_does_not_break_the_list(store: Dict[str, Any]) -> None:
    store["config"] = {"provider": 1, "apiKey": SECRET}

    response = await controller.list_deepeval_scorers_controller(organization_id=1)

    assert response.status_code == 200
    assert SECRET not in response.body.decode()
