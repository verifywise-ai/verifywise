"""scripts/vw-tool-hook.sh as an agent runs it: a real process, against a stub gateway.

A call runs only when the gateway clearly allows it. An outage and missing setup
follow the fail mode, and everything else is a deny.
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "vw-tool-hook.sh"
KEY = "sk-mcp-not-a-real-key"
MARK = "Joanna"  # in every call; never in what the script prints
ALLOW, DENY = 0, 2
REJECTED = "Blocked by VerifyWise: the gateway rejected the agent key (HTTP {})\n"
UNFINISHED = "Blocked by VerifyWise: the check did not finish in time or lost its connection\n"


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
        self.poll = (200, {"status": "approved"})  # or "hang", "close", "stop" or a list, one for each poll
        self.delay = 0  # seconds before the answer to a call
        self.on_post = self.on_poll = lambda: None  # called before the answer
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
                gateway.on_post()
                time.sleep(gateway.delay)
                if not gateway.answers_first:
                    self._answer()

            def do_GET(self):
                assert self.headers["authorization"] == f"Bearer {KEY}"
                gateway.on_poll()
                poll = gateway.poll.pop(0) if isinstance(gateway.poll, list) else gateway.poll
                if poll == "stop":  # answers this one, and nobody listens after it
                    gateway.server.socket.close()
                    self.close_connection = True
                    poll = (200, {"status": "pending"})
                if poll in ("hang", "close"):
                    time.sleep(0.6 if poll == "hang" else 0)
                    self.close_connection = True
                    return
                self._answer(*reversed(poll))

            def _answer(self, answer=None, status=None):
                answer = gateway.answer if answer is None else answer
                reply = answer if isinstance(answer, bytes) else json.dumps(answer).encode()
                self.send_response(status or gateway.status)
                if 300 <= (status or gateway.status) < 400:
                    self.send_header("location", "/elsewhere")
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

    def run(call, url=None, _most=None, _kill_after=None, _kill=None, _edit=None, _wrap='exec "$@"', **env):
        """The exit code and the error output for a call, given as JSON text.
        _most: the upper bound of the time for a check, in a copy of the script.
        _edit: a text of the script and what stands there instead, in a copy.
        _wrap: what starts it, as shell code: "$@" is the script.
        _kill: what stops it after _kill_after seconds, else SIGTERM to all of its processes."""
        script = SCRIPT
        if _most:
            _edit = ("MOST_SECONDS=60", f"MOST_SECONDS={_most}")
        if _edit:
            script = tmp_path / "hook.sh"
            assert _edit[0] in SCRIPT.read_text()
            script.write_text(SCRIPT.read_text().replace(*_edit, 1))
        with subprocess.Popen(
            [shell, "-c", _wrap, "wrap", shell, str(script)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
            # A background job of a shell ignores these two, and a script cannot trap them then.
            preexec_fn=lambda: [signal.signal(number, signal.SIG_DFL) for number in (signal.SIGINT, signal.SIGQUIT)],
            env={
                "PATH": f"{tools}:/usr/bin:/bin", "HOME": str(tmp_path), "TMPDIR": str(temporary),
                "VW_GATEWAY_URL": url or gateway.url, "VW_AGENT_KEY": KEY, "VW_TIMEOUT": "20", **env,
            },
        ) as done:
            try:
                out, err = done.communicate(call if isinstance(call, bytes) else call.encode(), timeout=_kill_after or 60)
            except subprocess.TimeoutExpired:
                if not _kill_after:  # it hangs, and its own trap would make a deny of that
                    os.killpg(done.pid, signal.SIGKILL)
                    raise
                if _kill:
                    done.send_signal(_kill)
                else:
                    os.killpg(done.pid, signal.SIGTERM)
                out, err = done.communicate(timeout=10)
        output = (out + err).decode()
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


def test_the_agent_that_makes_the_call_is_sent(gateway, run):
    call = {"tool_name": "Bash", "tool_input": ORDINARY, "session_id": "s1", "tool_use_id": "u1"}
    assert run(json.dumps({**call, "agent_id": "a1", "agent_type": "Explore"})) == (ALLOW, "")
    assert json.loads(gateway.asked[0][1]) == {
        "tool_name": "Bash", "arguments": ORDINARY, "session_id": "s1", "tool_use_id": "u1",
        "agent_id": "a1", "agent_type": "Explore",
    }


def test_a_shell_call_of_claude_desktop_is_sent_under_its_own_name(gateway, run):
    call = _call(json.dumps(ORDINARY)).replace('"Bash"', '"mcp__workspace__bash"', 1)
    assert run(call) == (ALLOW, "")
    assert json.loads(gateway.asked[0][1]) == {
        "tool_name": "mcp__workspace__bash", "arguments": ORDINARY, "session_id": "s1", "tool_use_id": "u1",
    }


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


@pytest.mark.parametrize("status", [401, 403])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_rejected_key_is_denied(gateway, run, status, mode):
    gateway.status, gateway.answer = status, {"detail": MARK}
    assert run(_call("{}"), VW_FAIL_MODE=mode) == (DENY, REJECTED.format(status))


@pytest.mark.parametrize("status", [408, 504])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_check_someone_on_the_way_gave_up_on_is_denied(gateway, run, status, mode):
    gateway.status, gateway.answer = status, {"detail": MARK}
    assert run(_call("{}"), VW_FAIL_MODE=mode) == (DENY, UNFINISHED)


def test_a_call_turned_away_before_it_is_read_is_denied(gateway, run):
    gateway.status, gateway.answers_first = 413, True
    assert run(_call(json.dumps({"content": "a" * 11_000_000})))[0] == DENY


ALLOWS = {"decision": "allow"}
OUTAGES = [
    (500, ALLOWS), (502, ALLOWS), (503, ALLOWS), (520, ALLOWS), (200, {"decision": "rate_limited"}),
]


@pytest.mark.parametrize("status, answer", OUTAGES, ids=str)
@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_an_outage_of_the_gateway_follows_the_fail_mode(gateway, run, status, answer, mode, code):
    gateway.status, gateway.answer = status, answer
    assert run(_call("{}"), VW_FAIL_MODE=mode)[0] == code


@pytest.mark.parametrize("status", [201, 202, 203, 206, 300, 301, 302, 303, 307, 308, 402, 404, 405, 409, 410, 418, 429, 451])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_only_a_200_can_allow_a_call(gateway, run, status, mode):
    gateway.status, gateway.answer = status, {**ALLOWS, "reason": MARK}
    gateway.poll = (200, ALLOWS)  # where a redirect would lead
    code, output = run(_call("{}"), VW_FAIL_MODE=mode)
    assert code == DENY and output == f"Blocked by VerifyWise: the gateway answered HTTP {status}, which is no decision\n"
    assert len(gateway.asked) == 1


def test_a_redirect_is_not_followed_whatever_curl_is_set_to(gateway, run, tmp_path):
    (tmp_path / ".curlrc").write_text("location\n")
    gateway.status, gateway.poll = 303, (200, ALLOWS)
    assert run(_call("{}"))[0] == DENY


UNCLEAR = {
    "empty": b"", "blank": b" \n", "HTML": f"<html>{MARK}</html>".encode(), "cut off": b'{"decision": "allow"',
    "list": [ALLOWS], "text": b'"allow"', "null": b"null", "two answers": b'{"decision": "allow"} {"decision": "allow"}',
    "no decision": {}, "unknown": {"decision": MARK}, "other case": {"decision": "Allow"},
    "line break": {"decision": "allow\n"}, "two lines": {"decision": "allow\nallow"}, "list of one": {"decision": ["allow"]},
    "true": {"decision": True}, "no approval id": {"decision": "approval_required", "poll_endpoint": "/v1/mcp/approvals/7/status"},
    "no endpoint": {"decision": "approval_required", "approval_id": 7},
    "another endpoint": {"decision": "approval_required", "approval_id": 7, "poll_endpoint": "/v1/mcp/approvals/8/status"},
    "another host": {"decision": "approval_required", "approval_id": 7, "poll_endpoint": "@127.0.0.1:1/v1/mcp/approvals/7/status"},
}
UNREADABLE = "Blocked by VerifyWise: unreadable answer from the gateway\n"


@pytest.mark.parametrize("answer", UNCLEAR.values(), ids=UNCLEAR)
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_an_unclear_answer_is_a_deny(gateway, run, answer, mode):
    gateway.answer = answer
    assert run(_call("{}"), VW_FAIL_MODE=mode, VW_APPROVAL_FAIL_MODE=mode) == (DENY, UNREADABLE)


@pytest.mark.parametrize("missing", ["VW_GATEWAY_URL", "VW_AGENT_KEY", "jq", "curl"])
@pytest.mark.parametrize("value", ["", " \t\n"], ids=["empty", "blank"])
@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_missing_setup_follows_the_fail_mode(gateway, run, tmp_path, missing, value, mode, code):
    env = {missing: value}
    if missing in ("jq", "curl"):
        tools = tmp_path / "few"
        tools.mkdir()
        for name in {"jq", "curl", "cat", "date"} - {missing}:
            (tools / name).symlink_to(shutil.which(name))
        env = {"PATH": str(tools)}
    assert run(_call("{}"), VW_FAIL_MODE=mode, **env)[0] == code
    assert gateway.asked == []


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


@pytest.mark.parametrize("says, code", [("", 137), ("\\n000 0.000000", 137), ("", 0), ("\\n200 0.1", 0), ("", 2), ("", 7), ("", 28),
                                        ("", 127)])
def test_a_curl_that_does_not_say_what_happened_is_no_outage(gateway, run, tmp_path, says, code):
    curl = tmp_path / "bin" / "curl"  # 137: stopped by the system, for example for its memory
    curl.write_text(f"#!/bin/sh\nprintf '{says}'\nexit {code}\n")
    curl.chmod(0o755)
    assert run(_call("{}"), VW_FAIL_MODE="open")[0] == DENY


@pytest.mark.parametrize("mode, code", [("open", ALLOW), ("closed", DENY)])
def test_no_connection_in_time_follows_the_fail_mode(run, mode, code):
    nobody = "http://192.0.2.1"  # an address for documentation, nobody has it
    assert run(_call("{}"), nobody, VW_FAIL_MODE=mode, VW_TIMEOUT="0.5")[0] == code


@contextmanager
def _peer(says=b"", closes=False):
    """Accepts, says something and then hangs or closes. Never a whole answer."""
    with socket.create_server(("127.0.0.1", 0)) as server:
        kept = []

        def serve():
            while True:
                try:
                    connection, _ = server.accept()
                except OSError:
                    return
                kept.append(connection)
                connection.recv(100)
                connection.sendall(says)
                if closes:
                    connection.close()

        threading.Thread(target=serve, daemon=True).start()
        yield f"http://127.0.0.1:{server.getsockname()[1]}"
        for connection in kept:
            connection.close()


CUT_OFF = b'HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\n{"decision": "allow"}'


@pytest.mark.parametrize("size, peer", [
    (1, {}), (1, {"closes": True}), (1, {"says": CUT_OFF}), (1, {"says": CUT_OFF, "closes": True}),
    (1, {"says": b"HTTP/1.1 200 OK\r\n"}), (1_100_000, {}), (1_100_000, {"closes": True}),
    (1_100_000, {"says": b"HTTP/1.1 100 Continue\r\n\r\n"}),
], ids=["never answers", "closes", "stops", "closes midway", "half a header", "large", "large closes", "only 100"])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_check_that_does_not_finish_is_a_deny(run, peer, mode, size):
    # Large bodies get more time, so those run into the upper bound here.
    with _peer(**peer) as url:
        call = _call(json.dumps({"content": "a" * size}))
        assert run(call, url, VW_FAIL_MODE=mode, VW_TIMEOUT="0.5", _most="1") == (DENY, UNFINISHED)


@pytest.mark.parametrize("size, seconds", [(10, 3), (200_000, 23), (11_000_000, 60)])
def test_a_large_call_gets_more_time(gateway, run, tmp_path, size, seconds):
    real = shutil.which("curl")
    curl = tmp_path / "bin" / "curl"
    curl.write_text(f'#!/bin/sh\necho "$*" > {tmp_path}/args\nexec {real} "$@"\n')
    curl.chmod(0o755)
    assert run(_call(json.dumps({"content": "a" * size})), VW_TIMEOUT="3")[0] == ALLOW
    args = (tmp_path / "args").read_text()
    assert int(float(args.split("--max-time ")[1].split()[0])) == seconds
    assert float(args.split("--connect-timeout ")[1].split()[0]) == 3


@pytest.mark.parametrize("value, seconds", [("0.5", 0.5), ("500", 60), ("0", 3), ("-1", 3), ("soon", 3),
                                            ("0.0001", 3), ("0008.5", 8.5), ("5.", 5), (".5", 0.5), (".", 3)])
def test_the_time_limit_is_a_number_within_bounds(gateway, run, tmp_path, value, seconds):
    curl = tmp_path / "bin" / "curl"
    curl.write_text(f'#!/bin/sh\necho "$*" > {tmp_path}/args\nexit 7\n')
    curl.chmod(0o755)
    run(_call("{}"), VW_TIMEOUT=value)
    sent = (tmp_path / "args").read_text().split("--max-time ")[1].split()[0]
    assert float(sent) == seconds and not sent.endswith(".")


APPROVAL = {"decision": "approval_required", "approval_id": 7, "poll_endpoint": "/v1/mcp/approvals/7/status"}


@pytest.mark.parametrize("status", [401, 403])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_key_rejected_while_waiting_for_approval_is_denied(gateway, run, status, mode):
    gateway.answer, gateway.poll = APPROVAL, (status, {"detail": MARK})
    code, output = run(_call("{}"), VW_FAIL_MODE=mode, VW_APPROVAL_FAIL_MODE=mode)
    assert code == DENY and output.endswith(REJECTED.format(status))


@pytest.fixture
def waits(gateway, run, tmp_path):
    """Runs a call that needs an approval. The script counts whole seconds: 2 are at least 1."""
    sleep = tmp_path / "bin" / "sleep"  # between two polls
    sleep.write_text("#!/bin/sh\nexec /bin/sleep 0.1\n")
    sleep.chmod(0o755)
    gateway.answer = APPROVAL
    return lambda mode, wait=2, url=None: run(
        _call("{}"), url, VW_FAIL_MODE="open", VW_APPROVAL_FAIL_MODE=mode, VW_APPROVAL_WAIT=str(wait), VW_TIMEOUT="0.5"
    )


@pytest.mark.parametrize("poll, mode, code", [
    ((200, {"status": "pending"}), "closed", DENY), ((200, {"status": "pending"}), "open", ALLOW),
    ((200, {"status": "expired"}), "closed", DENY), ((200, {"status": "expired"}), "open", ALLOW),
], ids=str)
def test_an_approval_without_a_decision_follows_the_approval_fail_mode(gateway, waits, poll, mode, code):
    gateway.poll = poll
    assert waits(mode)[0] == code


@pytest.mark.parametrize("poll, reason", [
    ((429, {}), "the gateway answered HTTP 429, which is no decision"), ((500, {}), "gateway returned HTTP 500"),
    ((503, {}), "gateway returned HTTP 503"), ((404, {}), "the gateway answered HTTP 404, which is no decision"),
    ((302, {}), "the gateway answered HTTP 302, which is no decision"),
    ((201, {"status": "approved"}), "the gateway answered HTTP 201, which is no decision"),
    ((200, b""), None), ((200, b"<html>"), None), ((200, ["approved"]), None), ((200, {}), None),
    ((200, {"status": MARK}), None), ((200, {"status": "approved\n"}), None),
    ((200, b'{"status": "pending"} {"status": "approved"}'), None),
], ids=str)
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_wait_that_ends_without_a_clear_answer_is_a_deny(gateway, waits, poll, reason, mode):
    # The first poll is a clear one: only the last counts.
    gateway.poll = [(200, {"status": "pending"})] + [poll] * 100
    code, output = waits(mode)
    assert code == DENY and output.endswith(f"Blocked by VerifyWise: {reason}\n" if reason else UNREADABLE)


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_wait_that_ends_without_a_connection_is_a_deny(gateway, waits, mode):
    gateway.poll = "stop"
    code, output = waits(mode, wait=3)
    assert code == DENY and output.endswith("Blocked by VerifyWise: gateway unreachable\n")


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_denied_approval_is_a_deny(gateway, waits, mode):
    gateway.poll = (200, {"status": "denied", "decision_reason": "not today"})
    code, output = waits(mode)
    assert code == DENY and output.endswith("\nDenied by VerifyWise: not today\n")


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_without_time_to_ask_there_is_no_approval(waits, mode):
    assert waits(mode, wait=0)[0] == DENY


@pytest.mark.parametrize("poll", ["hang", "close", (408, {}), (504, {})], ids=str)
def test_a_wait_that_ends_in_an_unfinished_poll_is_a_deny(gateway, waits, poll):
    gateway.poll = poll
    code, output = waits("open")
    assert code == DENY and output.endswith(UNFINISHED)


@pytest.mark.parametrize("poll", ["close", (504, {}), (503, {}), (404, {}), (200, b"<html>")], ids=str)
def test_one_unfinished_poll_does_not_end_the_wait(gateway, waits, poll):
    gateway.poll = [poll, (200, {"status": "approved"})]
    code, output = waits("closed", wait=30)
    assert code == ALLOW and "Approved" in output


@pytest.mark.parametrize("value, seconds, noted", [
    ("30", 30, False), ("0090", 90, False), ("08", 8, False), ("120", 120, False), ("", 120, False),
    ("121", 120, True), ("99999999999999999999", 120, True), ("5m", 120, True), ("1.5", 120, True), ("-1", 120, True),
    ("a[$(touch$IFS$HOME/ran)]", 120, True), ("RANDOM", 120, True), ("0x10", 120, True), ("9\n9", 120, True),
])
def test_the_wait_is_a_number_within_bounds(gateway, run, tmp_path, value, seconds, noted):
    gateway.answer = APPROVAL
    code, output = run(_call("{}"), VW_APPROVAL_WAIT=value)
    assert code == ALLOW and f"up to {seconds}s)" in output
    assert ("VW_APPROVAL_WAIT" in output) == noted
    assert not (tmp_path / "ran").exists()


@pytest.mark.parametrize("value", ["close", "CLOSED", "Open", "0", " open"])
def test_an_unknown_fail_mode_counts_as_closed(gateway, run, value):
    gateway.status = 503
    code, output = run(_call("{}"), VW_FAIL_MODE=value)
    assert code == DENY and "VW_FAIL_MODE" in output
    gateway.status, gateway.answer, gateway.poll = 200, APPROVAL, (200, {"status": "expired"})
    code, output = run(_call("{}"), VW_FAIL_MODE="open", VW_APPROVAL_FAIL_MODE=value)
    assert code == DENY and "VW_APPROVAL_FAIL_MODE" in output


# Signals that do not end a process, or cannot be caught.
OTHERS = {"SIGKILL", "SIGSTOP", "SIGTSTP", "SIGTTIN", "SIGTTOU", "SIGCONT", "SIGCHLD", "SIGURG", "SIGWINCH", "SIGINFO", "SIGIO"}
ENDING = [int(number) for number in signal.Signals if number.name not in OTHERS]
BEFORE_THE_CHECK = 'raw="$(send /v1/mcp/hook '


@pytest.mark.parametrize("fault", [
    "exit 0", "exit 1", "exit 7", ': "$NOT_SET"', "set -e; false", *(f"kill -{number} $$" for number in ENDING),
])
def test_an_end_the_script_did_not_choose_is_a_deny(gateway, run, fault):
    assert run(_call("{}"), _edit=(BEFORE_THE_CHECK, f"{fault}\n{BEFORE_THE_CHECK}"))[0] == DENY


@pytest.mark.parametrize("kill", [signal.SIGTERM, signal.SIGINT, signal.SIGHUP, signal.SIGUSR1, signal.SIGALRM,
                                  signal.SIGXCPU, signal.SIGSEGV])
def test_a_signal_during_a_check_is_a_deny(gateway, run, kill):
    """Sent to the script alone. The gateway allows the call after that."""
    gateway.delay = 1.2
    assert run(_call("{}"), _kill=kill, _kill_after=0.6)[0] == DENY
    assert len(gateway.asked) == 1


@pytest.mark.parametrize("status, answer, mode, code", [
    (200, {"decision": "deny"}, "open", DENY), (200, ALLOWS, "closed", ALLOW), (503, {}, "open", ALLOW), (503, {}, "closed", DENY),
], ids=["deny", "allow", "outage open", "outage closed"])
@pytest.mark.parametrize("wrap", [
    'ulimit -f 0; exec "$@" 2>>"$HOME/log"', 'exec "$@" >&-', 'exec "$@" 2>&-', 'exec "$@" >&- 2>&-', 'exec "$@" 3>&- 4>&-',
    'exec "$@" 2>/dev/full',
], ids=["file size limit", "no output", "no error output", "neither", "no others", "full disk"])
def test_a_message_that_cannot_be_written_changes_nothing(gateway, run, wrap, status, answer, mode, code):
    gateway.status, gateway.answer = status, answer
    if "/dev/full" in wrap and not os.path.exists("/dev/full"):
        pytest.skip("no /dev/full")
    assert run(_call("{}"), _wrap=wrap, VW_FAIL_MODE=mode)[0] == code


@pytest.mark.parametrize("wrap", ['exec "$@" <&-', 'exec "$@" <&- >&- 2>&-'], ids=["input", "all three"])
@pytest.mark.parametrize("mode", ["open", "closed"])
def test_a_closed_input_is_a_deny(gateway, run, wrap, mode):
    assert run("", _wrap=wrap, VW_FAIL_MODE=mode)[0] == DENY
    assert gateway.asked == []


@pytest.mark.parametrize("files", range(6, 13))
def test_too_few_files_are_no_missing_setup(gateway, run, files):
    gateway.answer = {"decision": "deny"}
    code, output = run(_call("{}"), _wrap=f'ulimit -n {files}; exec "$@"', VW_FAIL_MODE="open")
    assert "not found" not in output
    # With no file left for its socket curl says that there is no connection.
    assert code == DENY or "gateway unreachable" in output


def test_a_signal_during_a_wait_is_a_deny(gateway, run):
    gateway.answer, gateway.poll = APPROVAL, (200, {"status": "pending"})
    assert run(_call("{}"), VW_APPROVAL_FAIL_MODE="open", _kill=signal.SIGTERM, _kill_after=0.6)[0] == DENY


def test_a_signal_does_not_make_a_result_block(gateway, run):
    gateway.delay = 1.2
    call = _call("{}", hook_event_name="PostToolUse", tool_response={})
    assert run(call, _kill=signal.SIGTERM, _kill_after=0.6)[0] == ALLOW


@pytest.mark.parametrize("key", [
    f'{KEY}"\nurl = "http://127.0.0.1:1', f"{KEY}\nproxy = x", f"{KEY}\r", f'{KEY}"', f"{KEY}\\", f"{KEY} x", f"{KEY}\u00e9",
    f"{KEY}'",
], ids=ascii)
def test_a_key_with_other_characters_is_refused(gateway, run, key):
    code, output = run(_call("{}"), VW_AGENT_KEY=key, VW_FAIL_MODE="open")
    assert (code, gateway.asked) == (DENY, []) and "VW_AGENT_KEY" in output
    call = _call("{}", hook_event_name="PostToolUse", tool_response={})
    assert run(call, VW_AGENT_KEY=key)[0] == ALLOW and gateway.asked == []


@pytest.mark.parametrize("during", ["check", "poll", "result"])
def test_the_key_is_in_no_process_argument(gateway, run, during):
    seen = []

    def look():
        seen.append(subprocess.run(["ps", "-axww", "-o", "args="], capture_output=True, text=True).stdout)

    if during == "poll":
        gateway.answer, gateway.on_poll = APPROVAL, look
    else:
        gateway.on_post = look
    event = "PostToolUse" if during == "result" else "PreToolUse"
    assert run(_call(json.dumps(ORDINARY), hook_event_name=event))[0] == ALLOW
    [processes] = seen
    assert gateway.url in processes  # curl was there
    assert KEY not in processes and MARK not in processes


def test_a_kill_leaves_no_file(run, tmp_path):
    with _peer() as url:
        assert run(_call(json.dumps({"content": "a" * 200_000})), url, _kill_after=0.7)[0] == DENY
    assert list((tmp_path / "tmp").iterdir()) == []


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
