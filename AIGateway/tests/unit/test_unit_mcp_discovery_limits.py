"""What a server may send in one discovery, and what happens when it sends more.

The server is an httpx.MockTransport and the rows are in the FakeStore of
test_unit_mcp_tool_review_store.py; no network, database or waiting.
"""

import asyncio
import gzip
import json
import zlib
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest

import services.mcp_proxy_service as svc
import services.mcp_tool_check as check
import services.mcp_tool_definitions as rules
from test_unit_mcp_tool_check import run  # noqa: F401 (fixture)
from test_unit_mcp_tool_review_store import ADMIN, FETCHED, ORG, SERVER, _tool, store  # noqa: F401 (fixture)

pytestmark = pytest.mark.asyncio

TOO_LARGE = "The server's tool list is larger than 5 MB"
NO_LIST = "The server's reply has no tool list"
NONE_LISTED = "The server listed no tools; run Discover tools to confirm"


class Server:
    """An MCP server that answers tools/list with ``pages`` in turn."""

    def __init__(self, *pages, session="sess-1", on_delete=None):
        self.pages, self.session, self.on_delete = list(pages), session, on_delete
        self.seen, self.encodings = [], set()

    async def __call__(self, request):
        self.encodings.add(request.headers.get("accept-encoding"))
        if request.method == "DELETE":
            self.seen.append(("DELETE", request.headers.get("mcp-session-id")))
            if self.on_delete:
                raise self.on_delete
            return httpx.Response(405)
        body = json.loads(request.content)
        self.seen.append((body["method"], request.headers.get("mcp-session-id")))
        if body["method"] == "notifications/initialized":
            return httpx.Response(202)
        if body["method"] == "initialize":
            headers = {"mcp-session-id": self.session} if self.session else {}
            return httpx.Response(200, headers=headers, json={"jsonrpc": "2.0", "id": 1, "result": {}})
        page = self.pages[body["id"] - 2]
        if isinstance(page, httpx.Response):
            return page
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": page})


def _pages(*lists):
    """Results of tools/list, each naming the next one."""
    return [
        {"tools": tools, **({"nextCursor": str(i + 1)} if i + 1 < len(lists) else {})}
        for i, tools in enumerate(lists)
    ]


@pytest.fixture
def recorded(store, monkeypatch):  # noqa: F811
    """The errors stored as the server's health."""
    errors = []

    async def record(org_id, server_id, error):
        errors.append(error)

    monkeypatch.setattr(svc.mcp_servers_crud, "record_discovery_result", record)
    monkeypatch.setattr(check, "announce", AsyncMock(return_value=False))
    return errors


async def _discover(*pages, actor=ADMIN, server=None):
    server = server or Server(*pages)
    out = await svc.run_discovery(
        ORG, {"id": SERVER, "name": "Docs", **FETCHED}, 10,
        transport=httpx.MockTransport(server), actor_user_id=actor,
    )
    await asyncio.gather(*svc._closing_sessions)
    return out


async def _assert_refused(store, recorded, error, *pages, actor=ADMIN):  # noqa: F811
    """With an approved tool in place: a failed discovery that changes nothing."""
    assert (await _discover({"tools": [_tool()]}))["status"] == "success"
    store.logs.clear()
    recorded.clear()
    commits, checked, tools = store.commits, store.checked, {k: dict(v) for k, v in store.tools.items()}

    out = await _discover(*pages, actor=actor)
    assert out == {"status": "failed", "tools_discovered": 0, "changes": None, "review": None, "error": error}
    assert recorded == [error]
    assert store.tools == tools and store.tool()["is_active"]
    assert (store.commits, store.checked, store.logs) == (commits, checked, [])


class TestLimits:
    async def test_values(self):
        assert rules.MAX_TOOL_LIST_BYTES == 5 * 1024 * 1024
        assert rules.MAX_TOOLS_PER_SERVER == 1000
        assert rules.MAX_DEFINITION_BYTES == 256 * 1024
        assert rules.MAX_TOOL_NAME_LENGTH == 255

    async def test_reply_size_counts_every_page(self, store, recorded):  # noqa: F811
        padding = "x" * (rules.MAX_TOOL_LIST_BYTES // 2)
        page = [_tool("a", _meta=padding)]
        assert (await _discover(*_pages(page, [])))["status"] == "success"
        store.tools.clear()
        store.server["baseline_at"] = None
        await _assert_refused(store, recorded, TOO_LARGE, *_pages(page, page))

    async def test_a_large_reply_is_not_read_to_its_end(self, store, recorded):  # noqa: F811
        sent = 0

        async def endless():
            nonlocal sent
            while True:
                sent += 1
                yield b" " * 1024 * 1024

        await _assert_refused(store, recorded, TOO_LARGE, httpx.Response(200, content=endless()))
        assert sent == 6

    async def test_an_endless_handshake_is_not_read_either(self, store, recorded):  # noqa: F811
        async def endless():
            while True:
                yield b" " * 1024 * 1024

        async def handler(_request):
            return httpx.Response(200, content=endless())

        out = await _discover(server=handler)
        assert out["error"] == "The server's reply was not a valid MCP response"
        assert store.tools == {}

    async def test_an_event_stream_has_the_same_limit(self, store, recorded):  # noqa: F811
        def stream(body):
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body)

        async def endless():
            while True:
                yield b": keep-alive" + b" " * 1024 * 1024 + b"\n\n"

        await _assert_refused(store, recorded, TOO_LARGE, stream(endless()))
        reply = b"event: message\ndata: " + _reply(_tool()) + b"\n\n"
        assert (await _discover(stream(reply)))["tools_discovered"] == 1

    async def test_number_of_tools(self, store, recorded):  # noqa: F811
        tools = [{"name": f"t{i}"} for i in range(rules.MAX_TOOLS_PER_SERVER)]
        assert (await _discover(*_pages(tools[:600], tools[600:])))["tools_discovered"] == 1000
        store.tools.clear()
        store.server["baseline_at"] = None
        await _assert_refused(
            store, recorded, "The server lists more than 1000 tools", *_pages(tools[:600], tools[600:] + [{"name": "x"}])
        )

    async def test_size_of_a_definition(self, store, recorded):  # noqa: F811
        def sized(name, size):
            empty = len(rules.canonical_bytes(rules.canonical_definition({"name": name, "description": ""})))
            return {"name": name, "description": "x" * (size - empty)}

        assert (await _discover({"tools": [sized("a", rules.MAX_DEFINITION_BYTES)]}))["status"] == "success"
        store.tools.clear()
        store.server["baseline_at"] = None
        await _assert_refused(
            store, recorded, "The definition of tool a is larger than 256 KB",
            {"tools": [_tool("ok"), sized("a", rules.MAX_DEFINITION_BYTES + 1)]},
        )

    async def test_the_named_tool_is_cut_and_storable(self, store, recorded):  # noqa: F811
        name = "\x00" + "n" * 254
        await _assert_refused(
            store, recorded, f"The definition of tool \ufffd{'n' * 199} is larger than 256 KB",
            {"tools": [{"name": name, "description": "x" * rules.MAX_DEFINITION_BYTES}]},
        )

    async def test_length_of_a_name(self, store, recorded):  # noqa: F811
        assert (await _discover({"tools": [_tool("ü" * 255)]}))["status"] == "success"
        store.tools.clear()
        store.server["baseline_at"] = None
        await _assert_refused(
            store, recorded, "The server lists a tool whose name is longer than 255 characters",
            {"tools": [_tool("n" * 256)]},
        )

    @pytest.mark.parametrize("entry", [{}, {"name": ""}, {"name": None}, {"name": 5}, "search", None])
    async def test_a_tool_without_a_name(self, store, recorded, entry):  # noqa: F811
        await _assert_refused(
            store, recorded, "The server lists a tool without a name", {"tools": [_tool(), entry]}
        )


def _reply(*tools):
    return json.dumps({"jsonrpc": "2.0", "id": 2, "result": {"tools": list(tools)}}).encode()


def _raw_deflate(data):
    packer = zlib.compressobj(wbits=-zlib.MAX_WBITS)
    return packer.compress(data) + packer.flush()


def _packed(encoding, data, status=200):
    return httpx.Response(status, headers={"content-encoding": encoding}, stream=httpx.ByteStream(data))


class TestCompression:
    async def test_the_server_is_asked_not_to_compress(self, store, recorded):  # noqa: F811
        server = Server({"tools": [_tool()]})
        await _discover(server=server)
        assert server.encodings == {"identity"}

    @pytest.mark.parametrize("encoding, pack", [
        ("gzip", gzip.compress), ("X-GZIP", gzip.compress), ("identity, gzip", gzip.compress),
        ("deflate", zlib.compress), ("deflate", _raw_deflate),
    ])
    async def test_a_small_compressed_reply_is_read(self, store, recorded, encoding, pack):  # noqa: F811
        assert (await _discover(_packed(encoding, pack(_reply(_tool())))))["tools_discovered"] == 1

    @pytest.mark.parametrize("encoding, pack", [
        ("gzip", gzip.compress), ("deflate", zlib.compress), ("deflate", _raw_deflate),
    ])
    async def test_unpacking_stops_at_the_limit(self, store, recorded, monkeypatch, encoding, pack):  # noqa: F811
        bomb = pack(b" " * 50 * 1024 * 1024)
        assert len(bomb) < 64 * 1024  # arrives as one chunk
        unpacked = []
        real = zlib.decompressobj

        class Recorded:
            def __init__(self, *args):
                self.inner = real(*args)

            def decompress(self, data, max_length):
                out = self.inner.decompress(data, max_length)
                unpacked.append(len(out))
                return out

        monkeypatch.setattr(svc, "zlib", SimpleNamespace(
            decompressobj=Recorded, error=zlib.error, MAX_WBITS=zlib.MAX_WBITS
        ))
        await _assert_refused(store, recorded, TOO_LARGE, _packed(encoding, bomb))
        assert unpacked == [rules.MAX_TOOL_LIST_BYTES + 1]

    async def test_the_received_bytes_are_limited_too(self, store, recorded):  # noqa: F811
        """After the end of the packed data nothing more is unpacked."""
        class Endless(httpx.AsyncByteStream):
            sent = 0

            async def __aiter__(self):
                yield gzip.compress(_reply(_tool()))
                while True:
                    self.sent += 1
                    yield b"x" * 1024 * 1024

        stream = Endless()
        reply = httpx.Response(200, headers={"content-encoding": "gzip"}, stream=stream)
        await _assert_refused(store, recorded, TOO_LARGE, reply)
        assert stream.sent == 5

    @pytest.mark.parametrize("encoding", ["br", "zstd", "gzip, gzip"])
    async def test_another_compression_fails(self, store, recorded, encoding):  # noqa: F811
        await _assert_refused(
            store, recorded, "The server's reply uses a compression the gateway does not accept",
            _packed(encoding, b"packed"),
        )

    async def test_an_http_error_is_reported_whatever_its_compression(self, store, recorded):  # noqa: F811
        await _assert_refused(
            store, recorded, "The server rejected the credentials (HTTP 401)", _packed("br", b"packed", 401)
        )

    async def test_data_that_does_not_unpack_fails(self, store, recorded):  # noqa: F811
        await _assert_refused(
            store, recorded, "The server's reply was not a valid MCP response", _packed("gzip", b"plain")
        )


class TestToolList:
    @pytest.mark.parametrize("actor", [None, ADMIN])
    @pytest.mark.parametrize("result", [None, [], "x", {}, {"tools": None}, {"tools": {}}, {"tools": "x"}])
    async def test_a_reply_without_a_list_fails(self, store, recorded, result, actor):  # noqa: F811
        await _assert_refused(store, recorded, NO_LIST, result, actor=actor)

    async def test_a_later_page_without_a_list_fails(self, store, recorded):  # noqa: F811
        await _assert_refused(store, recorded, NO_LIST, {"tools": [_tool()], "nextCursor": "1"}, {})

    async def test_an_empty_list_fails_the_regular_check(self, store, recorded):  # noqa: F811
        await _assert_refused(store, recorded, NONE_LISTED, {"tools": []}, actor=None)

    async def test_an_empty_list_is_accepted_from_an_admin(self, store, recorded):  # noqa: F811
        await _discover({"tools": [_tool()]})
        out = await _discover({"tools": []})
        assert out["status"] == "success" and out["changes"]["removed"] == 1
        assert store.tool()["is_active"] is False

        # With no tool in use the regular check has nothing to protect.
        assert (await _discover({"tools": []}, actor=None))["status"] == "success"


class TestSession:
    async def test_the_session_is_closed(self, store, recorded):  # noqa: F811
        server = Server({"tools": [_tool()]})
        assert (await _discover(server=server))["status"] == "success"
        assert server.seen[-1] == ("DELETE", "sess-1")

    async def test_also_after_a_failure(self, store, recorded):  # noqa: F811
        server = Server({})
        assert (await _discover(server=server))["error"] == NO_LIST
        assert server.seen[-1] == ("DELETE", "sess-1")

    @pytest.mark.parametrize("error", [httpx.ConnectError("gone"), RuntimeError("boom")])
    async def test_a_failing_close_changes_nothing(self, store, recorded, error):  # noqa: F811
        out = await _discover(server=Server({"tools": [_tool()]}, on_delete=error))
        assert out["status"] == "success" and recorded == [None]

    async def test_a_server_without_sessions_gets_no_delete(self, store, recorded):  # noqa: F811
        server = Server({"tools": [_tool()]}, session=None)
        await _discover(server=server)
        assert [method for method, _ in server.seen] == ["initialize", "notifications/initialized", "tools/list"]


class TestStoreTimeout:
    @pytest.fixture
    def stuck(self, monkeypatch):
        """Saving the tools of server 1 never ends."""
        state = SimpleNamespace(cancelled=[], recorded=[])

        async def save(org_id, server_id, tools, *, actor_user_id, fetched_for):
            if server_id == 1:
                try:
                    await asyncio.Event().wait()
                except asyncio.CancelledError:
                    state.cancelled.append(server_id)
                    raise
            return [], {}, {"to_announce": []}

        async def record(org_id, server_id, error):
            state.recorded.append((server_id, error))

        monkeypatch.setattr(svc, "fetch_server_tools", AsyncMock(return_value=[]))
        monkeypatch.setattr(svc, "store_discovered_tools", save)
        monkeypatch.setattr(svc.mcp_servers_crud, "record_discovery_result", record)
        return state

    async def test_the_run_goes_on_and_releases_the_lock(self, run, stuck, monkeypatch):  # noqa: F811
        assert svc.CHECK_STORE_SECONDS == 30
        monkeypatch.setattr(svc, "CHECK_STORE_SECONDS", 0)
        monkeypatch.setattr(check, "CHECK_CONCURRENCY", 1)
        # The fixture replaces the discovery; here the real one runs.
        monkeypatch.setattr(check, "run_discovery", svc.run_discovery)
        run.add(1)
        run.add(2)
        summary = await check.run_tool_check()
        assert (summary["checked"], summary["failed"], summary["remaining"]) == (1, 1, 0)
        assert stuck.cancelled == [1]
        assert stuck.recorded == [(1, "Could not save the discovered tools"), (2, None)]
        assert run.connection.unlocked()

    async def test_recording_the_failure_is_limited_too(self, stuck, monkeypatch):
        """It writes the server row, which is what the store may have waited for."""
        async def never(*_args):
            await asyncio.Event().wait()

        monkeypatch.setattr(svc, "CHECK_STORE_SECONDS", 0)
        monkeypatch.setattr(svc, "CHECK_RECORD_SECONDS", 0)
        monkeypatch.setattr(svc.mcp_servers_crud, "record_discovery_result", never)
        out = await svc.run_discovery(ORG, {"id": 1, **FETCHED}, 10)
        assert out["status"] == "failed"

    async def test_a_discovery_an_admin_started_has_no_store_limit(self, stuck, monkeypatch):
        monkeypatch.setattr(svc, "CHECK_STORE_SECONDS", 0)
        discovery = asyncio.create_task(
            svc.run_discovery(ORG, {"id": 1, **FETCHED}, 10, actor_user_id=ADMIN)
        )
        for _ in range(20):
            await asyncio.sleep(0)
        assert not discovery.done()
        discovery.cancel()
        with pytest.raises(asyncio.CancelledError):
            await discovery
