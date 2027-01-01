"""The risk conditions read one organization, and a failing one is logged without
hiding the others."""

import logging

import pytest

import services.risk_conditions as risk_conditions


@pytest.mark.parametrize("condition", risk_conditions.CONDITION_DEFINITIONS, ids=lambda c: c["id"])
async def test_a_condition_reads_only_its_own_organization(condition, monkeypatch):
    # tests/test_risk_conditions_db.py runs the statements themselves.
    asked = []

    async def one(query, params):
        asked.append((query, params))

    async def many(query, params):
        asked.append((query, params))
        return []

    monkeypatch.setattr(risk_conditions, "_fetch_one", one)
    monkeypatch.setattr(risk_conditions, "_fetch_all", many)
    await risk_conditions._EVALUATOR_MAP[condition["id"]](7, condition["default_threshold"])
    assert asked
    for query, params in asked:
        assert "organization_id = :org_id" in query and params["org_id"] == 7


@pytest.mark.parametrize("condition, only_prompts", [
    ("no_guardrails", "g.scope IN ('input', 'both')"),
    ("pii_exposure", "gl.direction = 'input'"),
])
async def test_conditions_about_prompts_leave_answers_out(condition, only_prompts, monkeypatch):
    # tests/test_risk_conditions_db.py shows what the statements find.
    asked = []

    async def ask(query, params):
        asked.append(query)
        return []

    monkeypatch.setattr(risk_conditions, "_fetch_one", ask)
    monkeypatch.setattr(risk_conditions, "_fetch_all", ask)
    await risk_conditions._EVALUATOR_MAP[condition](7, {})
    assert [only_prompts in query for query in asked] == [True]


async def test_failing_condition_is_logged_and_the_others_still_report(monkeypatch, caplog):
    async def no_settings(org_id):
        return []

    async def no_pending(org_id):
        return set()

    async def broken(org_id, threshold):
        raise RuntimeError('column ep.org_id does not exist')

    async def quiet(org_id, threshold):
        return {"condition_id": "quiet", "detected": True}

    monkeypatch.setattr(risk_conditions, "get_risk_settings", no_settings)
    monkeypatch.setattr(risk_conditions, "get_all_pending_condition_ids", no_pending)
    monkeypatch.setattr(
        risk_conditions,
        "CONDITION_DEFINITIONS",
        [{"id": "broken", "default_threshold": {}}, {"id": "quiet", "default_threshold": {}}],
    )
    monkeypatch.setattr(risk_conditions, "_EVALUATOR_MAP", {"broken": broken, "quiet": quiet})

    with caplog.at_level(logging.ERROR, logger="uvicorn"):
        results = await risk_conditions.evaluate_all_conditions(7)

    assert results[0]["detected"] is False
    # The database's own message stays in the log, not in the response.
    assert results[0]["error"] == "Evaluation failed"
    assert results[1]["detected"] is True
    assert "Risk condition broken failed for org 7" in caplog.text
    assert "column ep.org_id does not exist" in caplog.text
