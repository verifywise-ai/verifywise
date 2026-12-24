"""scripts/vw-tool-hook.sh as an agent runs it: a real process, against a stub gateway.

What the call itself holds never makes the script let it run unchecked. An
outage follows the fail mode.
"""

import json
import os
import shutil
import socket
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "vw-tool-hook.sh"
KEY = "sk-mcp-not-a-real-key"
MARK = "Joanna"  # in every call; never in what the script prints
ALLOW, DENY = 0, 2


def _all_of(name):
    """Each different one on this machine: macOS has bash 3.2 and its own jq."""
    found = [shutil.which(name, path=folder) for folder in ("/bin", "/usr/bin", *os.environ["PATH"].split(":"))]
    return list({os.path.realpath(path): path for path in reversed(found) if path}.values())


SHELLS, JQS = _all_of("bash"), _all_of("jq")

pytestmark = pytest.mark.skipif(not (SHELLS and JQS and shutil.which("curl")), reason="needs bash, jq and curl")


class Gateway:
    """Keeps every body and answers with .status and .answer."""

    def __init__(self):
        self.status, self.answer, self.answers_first = 200, {"decision": "allow"}, False
        self.asked: list[tuple[str, bytes]] = []
        gateway = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_POST(self):
                if gateway.answers_first:
                    self._answer()
                body = self.rfile.read(int(self.headers["content-length"]))
                gateway.asked.append((self.path, body))
                assert self.headers["authorization"] == f"Bearer {KEY}"
                if not gateway.answers_first:
                    self._answer()

            def do_GET(self):
                self._answer({"status": "approved"})

            def _answer(self, answer=None):
                answer = answer or gateway.answer
                reply = answer if isinstance(answer, bytes) else json.dumps(answer).encode()
                self.send_response(gateway.status)
                self.send_header("content-length", str(len(reply)))
                self.end_headers()
                self.wfile.write(reply)
                self.wfile.flush()

            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def gateway():
    stub = Gateway()
    yield stub
    stub.close()


@pytest.fixture(params=[(shell, jq) for shell in SHELLS for jq in JQS], ids=lambda pair: " ".join(pair))
def run(request, gateway, tmp_path):
    shell, jq = request.param
    tools, temporary = tmp_path / "bin", tmp_path / "tmp"
    tools.mkdir()
    temporary.mkdir()
    (tools / "jq").symlink_to(jq)

    def run(call, url=None, **env):
        """The exit code and the error output for a call, given as JSON text."""
        done = subprocess.run(
            [shell, str(SCRIPT)],
            input=call if isinstance(call, bytes) else call.encode(),
            capture_output=True,
            timeout=60,
            env={
                "PATH": f"{tools}:/usr/bin:/bin", "HOME": str(tmp_path), "TMPDIR": str(temporary),
                "VW_GATEWAY_URL": url or gateway.url, "VW_AGENT_KEY": KEY, "VW_TIMEOUT": "20", **env,
            },
        )
        output = (done.stdout + done.stderr).decode()
        assert MARK not in output and KEY not in output
        assert list(temporary.iterdir()) == []
        return done.returncode, output

    return run


def _call(tool_input, **fields):
    """A call as Claude Code sends it, with tool_input as JSON text."""
    rest = json.dumps({"session_id": "s1", "tool_use_id": "u1", "hook_event_name": "PreToolUse", **fields})
    return f'{{"tool_name": "Bash", "tool_input": {tool_input}, {rest[1:]}'


ORDINARY = {"command": f"echo '{MARK} \\ \" $HOME `id`'\n\t\u00e9 \U0001f600", "timeout": 1.50, "n": [1, None, True, {}]}


def test_an_ordinary_call_is_sent_as_it_is(gateway, run):
    assert run(_call(json.dumps(ORDINARY))) == (ALLOW, "")
    [(path, body)] = gateway.asked
    assert path == "/v1/mcp/hook"
    assert json.loads(body) == {"tool_name": "Bash", "arguments": ORDINARY, "session_id": "s1", "tool_use_id": "u1"}
    assert list(json.loads(body)["arguments"]) == list(ORDINARY)


@pytest.mark.parametrize("call, sent", [
    ("{}", {"tool_name": "unknown", "arguments": {}}),
    ('{"tool": {"name": "Read"}, "arguments": {"path": "a"}}', {"tool_name": "Read", "arguments": {"path": "a"}}),
    ('{"tool_name": "Bash", "tool_input": null}', {"tool_name": "Bash", "arguments": {}}),
])
def test_what_is_missing_is_filled_in_as_before(gateway, run, call, sent):
    assert run(call)[0] == ALLOW
    assert json.loads(gateway.asked[0][1]) == {**sent, "session_id": "", "tool_use_id": ""}


def test_a_nul_stays_in_the_call(gateway, run):
    assert run(_call(r'{"command": "l\u0000s"}'))[0] == ALLOW
    assert json.loads(gateway.asked[0][1])["arguments"] == {"command": "l\0s"}


@pytest.mark.parametrize("tool_input", [["ls", MARK], "ls", 0, False], ids=str)
def test_input_that_is_no_object_is_wrapped_as_the_sdk_does(gateway, run, tool_input):
    assert run(_call(json.dumps(tool_input)))[0] == ALLOW
    assert json.loads(gateway.asked[0][1])["arguments"] == {"input": tool_input}


def test_the_answer_of_the_gateway_counts(gateway, run):
    gateway.answer = {"decision": "deny", "reason": "no such command"}
    code, output = run(_call("{}"), VW_FAIL_MODE="open")
    assert (code, output) == (DENY, "Blocked by VerifyWise: no such command\n")
    gateway.answer = {"decision": "approval_required", "approval_id": 7, "poll_endpoint": "/v1/mcp/approvals/7/status"}
    code, output = run(_call("{}"), VW_FAIL_MODE="closed")
    assert code == ALLOW and "Approved by VerifyWise" in output


@pytest.mark.parametrize("mode", ["open", "closed"])
@pytest.mark.parametrize("depth", [200, 256, 300, 11_000])
def test_a_nested_call_is_sent_whole_or_denied(gateway, run, depth, mode):
    """How deep jq goes depends on its version."""
    nested = "[" * depth + f'"{MARK}"' + "]" * depth
    code, output = run(_call(f'{{"a": {nested}}}'), VW_FAIL_MODE=mode)
    if depth == 200 or code == ALLOW:
        assert code == ALLOW
        assert gateway.asked[0][1].count(b"[") == depth and MARK.encode() in gateway.asked[0][1]
    else:
        assert (code, gateway.asked) == (DENY, [])
        assert output.startswith("Blocked by VerifyWise: ")


@pytest.mark.parametrize("call", [
    _call(rf'{{"command": "{MARK} \ud83d x"}}'),
    _call(rf'{{"command": "{MARK} \ud83d\u0041"}}'),
    "", " \n", "{", f'"{MARK}"', f'["{MARK}"]', "null", f'{{"tool": "{MARK}"}}', _call("{}") + _call("{}"),
], ids=["half a pair", "half a pair, escape", "empty", "blank", "cut off", "text", "list", "null", "tool", "two calls"])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_call_that_cannot_be_read_is_denied(gateway, run, call, mode):
    code, output = run(call, VW_FAIL_MODE=mode)
    assert (code, gateway.asked) == (DENY, [])
    assert output.startswith("Blocked by VerifyWise: ")


@pytest.mark.parametrize("size", [200_000, 1_100_000, 11_000_000])
def test_a_large_write_is_sent_whole(gateway, run, size):
    content = (f"{MARK} \\ \n" * (size // 8))[:size]
    assert run(_call(json.dumps({"content": content}))) == (ALLOW, "")
    assert json.loads(gateway.asked[0][1])["arguments"] == {"content": content}


@pytest.mark.parametrize("status", [400, 413, 422])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_call_the_gateway_turns_away_is_denied(gateway, run, status, mode):
    gateway.status, gateway.answer = status, {"detail": f"cannot read {MARK}"}
    code, output = run(_call("{}"), VW_FAIL_MODE=mode)
    assert code == DENY and f"HTTP {status}" in output


def test_a_call_turned_away_before_it_is_read_is_denied(gateway, run):
    gateway.status, gateway.answers_first = 413, True
    assert run(_call(json.dumps({"content": "a" * 11_000_000})))[0] == DENY


@pytest.mark.parametrize("status", [404, 429, 500, 502, 503])
@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_other_errors_follow_the_fail_mode(gateway, run, status, mode, code):
    gateway.status, gateway.answer = status, {"detail": MARK}
    assert run(_call("{}"), VW_FAIL_MODE=mode)[0] == code


@pytest.mark.parametrize("answer", [
    {"decision": "rate_limited"}, {"decision": MARK}, {}, b"", f"<html>{MARK}".encode(), {"decision": "approval_required"},
], ids=["rate limited", "unknown", "none", "empty", "no JSON", "no approval id"])
@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_an_answer_without_a_decision_follows_the_fail_mode(gateway, run, answer, mode, code):
    gateway.answer = answer or b" "
    assert run(_call("{}"), VW_FAIL_MODE=mode)[0] == code


@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_an_outage_follows_the_fail_mode(run, mode, code):
    nobody = "http://127.0.0.1:1"
    assert run(_call(json.dumps(ORDINARY)), nobody, VW_FAIL_MODE=mode)[0] == code
    assert run(_call(json.dumps({"content": "a" * 1_100_000})), nobody, VW_FAIL_MODE=mode)[0] == code


@pytest.mark.parametrize("code", [26, 27])
def test_a_call_too_large_for_curl_is_denied(gateway, run, tmp_path, code):
    curl = tmp_path / "bin" / "curl"
    curl.write_text(f"#!/bin/sh\nprintf '\\n000'\nexit {code}\n")  # as curl does without an answer
    curl.chmod(0o755)
    assert run(_call(json.dumps(ORDINARY)))[0] == DENY


@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_a_timeout_follows_the_fail_mode(run, mode, code):
    with socket.create_server(("127.0.0.1", 0)) as silent:
        url = f"http://127.0.0.1:{silent.getsockname()[1]}"
        assert run(_call("{}"), url, VW_FAIL_MODE=mode, VW_TIMEOUT="1")[0] == code


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_result_never_blocks_and_can_be_large(gateway, run, mode):
    response = {"stdout": MARK * 200_000}
    call = _call("{}", hook_event_name="PostToolUse", tool_response=response)
    assert run(call, VW_FAIL_MODE=mode) == (ALLOW, "")
    [(path, body)] = gateway.asked
    assert path == "/v1/mcp/hook/result"
    assert json.loads(body) == {"tool_name": "Bash", "tool_response": response, "session_id": "s1", "tool_use_id": "u1"}
    gateway.status = 400
    assert run(call, VW_FAIL_MODE=mode) == (ALLOW, "")
    assert run(call, "http://127.0.0.1:1", VW_FAIL_MODE=mode) == (ALLOW, "")
