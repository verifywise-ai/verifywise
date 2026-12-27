"""Which request headers name the agent run a call belongs to."""

import hashlib

import pytest
from starlette.requests import Request

from crud import mcp_approvals
from services import mcp_audit_service
from utils.agent_run_id import extract_run_id, storable_run_id, storable_tool_name


def _request(**headers):
    raw = [(k.replace("_", "-").encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw})


@pytest.mark.parametrize(
    "header",
    ["x_vw_agent_run_id", "x_session_id", "helicone_session_id", "x_litellm_session_id"],
)
def test_each_header_sets_the_run_id(header):
    assert extract_run_id(_request(**{header: " run-1 "})) == "run-1"


def test_the_verifywise_header_wins_over_the_litellm_one():
    request = _request(x_litellm_session_id="other", x_vw_agent_run_id="run-1")
    assert extract_run_id(request) == "run-1"


def test_no_header_means_no_run():
    assert extract_run_id(_request()) is None


def test_a_blank_header_does_not_hide_the_next_one():
    assert extract_run_id(_request(x_vw_agent_run_id=" ", x_session_id="run-1")) == "run-1"


@pytest.mark.parametrize("value", [None, "", "gw-1", "x" * 128, "séance 1"])
def test_ordinary_ids_are_stored_as_sent(value):
    assert storable_run_id(value) == value


@pytest.mark.parametrize("value", ["x" * 129, "a\nb", "a\x00b"])
def test_an_id_postgres_could_refuse_is_stored_as_its_digest(value):
    assert storable_run_id(value) == hashlib.sha256(value.encode()).hexdigest()


def test_a_long_header_is_shortened():
    assert len(extract_run_id(_request(x_session_id="x" * 5000))) == 64


@pytest.mark.parametrize(
    "name, stored",
    [("Bash", "Bash"), ("x" * 255, "x" * 255), ("x" * 256, "x" * 255), ("a\x00b", "a\ufffdb")],
)
def test_a_tool_name_is_stored_so_that_it_fits(name, stored):
    assert storable_tool_name(name) == stored


async def test_a_call_and_its_result_use_the_same_stored_ids(monkeypatch):
    executed = []

    class Db:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def execute(self, _sql, params):
            executed.append(params)
            raise RuntimeError("stop after the first statement")

    monkeypatch.setattr(mcp_audit_service, "get_db", Db)
    ids = {"organization_id": 1, "agent_key_id": 1, "session_id": "s" * 200, "tool_use_id": "a\x00b"}
    await mcp_audit_service.log_tool_call(
        server_id=None, tool_name="t" * 300, arguments={"a\x00": ["b\x00"]}, result_status="success",
        result_summary="", is_error=False, latency_ms=1, **ids,
    )
    await mcp_audit_service.update_tool_result(result_response={"r": "c\x00"}, result_truncated=False, outcome_event={}, **ids)

    logged, updated = executed
    assert len(logged["session_id"]) == len(logged["tool_use_id"]) == 64
    assert len(logged["tool_name"]) == 255
    assert (logged["session_id"], logged["tool_use_id"]) == (updated["session_id"], updated["tool_use_id"])
    assert "\\u0000" not in logged["arguments"] and "ufffd" in logged["arguments"]


async def test_an_approval_request_can_store_any_arguments(monkeypatch):
    """A NUL the model wrote must not turn "needs approval" into an error."""
    executed = []

    class Db:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def execute(self, _sql, params):
            executed.append(params)
            raise RuntimeError("stop after the first statement")

    monkeypatch.setattr(mcp_approvals, "get_db", Db)
    with pytest.raises(RuntimeError):
        await mcp_approvals.create_approval_request(1, {"tool_name": "t", "arguments": {"a": "b\x00"}})

    assert any("ufffd" in str(value) and "u0000" not in str(value) for value in executed[0].values())
