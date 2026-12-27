"""Which request headers name the agent run a call belongs to."""

import pytest
from starlette.requests import Request

from utils.agent_run_id import extract_run_id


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
