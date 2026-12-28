"""Self-contained tests for GET /spend/logs/{log_id}, which the Logs page calls
when a row is expanded to show the stored prompt and response (Admins only). The list route
does not carry request bodies. No live services."""

import os
import sys
from contextlib import asynccontextmanager

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.spend as spend_router  # noqa: E402

ORG_ID = 7


def _client(monkeypatch, rows, role="Admin"):
    """rows: {(org_id, log_id): row}. Records each lookup."""
    seen = []

    @asynccontextmanager
    async def fake_db():
        yield object()

    async def fake_body(db, org_id, log_id):
        seen.append((org_id, log_id))
        return rows.get((org_id, log_id))

    monkeypatch.setattr(spend_router, "get_db", fake_db)
    monkeypatch.setattr(spend_router.spend_crud, "get_spend_log_body", fake_body)
    app = FastAPI()

    @app.middleware("http")
    async def org(request: Request, call_next):
        request.state.organization_id = ORG_ID
        request.state.role = role
        return await call_next(request)

    app.include_router(spend_router.router)
    c = TestClient(app)
    c.seen = seen
    return c


def test_returns_the_stored_prompt_and_response(monkeypatch):
    row = {
        "id": 42,
        "request_messages": [{"role": "user", "content": "Hello <EMAIL_ADDRESS>"}],
        "response_text": "Hi there",
    }
    client = _client(monkeypatch, {(ORG_ID, 42): row})

    r = client.get("/spend/logs/42")

    assert r.status_code == 200
    assert r.json() == row
    assert client.seen == [(ORG_ID, 42)]


def test_a_row_of_another_organization_is_not_found(monkeypatch):
    client = _client(monkeypatch, {(99, 42): {"id": 42, "request_messages": [], "response_text": "x"}})

    r = client.get("/spend/logs/42")

    assert r.status_code == 404
    assert client.seen == [(ORG_ID, 42)]


def test_a_row_without_stored_bodies_returns_nulls(monkeypatch):
    row = {"id": 5, "request_messages": None, "response_text": None}
    client = _client(monkeypatch, {(ORG_ID, 5): row})

    assert client.get("/spend/logs/5").json() == row


def test_a_non_numeric_id_is_rejected(monkeypatch):
    client = _client(monkeypatch, {})

    assert client.get("/spend/logs/abc").status_code == 422
    assert client.seen == []


def test_only_admins_can_read_the_bodies(monkeypatch):
    for role in ("Reviewer", "Editor", "Auditor", ""):
        client = _client(monkeypatch, {(ORG_ID, 42): {"id": 42, "request_messages": [], "response_text": "x"}}, role=role)

        r = client.get("/spend/logs/42")

        assert r.status_code == 403, role
        assert client.seen == [], role


@pytest.mark.parametrize("role, shown", [("Admin", {"name": "Ada"}), ("Editor", None), ("Auditor", None)])
def test_only_admins_see_the_metadata_of_in_app_calls(monkeypatch, role, shown):
    """Calls recorded before template variables were left out still hold them."""
    client = _client(monkeypatch, {}, role=role)

    async def fake_list(db, org_id, **_kwargs):
        return {"rows": [
            {"id": 1, "virtual_key_id": None, "metadata": {"name": "Ada"}},
            {"id": 2, "virtual_key_id": 3, "metadata": {"team": "sales"}},
        ], "total": 2}

    monkeypatch.setattr(spend_router.spend_crud, "get_spend_logs_detail", fake_list)

    rows = client.get("/spend/logs").json()["rows"]

    assert [row["metadata"] for row in rows] == [shown, {"team": "sales"}]


@pytest.mark.parametrize("role, metadata, shown", [
    ("Editor", {"name": "Ada", "raw_prompt_ref": "ref-1", "team": "sales"}, {"raw_prompt_ref": "ref-1"}),
    ("Auditor", {"raw_prompt_ref": "ref-1"}, {"raw_prompt_ref": "ref-1"}),
    ("Editor", {"name": "Ada"}, None),
    ("Editor", None, None),
    ("Editor", ["raw_prompt_ref"], None),
    ("Editor", {"name": "Ada", "raw_prompt_ref": {"name": "Ada"}}, None),
    ("Editor", {"raw_prompt_ref": 7}, None),
    ("Admin", {"name": "Ada", "raw_prompt_ref": "ref-1"}, {"name": "Ada", "raw_prompt_ref": "ref-1"}),
])
def test_others_get_only_the_reference_to_the_original_of_in_app_calls(monkeypatch, role, metadata, shown):
    client = _client(monkeypatch, {}, role=role)
    virtual = {"team": "sales", "raw_prompt_ref": "ref-2"}

    async def fake_list(db, org_id, **_kwargs):
        return {"rows": [
            {"id": 1, "virtual_key_id": None, "metadata": metadata},
            {"id": 2, "virtual_key_id": 3, "metadata": virtual},
        ], "total": 2}

    monkeypatch.setattr(spend_router.spend_crud, "get_spend_logs_detail", fake_list)

    rows = client.get("/spend/logs").json()["rows"]

    assert [row["metadata"] for row in rows] == [shown, virtual]


@pytest.mark.parametrize("role, in_app", [("Admin", True), ("Editor", False)])
def test_spend_by_tag_counts_in_app_calls_for_admins_only(monkeypatch, role, in_app):
    client = _client(monkeypatch, {}, role=role)
    seen = {}

    async def fake_by_tag(db, org_id, tag, start, end, *, include_in_app):
        seen.update(org_id=org_id, include_in_app=include_in_app)
        return []

    monkeypatch.setattr(spend_router.spend_crud, "get_spend_by_tag", fake_by_tag)

    assert client.get("/spend/by-tag?tag=name").status_code == 200
    assert seen == {"org_id": ORG_ID, "include_in_app": in_app}
