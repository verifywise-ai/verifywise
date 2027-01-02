"""Which side of a call a guardrail rule checks: prompts (input), answers
(output) or both. No live services."""

import importlib.util
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import crud.guardrails as crud  # noqa: E402
import routers.guardrails_crud as crud_router  # noqa: E402
from services import guardrail_service, proxy_service  # noqa: E402
from services.proxy_service import rules_for, run_guardrails, scan_and_log  # noqa: E402

ORG, ENDPOINT = 7, 3
WORD = "SECRETWORD"


def _rule(scope=None, action="block", rule_id=1):
    rule = {"id": rule_id, "guardrail_type": "content_filter", "name": "word",
            "config": {"type": "keyword", "pattern": WORD}, "action": action}
    return rule if scope is None else {**rule, "scope": scope}


class _Session:
    """Records each statement with its values and returns one empty row."""

    def __init__(self, statements):
        self.statements = statements

    async def execute(self, statement, params=None):
        self.statements.append((str(statement), params or {}))
        return self

    def mappings(self):
        return self

    def first(self):
        return {"id": 1, "name": "word"}

    async def commit(self):
        pass


@pytest.fixture
def statements(monkeypatch):
    """What the rule routes and the detection log send to the database."""
    sent = []

    @asynccontextmanager
    async def get_db():
        yield _Session(sent)

    monkeypatch.setattr(crud, "get_db", get_db)
    monkeypatch.setattr(proxy_service, "get_db", get_db)
    return sent


# ─── rules_for ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("direction, expected", [
    ("input", [1, 3, 4, 5]),
    ("output", [2, 3]),
])
def test_rules_for_a_side(direction, expected):
    rules = [
        _rule("input", rule_id=1), _rule("output", rule_id=2), _rule("both", rule_id=3),
        _rule(rule_id=4), {**_rule(rule_id=5), "scope": None},  # no scope: prompts
    ]
    assert [r["id"] for r in rules_for(rules, direction)] == expected


def test_a_side_that_does_not_exist_is_an_error():
    # Never an empty list: the caller would go on without checking anything.
    with pytest.raises(ValueError):
        rules_for([_rule("both")], "answers")


# ─── Prompts ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("scope", ["input", "both", None])
async def test_a_rule_for_prompts_refuses_a_prompt(statements, scope):
    with pytest.raises(HTTPException) as refused:
        await run_guardrails(ORG, [{"role": "user", "content": WORD}], ENDPOINT, config=([_rule(scope)], {}))
    assert refused.value.status_code == 400
    assert refused.value.detail == "Request blocked by guardrail: content_filter: word detected"
    assert [params["direction"] for _sql, params in statements] == ["input"]


@pytest.mark.parametrize("action", ["block", "mask"])
async def test_a_rule_for_answers_does_not_touch_a_prompt(statements, monkeypatch, action):
    async def must_not_scan(**_kwargs):
        pytest.fail("scanned a prompt for a rule about answers")

    monkeypatch.setattr(proxy_service, "scan_text_async", must_not_scan)
    messages = [{"role": "user", "content": WORD}]
    assert await run_guardrails(ORG, messages, ENDPOINT, config=([_rule("output", action)], {})) is messages
    assert statements == []


async def test_only_the_rules_for_prompts_are_used_on_a_prompt(statements):
    rules = [_rule("output", "block", 1), _rule("both", "mask", 2)]
    out = await run_guardrails(ORG, [{"role": "user", "content": f"a {WORD}"}], ENDPOINT, config=(rules, {}))
    assert out == [{"role": "user", "content": "a [REDACTED]"}]
    assert [params["guardrail_id"] for _sql, params in statements] == [2]


# ─── scan_and_log ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("direction", ["input", "output"])
async def test_a_block_is_logged_with_its_direction_and_not_raised(statements, direction):
    result = await scan_and_log(ORG, ENDPOINT, WORD, [_rule("both")], {}, direction=direction)

    assert result.blocked and result.masked_text is None
    [(sql, params)] = statements
    assert "direction" in sql.split("VALUES")[0]
    assert params["direction"] == direction
    assert (params["org_id"], params["endpoint_id"], params["guardrail_id"]) == (ORG, ENDPOINT, 1)
    assert (params["action_taken"], params["matched_text"]) == ("blocked", WORD)


async def test_a_mask_is_returned_and_logged(statements):
    result = await scan_and_log(ORG, ENDPOINT, f"a {WORD}", [_rule("output", "mask")], {}, direction="output")
    assert (result.blocked, result.masked_text) == (False, "a [REDACTED]")
    assert [(p["action_taken"], p["direction"]) for _sql, p in statements] == [("masked", "output")]


@pytest.mark.parametrize("direction", ["input", "output"])
async def test_with_original_prompts_kept_the_match_is_not_logged(statements, direction):
    await scan_and_log(ORG, ENDPOINT, WORD, [_rule("both")], {"store_raw_prompts": True}, direction=direction)
    assert [p["matched_text"] for _sql, p in statements] == ["[REDACTED]"]


@pytest.mark.parametrize("direction, quoted", [("input", True), ("output", False)])
async def test_a_detection_that_cannot_be_stored_does_not_log_the_answer(monkeypatch, caplog, direction, quoted):
    @asynccontextmanager
    async def get_db():
        raise RuntimeError(f"[parameters: ('{WORD}',)]")
        yield

    monkeypatch.setattr(proxy_service, "get_db", get_db)
    with caplog.at_level("ERROR"):
        await scan_and_log(ORG, ENDPOINT, WORD, [_rule("both")], {}, direction=direction)
    assert "Failed to log guardrail detection" in caplog.text
    assert (WORD in caplog.text) is quoted  # for a prompt as it was


def test_a_rule_for_answers_still_masks_stored_text():
    # Masking stored text has no side: as_masking_rules labels its rules
    # "output" and hands them to mask_text, never to rules_for.
    masking = guardrail_service.as_masking_rules([_rule("input"), _rule("output", rule_id=2)])
    assert [r["id"] for r in masking] == [1, 2]
    assert guardrail_service.mask_text(f"a {WORD}", masking, {}) == "a [REDACTED]"


# ─── The rule routes ─────────────────────────────────────────────────────────


@pytest.fixture
def client(statements, monkeypatch):
    async def nothing(*_args, **_kwargs):
        pass

    monkeypatch.setattr(crud_router, "notify_config_change", nothing)
    monkeypatch.setattr(crud_router, "record_guardrail_change", nothing)
    app = FastAPI()

    @app.middleware("http")
    async def admin(request: Request, call_next):
        request.state.organization_id = ORG
        request.state.user_id = 1
        request.state.role = "Admin"
        return await call_next(request)

    app.include_router(crud_router.router)
    return TestClient(app)


NEW_RULE = {"guardrail_type": "content_filter", "name": "word", "config": {"type": "keyword", "pattern": WORD}}


@pytest.mark.parametrize("scope", ["input", "output", "both"])
def test_the_three_scopes_are_stored(client, statements, scope):
    assert client.post("/guardrails", json={**NEW_RULE, "scope": scope}).status_code == 200
    assert client.patch("/guardrails/1", json={"scope": scope}).status_code == 200
    assert [params["scope"] for _sql, params in statements] == [scope, scope]


@pytest.mark.parametrize("scope", ["all", "", "Output", None, ["input"], {"a": 1}])
def test_another_scope_is_refused(client, statements, scope):
    for answer in (
        client.post("/guardrails", json={**NEW_RULE, "scope": scope}),
        client.patch("/guardrails/1", json={"scope": scope}),
    ):
        assert answer.status_code == 400
        assert answer.json()["detail"] == "scope must be one of ['both', 'input', 'output']"
    assert statements == []


def test_a_new_rule_checks_prompts_and_a_change_of_another_field_keeps_the_scope(client, statements):
    assert client.post("/guardrails", json=NEW_RULE).status_code == 200
    assert statements[0][1]["scope"] == "input"
    assert client.patch("/guardrails/1", json={"action": "mask"}).status_code == 200
    assert "scope" not in statements[1][1]


# ─── The migration ───────────────────────────────────────────────────────────


@pytest.mark.parametrize("step", ["upgrade", "downgrade"])
def test_the_migration_locks_the_log_before_the_rules(monkeypatch, step):
    # The Logs page reads the log, then joins the rules. The other order here
    # could deadlock with it, and would lock the rules while the log is scanned.
    path = Path(__file__).resolve().parents[1] / "src/database/migrations/versions/a0031_guardrail_scope.py"
    spec = importlib.util.spec_from_file_location("a0031_for_test", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    sent = []
    monkeypatch.setattr(migration, "op", SimpleNamespace(execute=sent.append))

    getattr(migration, step)()

    locking = [sql for sql in sent if sql.startswith(("ALTER TABLE", "LOCK TABLE", "UPDATE"))]
    tables = ["log" if "ai_gateway_guardrail_logs" in sql else "rules" for sql in locking]
    assert set(tables) == {"log", "rules"}
    assert tables == sorted(tables)  # every "log" before the first "rules"
    # A stronger lock taken later on a table can deadlock too: the first is the strongest.
    assert locking[tables.index("rules")].startswith(("LOCK TABLE", "ALTER TABLE"))
