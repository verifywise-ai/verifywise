"""The connections to model endpoints that a user entered (deepeval_engine.outbound_client)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from deepeval_engine import outbound_client
from deepeval_engine.endpoint_client import checked_endpoint, ollama_client, openai_compatible_client
from deepeval_engine.safe_outbound_url import UnsafeOutboundUrlError

SETTING = "OUTBOUND_BLOCK_PRIVATE_NETWORKS"
METADATA = "169.254.169.254"
ANSWER = {
    "id": "1", "object": "chat.completion", "created": 1, "model": "m",
    "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "hello"}}],
}


@pytest.fixture(autouse=True)
def _environment(monkeypatch):
    for name in (SETTING, "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.lower(), raising=False)
    outbound_client._unresolved.clear()


@pytest.fixture
def server():
    """A model server on this machine. It records the requests it gets, and answers
    with a redirect when `redirect` is set."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("content-length", 0)))
            httpd.requests.append((self.path, self.headers.get("host")))
            body = b"" if httpd.redirect else json.dumps(ANSWER).encode()
            self.send_response(307 if httpd.redirect else 200)
            if httpd.redirect:
                self.send_header("Location", httpd.redirect)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    httpd.requests, httpd.redirect = [], None
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield httpd
    httpd.shutdown()
    httpd.server_close()


def _resolve_to(monkeypatch, *answers):
    """Names resolve to these lists of addresses, one per lookup; the last one stays."""
    answers = list(answers)
    monkeypatch.setattr(
        outbound_client, "_resolve", lambda host, port: answers.pop(0) if len(answers) > 1 else answers[0]
    )


def _ask(url):
    client = openai_compatible_client(url).with_options(max_retries=0)
    return client.chat.completions.create(model="m", messages=[{"role": "user", "content": "hi"}])


def _refusal(error):
    while error is not None and not isinstance(error, UnsafeOutboundUrlError):
        error = error.__cause__ or error.__context__
    return error


def test_a_name_is_reached_at_the_address_that_was_checked(monkeypatch, server):
    _resolve_to(monkeypatch, ["127.0.0.1"])
    port = server.server_port
    assert _ask(f"http://models.example:{port}/v1").choices[0].message.content == "hello"
    assert server.requests == [("/v1/chat/completions", f"models.example:{port}")]


def test_the_next_address_is_tried(monkeypatch, server):
    _resolve_to(monkeypatch, ["::1", "127.0.0.1"])
    assert _ask(f"http://models.example:{server.server_port}/v1").choices[0].message.content == "hello"


@pytest.mark.parametrize("addresses", [[METADATA], ["127.0.0.1", METADATA], ["::ffff:169.254.169.254"]])
def test_a_name_of_a_refused_address_is_refused_when_entered(monkeypatch, addresses):
    _resolve_to(monkeypatch, addresses)
    with pytest.raises(UnsafeOutboundUrlError) as refused:
        checked_endpoint("http://models.example/v1")
    assert METADATA not in str(refused.value)


def test_a_name_that_changes_its_answer_is_refused_at_the_connection(monkeypatch, server):
    _resolve_to(monkeypatch, ["127.0.0.1"], [METADATA])
    url = checked_endpoint(f"http://models.example:{server.server_port}/v1")
    with pytest.raises(Exception) as failed:
        _ask(url)
    assert _refusal(failed.value) is not None
    assert server.requests == []


def test_ollama_is_checked_at_the_connection(monkeypatch, server):
    _resolve_to(monkeypatch, ["127.0.0.1"], [METADATA])
    client = ollama_client(f"http://models.example:{server.server_port}")
    with pytest.raises(Exception) as failed:
        client.generate(model="m", prompt="hi")
    assert _refusal(failed.value) is not None
    assert server.requests == []


def test_a_redirect_is_not_followed(server):
    server.redirect = f"http://127.0.0.1:{server.server_port}/elsewhere"
    with pytest.raises(Exception):
        _ask(f"http://127.0.0.1:{server.server_port}/v1")
    assert [path for path, _ in server.requests] == ["/v1/chat/completions"]


def test_a_name_that_does_not_resolve_can_be_entered(monkeypatch):
    lookups = []

    def fail(host, port):
        lookups.append(host)
        raise OSError("unknown name")

    monkeypatch.setattr(outbound_client, "_resolve", fail)
    for _ in range(3):
        assert checked_endpoint("http://later.example/v1") == "http://later.example/v1"
    assert lookups == ["later.example"]
    # Looked up again once the time is over, and refused if it now has a refused address
    outbound_client._unresolved["later.example"] = 0
    _resolve_to(monkeypatch, [METADATA])
    with pytest.raises(UnsafeOutboundUrlError):
        checked_endpoint("http://later.example/v1")


def test_a_name_only_the_proxy_can_resolve_is_looked_up_once(monkeypatch, server):
    lookups = []

    def fail(host, port):
        lookups.append(host)
        raise OSError("unknown name")

    monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setattr(outbound_client, "_resolve", fail)
    for _ in range(2):
        assert _ask(checked_endpoint("http://models.example/v1")).choices[0].message.content == "hello"
    assert lookups == ["models.example"]


@pytest.mark.parametrize("url", ["http://10.0.0.5:8000", "http://localhost:11434", "http://[fd12::1]:8000"])
def test_private_addresses_follow_the_setting(monkeypatch, url):
    assert checked_endpoint(url) == url
    monkeypatch.setenv(SETTING, "true")
    with pytest.raises(UnsafeOutboundUrlError):
        checked_endpoint(url)


def test_a_name_of_a_private_address_follows_the_setting(monkeypatch):
    _resolve_to(monkeypatch, ["10.0.0.5"])
    assert checked_endpoint("http://models.example/v1")
    monkeypatch.setenv(SETTING, "true")
    with pytest.raises(UnsafeOutboundUrlError):
        checked_endpoint("http://models.example/v1")


def test_a_proxy_is_used_but_not_for_a_refused_name(monkeypatch, server):
    monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{server.server_port}")
    _resolve_to(monkeypatch, ["93.184.216.34"])
    assert _ask("http://models.example/v1").choices[0].message.content == "hello"
    assert server.requests[0][0] == "http://models.example/v1/chat/completions"
    _resolve_to(monkeypatch, [METADATA])
    with pytest.raises(Exception) as failed:
        _ask("http://models.example/v1")
    assert _refusal(failed.value) is not None
    assert len(server.requests) == 1


def test_a_proxy_is_not_used_with_the_setting_on(monkeypatch, server):
    monkeypatch.setenv("HTTP_PROXY", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setenv(SETTING, "true")
    _resolve_to(monkeypatch, ["10.0.0.5"])
    with pytest.raises(Exception) as failed:
        _ask("http://models.example/v1")
    assert _refusal(failed.value) is not None
    assert server.requests == []


def test_a_library_that_cannot_be_checked_is_not_used(monkeypatch):
    import httpx

    class Other:
        pass

    with pytest.raises(RuntimeError):
        outbound_client.checked_client_options(Other)
    monkeypatch.setattr(httpx, "HTTPTransport", Other)
    with pytest.raises(RuntimeError):
        ollama_client("http://127.0.0.1:11434")
