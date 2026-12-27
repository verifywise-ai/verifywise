"""scripts/vw-tool-hook.sh: a rejected agent key blocks the tool whatever the
fail mode, and the fail mode decides only for a gateway that gives no answer.
curl is faked, so no live services; needs bash and jq."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

HOOK = Path(__file__).parents[2] / "scripts" / "vw-tool-hook.sh"
APPROVAL = '{"decision":"approval_required","approval_id":1,"poll_endpoint":"/v1/mcp/approvals/1/status"}'

pytestmark = pytest.mark.skipif(not shutil.which("jq"), reason="jq not installed")


def _run(tmp_path, *replies, **env):
    """Run the hook against a curl that answers each call with the next
    (status, body); status None is a connection failure."""
    for i, (status, body) in enumerate(replies):
        (tmp_path / f"{i}").write_text("printf '\\n000 0.000000'; exit 7" if status is None else f"printf '%s\\n%s' '{body}' {status}")
    curl = tmp_path / "curl"
    curl.write_text(f'#!/bin/sh\nn=$(cat {tmp_path}/n 2>/dev/null || echo 0)\necho $((n+1)) > {tmp_path}/n\n. {tmp_path}/$n\n')
    curl.chmod(0o755)
    return subprocess.run(
        ["bash", str(HOOK)], input='{"tool_name":"Bash","tool_input":{}}', text=True, capture_output=True, timeout=30,
        env={"PATH": f"{tmp_path}:{os.environ['PATH']}", "VW_GATEWAY_URL": "http://gateway.test",
             "VW_AGENT_KEY": "sk-mcp-test", **env},
    )


@pytest.mark.parametrize("status", [401, 403])
def test_a_rejected_key_is_denied_although_the_fail_mode_is_open(tmp_path, status):
    result = _run(tmp_path, (status, '{"detail":"Agent key has been revoked"}'), VW_FAIL_MODE="open")
    assert result.returncode == 2
    assert "rejected the agent key" in result.stderr


@pytest.mark.parametrize("status", [401, 403])
def test_a_key_rejected_while_waiting_for_approval_is_denied(tmp_path, status):
    result = _run(tmp_path, (200, APPROVAL), (status, "{}"), VW_APPROVAL_FAIL_MODE="open", VW_APPROVAL_WAIT="3")
    assert result.returncode == 2
    assert "rejected the agent key" in result.stderr


@pytest.mark.parametrize("reply", [(None, ""), (502, "bad gateway")])
@pytest.mark.parametrize("mode,code", [("open", 0), ("closed", 2)])
def test_a_gateway_that_gives_no_answer_follows_the_fail_mode(tmp_path, reply, mode, code):
    assert _run(tmp_path, reply, VW_FAIL_MODE=mode).returncode == code
