"""Self-contained tests for GET /guardrails/logs (the Logs page's guardrail tab).
The page builds its pagination from `total`; without it the page saw only the
rows on screen and never offered a second page. No live services."""

import os
import sys

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.guardrails_crud as crud_router  # noqa: E402


def _client(monkeypatch, rows, total, role="Admin"):
    seen = {}

    async def fake_logs(org_id, limit=50, offset=0):
        seen.update(org_id=org_id, limit=limit, offset=offset)
        return rows

    async def fake_count(org_id):
        seen["count_org_id"] = org_id
        return total

    monkeypatch.setattr(crud_router, "get_guardrail_logs", fake_logs)
    monkeypatch.setattr(crud_router, "count_guardrail_logs", fake_count)
    app = FastAPI()

    @app.middleware("http")
    async def org(request: Request, call_next):
        request.state.organization_id = 7
        request.state.role = role
        return await call_next(request)

    app.include_router(crud_router.router)
    c = TestClient(app)
    c.seen = seen
    return c


def test_returns_the_orgs_total_beyond_the_page(monkeypatch):
    rows = [{"id": i, "action_taken": "blocked"} for i in range(25)]
    client = _client(monkeypatch, rows, total=1400)

    r = client.get("/guardrails/logs?limit=25&offset=50")

    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1400
    assert len(body["logs"]) == 25
    assert (body["limit"], body["offset"]) == (25, 50)
    assert client.seen == {"org_id": 7, "limit": 25, "offset": 50, "count_org_id": 7}


def test_total_is_zero_for_an_org_with_no_logs(monkeypatch):
    client = _client(monkeypatch, [], total=0)

    body = client.get("/guardrails/logs").json()

    assert body["total"] == 0
    assert body["logs"] == []


def test_an_admin_sees_the_matched_text(monkeypatch):
    client = _client(monkeypatch, [{"id": 1, "matched_text": "ada@example.com"}], total=1)

    body = client.get("/guardrails/logs").json()

    assert body["logs"] == [{"id": 1, "matched_text": "ada@example.com"}]
    assert body["matched_text_hidden"] is False


@pytest.mark.parametrize("role", ["Editor", "Reviewer", "Auditor", "A custom role", ""])
def test_other_roles_do_not(monkeypatch, role):
    row = {"id": 1, "entity_type": "EMAIL_ADDRESS", "matched_text": "ada@example.com"}
    client = _client(monkeypatch, [row], total=1, role=role)

    r = client.get("/guardrails/logs")

    assert "ada@example.com" not in r.text
    assert r.json()["logs"] == [{"id": 1, "entity_type": "EMAIL_ADDRESS", "matched_text": None}]
    assert r.json()["matched_text_hidden"] is True
