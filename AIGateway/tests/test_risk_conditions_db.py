"""Risk detection, suggestions and accept/dismiss against a real PostgreSQL.

Needs a migrated database named in RISK_TEST_DB_NAME (the DB_HOST, DB_PORT,
DB_USER and DB_PASSWORD variables give the rest); skipped otherwise. Every test
runs in a transaction that is rolled back, with organizations of its own, so the
database is left as it was.
"""

import asyncio
import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

pytest.importorskip("asyncpg")

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

DB_NAME = os.getenv("RISK_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="RISK_TEST_DB_NAME not set")


@pytest.fixture
async def session_factory(monkeypatch):
    """get_db bound to one connection whose transaction is rolled back at the end."""
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    import crud.risk
    import routers.risk
    import services.risk_conditions

    url = URL.create(
        "postgresql+asyncpg",
        username=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        database=DB_NAME,
    )
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": "verifywise"}})
    connection = await engine.connect()
    transaction = await connection.begin()
    # The evaluators run in parallel; one connection takes one statement at a time.
    lock = asyncio.Lock()

    @asynccontextmanager
    async def test_db():
        async with lock:
            async with AsyncSession(
                bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
            ) as session:
                yield session

    for module in (crud.risk, routers.risk, services.risk_conditions):
        monkeypatch.setattr(module, "get_db", test_db)
    try:
        yield test_db
    finally:
        await transaction.rollback()
        await connection.close()
        await engine.dispose()


@pytest.fixture
async def sql(session_factory):
    from sqlalchemy import text

    async def run(statement, **params):
        async with session_factory() as session:
            result = await session.execute(text(statement), params)
            rows = [dict(r) for r in result.mappings().all()] if result.returns_rows else []
            await session.commit()
            return rows

    return run


async def _org(sql) -> int:
    return (await sql("INSERT INTO organizations (name) VALUES ('risk test') RETURNING id"))[0]["id"]


async def _user(sql) -> int:
    rows = await sql(
        "INSERT INTO users (name, email, password_hash, created_at, updated_at) "
        "VALUES ('Risk Tester', 'risk-' || gen_random_uuid() || '@example.test', 'x', NOW(), NOW()) RETURNING id"
    )
    return rows[0]["id"]


async def _endpoint(sql, org, provider="openai", active=True) -> int:
    rows = await sql(
        "INSERT INTO ai_gateway_endpoints (organization_id, display_name, slug, provider, model, is_active) "
        "VALUES (:org, 'ep', 'ep-' || gen_random_uuid(), :provider, 'm', :active) RETURNING id",
        org=org,
        provider=provider,
        active=active,
    )
    return rows[0]["id"]


async def _guardrail(sql, org, active=True, scope="input"):
    await sql(
        "INSERT INTO ai_gateway_guardrails (organization_id, guardrail_type, name, config, action, is_active, scope) "
        "VALUES (:org, 'pii', 'g', '{}', 'mask', :active, :scope)",
        org=org,
        active=active,
        scope=scope,
    )


async def _guardrail_log(sql, org, kind="pii", days_ago=0, direction="input"):
    await sql(
        "INSERT INTO ai_gateway_guardrail_logs (organization_id, guardrail_type, action_taken, created_at, direction) "
        "VALUES (:org, :kind, 'masked', NOW() - INTERVAL '1 day' * :days_ago, :direction)",
        org=org,
        kind=kind,
        days_ago=days_ago,
        direction=direction,
    )


async def _spend(sql, org, cost=1.0, provider="openai", status=200, days_ago=0, count=1, endpoint=None, key=None):
    await sql(
        "INSERT INTO ai_gateway_spend_logs (organization_id, endpoint_id, virtual_key_id, model, provider, "
        "prompt_tokens, completion_tokens, total_tokens, cost_usd, status_code, created_at) "
        "SELECT :org, :endpoint, :key, 'm', :provider, 1, 1, 2, :cost, :status, "
        "NOW() - INTERVAL '1 day' * :days_ago FROM generate_series(1, :count)",
        org=org,
        endpoint=endpoint,
        key=key,
        provider=provider,
        cost=cost,
        status=status,
        days_ago=days_ago,
        count=count,
    )


async def _budget(sql, org, limit, spent):
    await sql(
        "INSERT INTO ai_gateway_budgets (organization_id, monthly_limit_usd, current_spend_usd, is_hard_limit) "
        "VALUES (:org, :limit, :spent, FALSE)",
        org=org,
        limit=limit,
        spent=spent,
    )


async def _key(sql, org, age_days, revoked=False) -> int:
    rows = await sql(
        "INSERT INTO ai_gateway_virtual_keys (organization_id, key_hash, key_prefix, name, current_spend_usd, "
        "is_active, revoked_at, created_at) VALUES (:org, gen_random_uuid()::text, 'sk-test', 'key', 0, TRUE, "
        "CASE WHEN :revoked THEN NOW() END, NOW() - INTERVAL '1 day' * :age_days) RETURNING id",
        org=org,
        revoked=revoked,
        age_days=age_days,
    )
    return rows[0]["id"]


async def _evaluate(condition_id, org) -> dict:
    from services.risk_conditions import _EVALUATOR_MAP, CONDITION_DEFINITIONS

    threshold = next(d for d in CONDITION_DEFINITIONS if d["id"] == condition_id)["default_threshold"]
    return await _EVALUATOR_MAP[condition_id](org, threshold)


async def test_pii_exposure(sql):
    org, quiet, other = await _org(sql), await _org(sql), await _org(sql)
    await _guardrail_log(sql, org)
    await _guardrail_log(sql, quiet, kind="content_filter")
    await _guardrail_log(sql, quiet, days_ago=8)
    await _guardrail_log(sql, other)

    fired = await _evaluate("pii_exposure", org)
    assert fired["detected"] and fired["evidence"]["pii_count"] == 1
    assert not (await _evaluate("pii_exposure", quiet))["detected"]


async def test_pii_exposure_counts_prompts_only(sql):
    org, answers = await _org(sql), await _org(sql)
    await _guardrail_log(sql, org)
    await _guardrail_log(sql, org, direction="output")
    await _guardrail_log(sql, answers, direction="output")

    assert (await _evaluate("pii_exposure", org))["evidence"]["pii_count"] == 1
    assert not (await _evaluate("pii_exposure", answers))["detected"]


async def test_no_guardrails(sql):
    org, guarded, other = await _org(sql), await _org(sql), await _org(sql)
    endpoint = await _endpoint(sql, org)
    await _endpoint(sql, org, active=False)
    await _guardrail(sql, org, active=False)
    await _guardrail(sql, other)
    await _endpoint(sql, guarded)
    await _guardrail(sql, guarded)

    fired = await _evaluate("no_guardrails", org)
    assert fired["detected"]
    assert fired["evidence"]["unprotected_endpoints"] == [{"id": endpoint, "name": "ep"}]
    assert not (await _evaluate("no_guardrails", guarded))["detected"]


@pytest.mark.parametrize("scopes, detected", [
    (["output"], True),
    (["both"], False),
    (["output", "input"], False),
])
async def test_a_rule_for_answers_only_leaves_prompts_unguarded(sql, scopes, detected):
    org = await _org(sql)
    await _endpoint(sql, org)
    for scope in scopes:
        await _guardrail(sql, org, scope=scope)

    assert (await _evaluate("no_guardrails", org))["detected"] is detected


async def test_budget_exhaustion(sql):
    org, under, none, other = [await _org(sql) for _ in range(4)]
    await _budget(sql, org, 100, 85)
    await _budget(sql, under, 100, 50)
    await _budget(sql, other, 100, 100)

    fired = await _evaluate("budget_exhaustion", org)
    assert fired["detected"] and fired["evidence"]["percent_used"] == 85.0
    assert not (await _evaluate("budget_exhaustion", under))["detected"]
    assert not (await _evaluate("budget_exhaustion", none))["detected"]


async def test_provider_concentration(sql):
    org, spread, other = await _org(sql), await _org(sql), await _org(sql)
    await _spend(sql, org, cost=9)
    await _spend(sql, org, cost=1, provider="anthropic")
    await _spend(sql, spread, cost=5)
    await _spend(sql, spread, cost=5, provider="anthropic")
    await _spend(sql, other, cost=1000)

    fired = await _evaluate("provider_concentration", org)
    assert fired["detected"] and fired["evidence"]["top_provider"] == "openai"
    assert fired["evidence"]["total_spend_usd"] == 10.0
    assert not (await _evaluate("provider_concentration", spread))["detected"]


async def test_error_rate_spike(sql):
    org, steady, other = await _org(sql), await _org(sql), await _org(sql)
    await _spend(sql, org, status=500, count=10)
    await _spend(sql, org, days_ago=3, count=90)
    await _spend(sql, steady, count=9)
    await _spend(sql, steady, status=500)
    await _spend(sql, steady, days_ago=3, count=81)
    await _spend(sql, steady, status=500, days_ago=3, count=9)
    await _spend(sql, other, status=500, count=50)

    fired = await _evaluate("error_rate_spike", org)
    assert fired["detected"] and fired["evidence"]["err_24h"] == 10
    assert fired["evidence"]["req_7d"] == 100
    assert not (await _evaluate("error_rate_spike", steady))["detected"]


async def test_cost_anomaly(sql):
    org, steady, other = await _org(sql), await _org(sql), await _org(sql)
    await _spend(sql, org, cost=10)
    for days_ago in range(7):
        await _spend(sql, steady, cost=2, days_ago=days_ago)
    await _spend(sql, other, cost=1000)

    fired = await _evaluate("cost_anomaly", org)
    assert fired["detected"] and fired["evidence"]["today_cost_usd"] == 10.0
    assert not (await _evaluate("cost_anomaly", steady))["detected"]


async def test_stale_virtual_key(sql):
    org, fresh, other = await _org(sql), await _org(sql), await _org(sql)
    old = await _key(sql, org, age_days=100)
    await _spend(sql, org, key=old)
    await _spend(sql, fresh, key=await _key(sql, fresh, age_days=10))
    await _spend(sql, fresh, key=await _key(sql, fresh, age_days=100, revoked=True))
    await _key(sql, fresh, age_days=100)  # old, never used
    await _spend(sql, other, key=await _key(sql, other, age_days=100))

    fired = await _evaluate("stale_virtual_key", org)
    assert [k["id"] for k in fired["evidence"]["stale_keys"]] == [old]
    assert not (await _evaluate("stale_virtual_key", fresh))["detected"]


async def test_unused_endpoint(sql):
    org, busy, other = await _org(sql), await _org(sql), await _org(sql)
    idle = await _endpoint(sql, org)
    await _endpoint(sql, org, active=False)
    await _spend(sql, org, endpoint=idle, days_ago=31)
    await _spend(sql, busy, endpoint=await _endpoint(sql, busy))
    await _endpoint(sql, other)

    fired = await _evaluate("unused_endpoint", org)
    assert [e["id"] for e in fired["evidence"]["unused_endpoints"]] == [idle]
    assert not (await _evaluate("unused_endpoint", busy))["detected"]


# ---------------------------------------------------------------------------
# The routes: detect, list, settings, accept, dismiss
# ---------------------------------------------------------------------------


def _client(org, user, role="Admin"):
    import httpx
    from fastapi import FastAPI

    from middlewares.tenant import TenantMiddleware
    from routers.risk import router

    app = FastAPI()
    app.add_middleware(TenantMiddleware)
    app.include_router(router, prefix="/internal")
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://gateway/internal/risk",
        headers={"x-organization-id": str(org), "x-user-id": str(user), "x-role": role},
    )


async def _org_with_one_risk(sql):
    """An organization whose only detection is "no guardrails"."""
    org, user = await _org(sql), await _user(sql)
    endpoint = await _endpoint(sql, org)
    await _spend(sql, org, cost=0, endpoint=endpoint)
    return org, user


async def test_detect_creates_one_pending_suggestion_and_lists_it(sql):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        first = (await client.post("/detect")).json()
        second = (await client.post("/detect")).json()
        listed = (await client.get("/suggestions")).json()["suggestions"]

    assert [r.get("error") for r in first["results"]] == [None] * 8
    assert first["new_suggestions_count"] == 1
    assert second["new_suggestions_count"] == 0
    assert [(s["condition_id"], s["status"]) for s in listed] == [("no_guardrails", "pending")]
    assert listed[0]["evidence"]["count"] == 1
    assert listed[0]["compliance_tags"] == ["EU AI Act Art. 9", "ISO 42001"]


async def test_saved_threshold_and_severity_are_applied(sql):
    org, user = await _org(sql), await _user(sql)
    await _budget(sql, org, 100, 50)  # below the default 80%
    async with _client(org, user) as client:
        saved = await client.put(
            "/settings/budget_exhaustion",
            json={"is_enabled": True, "threshold": {"percent": 40}, "severity_override": "critical"},
        )
        assert saved.status_code == 200, saved.text
        settings = (await client.get("/settings")).json()["settings"]
        detected = (await client.post("/detect")).json()["new_suggestions"]

    budget = next(s for s in settings if s["condition_id"] == "budget_exhaustion")
    assert budget["threshold"] == {"percent": 40}
    assert [(s["condition_id"], s["severity"]) for s in detected] == [("budget_exhaustion", "critical")]
    assert detected[0]["evidence"]["threshold_percent"] == 40


async def _pending(client) -> dict:
    await client.post("/detect")
    return (await client.get("/suggestions", params={"status": "pending"})).json()["suggestions"][0]


async def test_accept_without_a_body_creates_and_links_the_risk(sql):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)
        response = await client.post(f"/suggestions/{suggestion['id']}/accept")
        again = await client.post(f"/suggestions/{suggestion['id']}/accept")

    assert response.status_code == 200, response.text
    risk_id = response.json()["risk_id"]
    assert response.json()["suggestion"]["accepted_risk_id"] == risk_id
    assert response.json()["suggestion"]["reviewed_by"] == user
    assert again.status_code == 404
    risks = await sql(
        "SELECT id, risk_name, risk_description, severity::text, current_risk_level::text, "
        "risk_category::text, mitigation_status::text, mitigation_plan FROM risks WHERE organization_id = :org",
        org=org,
    )
    assert risks == [
        {
            "id": risk_id,
            "risk_name": suggestion["title"],
            "risk_description": suggestion["description"],
            "severity": "Moderate",
            "current_risk_level": "Medium risk",
            "risk_category": '{"Operational risk"}',
            "mitigation_status": "Not Started",
            "mitigation_plan": suggestion["suggested_mitigation"],
        }
    ]


async def test_accept_uses_the_fields_the_form_sends(sql):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)
        url = f"/suggestions/{suggestion['id']}/accept"
        bad_severity = await client.post(url, json={"severity": "enormous"})
        long_name = await client.post(url, json={"risk_name": "x" * 256})
        response = await client.post(
            url,
            json={
                "risk_name": "Edited name",
                "risk_description": "Edited description",
                "severity": "critical",
                "risk_category": ["Operational"],
                "mitigation_plan": "",
            },
        )

    assert (bad_severity.status_code, long_name.status_code) == (400, 400)
    assert response.status_code == 200, response.text
    risk = (
        await sql(
            "SELECT risk_name, risk_description, severity::text, current_risk_level::text, mitigation_plan "
            "FROM risks WHERE organization_id = :org",
            org=org,
        )
    )[0]
    assert risk == {
        "risk_name": "Edited name",
        "risk_description": "Edited description",
        "severity": "Catastrophic",
        "current_risk_level": "Very high risk",
        "mitigation_plan": "",
    }


async def test_accept_reads_an_unknown_saved_severity_as_medium(sql):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        await client.put(
            "/settings/no_guardrails",
            json={"is_enabled": True, "threshold": {}, "severity_override": "urgent"},
        )
        suggestion = await _pending(client)
        response = await client.post(f"/suggestions/{suggestion['id']}/accept")

    assert suggestion["severity"] == "urgent"
    assert response.status_code == 200, response.text
    risks = await sql("SELECT severity::text FROM risks WHERE organization_id = :org", org=org)
    assert risks == [{"severity": "Moderate"}]


async def test_two_accepts_at_once_create_one_risk(sql, monkeypatch):
    import routers.risk

    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)

        async def read_before_the_other_accept(_org_id, status=None):
            return [suggestion]

        monkeypatch.setattr(routers.risk, "get_suggestions", read_before_the_other_accept)
        url = f"/suggestions/{suggestion['id']}/accept"
        responses = [await client.post(url), await client.post(url)]

    assert [r.status_code for r in responses] == [200, 409]
    assert len(await sql("SELECT id FROM risks WHERE organization_id = :org", org=org)) == 1


async def test_accept_works_under_row_level_security(sql):
    # The test user is a superuser and bypasses RLS; the app role does not.
    if not await sql("SELECT 1 AS one FROM pg_roles WHERE rolname = 'verifywise_app'"):
        pytest.skip("role verifywise_app not in this database")
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)
        await sql("SET LOCAL ROLE verifywise_app")
        try:
            response = await client.post(f"/suggestions/{suggestion['id']}/accept")
        finally:
            await sql("RESET ROLE")

    assert response.status_code == 200, response.text


async def test_dismiss_with_and_without_a_reason(sql):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        first = await _pending(client)
        no_reason = await client.post(f"/suggestions/{first['id']}/dismiss", json={"dismiss_reason": ""})
        second = await _pending(client)
        with_reason = await client.post(
            f"/suggestions/{second['id']}/dismiss", json={"dismiss_reason": " handled "}
        )

    assert no_reason.status_code == 200, no_reason.text
    assert no_reason.json()["suggestion"]["dismiss_reason"] is None
    assert with_reason.json()["suggestion"]["dismiss_reason"] == "handled"
    assert with_reason.json()["suggestion"]["status"] == "dismissed"


@pytest.mark.parametrize("role", ["Reviewer", "Editor", "Auditor"])
async def test_only_an_admin_accepts_or_dismisses(sql, role):
    org, user = await _org_with_one_risk(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)
    async with _client(org, user, role) as client:
        accept = await client.post(f"/suggestions/{suggestion['id']}/accept")
        dismiss = await client.post(f"/suggestions/{suggestion['id']}/dismiss", json={"dismiss_reason": "x"})

    assert (accept.status_code, dismiss.status_code) == (403, 403)
    assert await sql("SELECT id FROM risks WHERE organization_id = :org", org=org) == []


async def test_another_organization_cannot_accept_or_dismiss(sql):
    org, user = await _org_with_one_risk(sql)
    other = await _org(sql)
    async with _client(org, user) as client:
        suggestion = await _pending(client)
    async with _client(other, user) as client:
        accept = await client.post(f"/suggestions/{suggestion['id']}/accept")
        dismiss = await client.post(f"/suggestions/{suggestion['id']}/dismiss", json={"dismiss_reason": "x"})

    assert (accept.status_code, dismiss.status_code) == (404, 404)


async def test_an_explicit_null_takes_a_saved_severity_back(sql):
    from types import SimpleNamespace

    from routers.risk import UpsertRiskSettingBody, upsert_risk_setting_route

    org = await _org(sql)
    request = SimpleNamespace(state=SimpleNamespace(organization_id=org, user_id=1, role="Admin"))

    async def put(**body):
        saved = await upsert_risk_setting_route("pii_exposure", UpsertRiskSettingBody(**body), request)
        return saved["setting"]["severity_override"]

    assert await put(severity_override="critical") == "critical"
    assert await put(is_enabled=False) == "critical"  # not sent: kept
    assert await put(severity_override=None) is None
