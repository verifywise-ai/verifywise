"""The regular check of MCP tool definitions and the notice about changes.

No database, network or clock: the statements run against fakes here, and against
a real PostgreSQL in tests/test_mcp_tool_review_db.py.
"""

import asyncio
import inspect
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

import crud.mcp_tool_definitions as defs
import routers.mcp_servers as servers_router
import routers.mcp_tool_check as check_router
import services.mcp_proxy_service as proxy
import services.mcp_tool_check as check
import utils.notifications as notifications
from utils.agent_run_id import approval_tool_name
from test_unit_mcp_tool_review_store import ADMIN, FETCHED, ORG, SERVER, FakeStore, _tool

pytestmark = pytest.mark.asyncio

OK = {"status": "success", "notice_sent": False}


# ---------------------------------------------------------------------------
# The run
# ---------------------------------------------------------------------------


class FakeConnection:
    """The connection that holds the lock."""

    def __init__(self, locked=True, unlock_error=None):
        self.locked, self.unlock_error = locked, unlock_error
        self.statements, self.commits, self.invalidated, self.closed = [], 0, False, False

    async def execute(self, statement, params=None):
        sql = str(statement)
        self.statements.append((sql, params))
        if "pg_advisory_unlock" in sql and self.unlock_error:
            raise self.unlock_error
        return SimpleNamespace(scalar=lambda: self.locked)

    async def commit(self):
        self.commits += 1

    async def invalidate(self):
        self.invalidated = True

    def unlocked(self):
        return any("pg_advisory_unlock" in sql for sql, _ in self.statements)


class Run:
    """Servers of several organizations and what the check did with them."""

    def __init__(self):
        self.candidates = []
        self.connection = FakeConnection()
        self.now = 0.0
        self.attempts, self.discovered = [], []
        self.gone = set()
        self.discover = AsyncMock(return_value=OK)

    def add(self, server_id, org_id=ORG, url="https://a.test/mcp"):
        self.candidates.append({"organization_id": org_id, "id": server_id, "url": url})


@pytest.fixture
def run(monkeypatch):
    state = Run()

    @asynccontextmanager
    async def connect():
        yield state.connection
        state.connection.closed = True

    async def start_tool_check(db, org_id, server_id):
        state.attempts.append((org_id, server_id))
        if server_id in state.gone:
            return None
        return {"id": server_id, "name": f"s{server_id}", **FETCHED}

    async def run_discovery(org_id, server, budget_seconds, *, actor_user_id):
        assert actor_user_id is None and budget_seconds == check.CHECK_SERVER_SECONDS
        assert not state.connection.unlocked()  # held for the whole run
        state.discovered.append((org_id, server["id"]))
        return await state.discover(org_id, server)

    async def list_candidates():
        return list(state.candidates)

    db = MagicMock(commit=AsyncMock())

    @asynccontextmanager
    async def get_db():
        yield db

    assert list(inspect.signature(start_tool_check).parameters) == list(
        inspect.signature(defs.start_tool_check).parameters
    )
    monkeypatch.setattr(check, "engine", SimpleNamespace(connect=connect))
    monkeypatch.setattr(check, "get_db", get_db)
    monkeypatch.setattr(check, "_list_candidates", list_candidates)
    monkeypatch.setattr(defs, "start_tool_check", start_tool_check)
    monkeypatch.setattr(check, "run_discovery", run_discovery)
    monkeypatch.setattr(check, "time", SimpleNamespace(monotonic=lambda: state.now))
    return state


def _summary(**over):
    return {"status": "ok", "checked": 0, "failed": 0, "skipped_example": 0, "remaining": 0, "notices": 0, **over}


class TestRun:
    async def test_checks_servers_of_every_organization_in_the_listed_order(self, run):
        run.add(3, org_id=2)
        run.add(1, org_id=1)
        run.add(2, org_id=2)
        assert await check.run_tool_check() == _summary(checked=3)
        assert run.attempts == run.discovered == [(2, 3), (1, 1), (2, 2)]

    async def test_nothing_to_check(self, run):
        assert await check.run_tool_check() == _summary()

    async def test_a_run_that_finds_the_lock_taken_ends_at_once(self, run):
        run.add(1)
        run.connection.locked = False
        assert await check.run_tool_check() == _summary(status="busy")
        assert run.attempts == run.discovered == []
        assert not run.connection.unlocked()  # the lock belongs to the other run

    async def test_the_lock_is_released_on_its_connection(self, run):
        run.add(1)
        await check.run_tool_check()
        (locked, key), (unlocked, same_key) = run.connection.statements
        assert "pg_try_advisory_lock" in locked and "pg_advisory_unlock" in unlocked
        assert key == same_key == {"key": check.TOOL_CHECK_LOCK_KEY}
        # Committed after taking it, so the connection does not sit in a transaction.
        assert run.connection.commits >= 1 and run.connection.closed

    async def test_a_cancelled_unlock_closes_the_connection(self, run):
        run.connection.unlock_error = asyncio.CancelledError()
        with pytest.raises(asyncio.CancelledError):
            await check.run_tool_check()
        assert run.connection.invalidated

    @pytest.mark.parametrize("error", [asyncio.CancelledError, RuntimeError])
    async def test_a_connection_that_may_have_the_lock_is_thrown_away(self, run, error):
        """The lock can be taken although the reply never arrived."""
        run.connection.execute = AsyncMock(side_effect=error())
        with pytest.raises(error):
            await check.run_tool_check()
        assert run.connection.invalidated and run.connection.execute.await_count == 1

    async def test_a_cancelled_commit_after_taking_the_lock_releases_it(self, run):
        run.connection.commit = AsyncMock(side_effect=[asyncio.CancelledError(), None])
        with pytest.raises(asyncio.CancelledError):
            await check.run_tool_check()
        assert run.connection.unlocked()

    async def test_the_lock_is_released_when_the_run_breaks(self, run, monkeypatch):
        monkeypatch.setattr(check, "_list_candidates", AsyncMock(side_effect=RuntimeError("db down")))
        with pytest.raises(RuntimeError):
            await check.run_tool_check()
        assert run.connection.unlocked()

    async def test_a_connection_that_could_not_unlock_is_thrown_away(self, run):
        run.add(1)
        run.connection.unlock_error = RuntimeError("connection lost")
        assert await check.run_tool_check() == _summary(checked=1)
        assert run.connection.invalidated

    async def test_example_hosts_are_skipped(self, run):
        run.add(1, url="https://mcp.example.com/mcp")
        run.add(2)
        run.add(3, url="https://tools.invalid")
        assert await check.run_tool_check() == _summary(checked=1, skipped_example=2)
        assert run.attempts == run.discovered == [(ORG, 2)]

    async def test_a_server_that_stopped_being_eligible_is_not_fetched(self, run):
        run.add(1)
        run.add(2)
        run.gone.add(1)
        assert await check.run_tool_check() == _summary(checked=1)
        assert run.discovered == [(ORG, 2)]

    async def test_no_server_starts_after_the_time_is_up(self, run):
        for server_id in range(1, 15):
            run.add(server_id)

        async def slow(org_id, server):
            await asyncio.sleep(0)
            run.now += check.CHECK_RUN_SECONDS / 8
            return OK

        run.discover = slow
        out = await check.run_tool_check()
        # The 8th to finish reaches the limit; the four others were running then.
        assert out == _summary(checked=12, remaining=2)
        assert run.discovered == [(ORG, i) for i in range(1, 13)]

    async def test_at_most_five_at_a_time(self, run):
        running, most = 0, 0

        async def discover(org_id, server):
            nonlocal running, most
            running += 1
            most = max(most, running)
            for _ in range(3):
                await asyncio.sleep(0)
            running -= 1
            return OK

        run.discover = discover
        for server_id in range(1, 21):
            run.add(server_id)
        assert await check.run_tool_check() == _summary(checked=20)
        assert most == check.CHECK_CONCURRENCY == 5

    async def test_one_failing_server_does_not_stop_the_others(self, run):
        async def discover(org_id, server):
            if server["id"] == 1:
                raise RuntimeError("boom")
            return {"status": "failed", "error": "down"} if server["id"] == 2 else {**OK, "notice_sent": True}

        run.discover = discover
        for server_id in range(1, 9):
            run.add(server_id)
        assert await check.run_tool_check() == _summary(checked=6, failed=2, notices=6)

    async def test_a_server_row_that_stays_locked_does_not_hold_up_the_run(self, run, monkeypatch):
        record = defs.start_tool_check

        async def locked(db, org_id, server_id):
            if server_id == 1:
                await asyncio.Event().wait()
            return await record(db, org_id, server_id)

        monkeypatch.setattr(defs, "start_tool_check", locked)
        monkeypatch.setattr(check, "CHECK_START_SECONDS", 0.01)
        run.add(1)
        run.add(2)
        assert await check.run_tool_check() == _summary(checked=1, failed=1)
        assert run.discovered == [(ORG, 2)]

    async def test_limits(self):
        assert (check.CHECK_SERVER_SECONDS, check.CHECK_RUN_SECONDS, check.NOTICE_QUIET_SECONDS) == (25, 220, 86_400)


async def test_candidates_are_eligible_servers_the_longest_untried_first(monkeypatch):
    db = MagicMock(execute=AsyncMock())
    db.execute.return_value.mappings = lambda: SimpleNamespace(all=lambda: [{"id": 1}])

    @asynccontextmanager
    async def get_db():
        yield db

    monkeypatch.setattr(check, "get_db", get_db)
    assert await check._list_candidates() == [{"id": 1}]
    sql = " ".join(str(db.execute.await_args.args[0]).split())
    for condition in ("s.is_active", "s.approval_status = 'active'", "s.baseline_at IS NOT NULL"):
        assert condition in sql
    assert sql.endswith("ORDER BY s.last_tool_check_attempt_at NULLS FIRST, s.id")


async def test_the_attempt_is_recorded_only_for_an_eligible_server():
    db = MagicMock(execute=AsyncMock())
    db.execute.return_value.mappings = lambda: SimpleNamespace(first=lambda: None)
    assert await defs.start_tool_check(db, ORG, SERVER) is None
    sql = " ".join(str(db.execute.await_args.args[0]).split())
    assert "SET last_tool_check_attempt_at = NOW()" in sql
    for condition in ("is_active", "approval_status = 'active'", "baseline_at IS NOT NULL"):
        assert condition in sql


class TestRoute:
    async def test_runs_the_check(self, monkeypatch):
        monkeypatch.setattr(check_router, "run_tool_check", AsyncMock(return_value=_summary()))
        assert await check_router.check_tool_definitions(SimpleNamespace(headers={})) == _summary()
        assert [(r.path, r.methods) for r in check_router.router.routes] == [("/mcp/tool-check", {"POST"})]

    async def test_refuses_what_came_through_the_backend_proxy(self, monkeypatch):
        ran = AsyncMock()
        monkeypatch.setattr(check_router, "run_tool_check", ran)
        with pytest.raises(HTTPException) as error:
            await check_router.check_tool_definitions(SimpleNamespace(headers={"x-verifywise-proxy": "1"}))
        assert error.value.status_code == 403
        ran.assert_not_awaited()


# ---------------------------------------------------------------------------
# The notice
# ---------------------------------------------------------------------------


class NoticeStore(FakeStore):
    """FakeStore plus the statements announce runs."""

    def __init__(self):
        super().__init__()
        self.now = 0

    def _waiting(self):
        for tool in self.tools.values():
            definition = self.definitions.get(tool["offered_definition_id"])
            if tool["is_active"] and tool["review_state"] in ("new", "changed") and definition["decision"] is None:
                yield tool, definition

    async def notice_is_recent(self, db, org_id, server_id, quiet_seconds):
        return self.last_notice is not None and self.now - self.last_notice < quiet_seconds

    async def mark_announced(self, db, org_id, server_id, tool_names, start_quiet_period):
        marked = []
        for tool, definition in self._waiting():
            if tool["tool_name"] in tool_names and definition["announced_at"] is None:
                definition["announced_at"] = "now"
                marked.append({k: tool[k] for k in ("tool_name", "review_state", "hold_on_change")})
        if marked and start_quiet_period:
            self.last_notice = self.now
        return marked


@pytest.fixture
def store(monkeypatch):
    fake = NoticeStore()
    for name, replacement in inspect.getmembers(fake, inspect.iscoroutinefunction):
        function = getattr(defs, name)
        assert list(inspect.signature(replacement).parameters) == list(inspect.signature(function).parameters)
        monkeypatch.setattr(defs, name, replacement)

    db = MagicMock()

    async def commit():
        fake.commits += 1

    db.commit = commit

    @asynccontextmanager
    async def get_db():
        yield db

    async def notify(organization_id, exclude_user_id, payload):
        fake.commits_at_notice = fake.commits
        fake.notices.append((organization_id, exclude_user_id, payload))

    fake.notices = []
    fake.offer = []
    monkeypatch.setattr(proxy, "get_db", get_db)
    monkeypatch.setattr(check, "get_db", get_db)
    monkeypatch.setattr(check, "notify_tool_definitions", notify)
    monkeypatch.setattr(proxy, "fetch_server_tools", AsyncMock(side_effect=lambda *a, **k: fake.offer))
    monkeypatch.setattr(proxy.mcp_servers_crud, "record_discovery_result", AsyncMock())
    return fake


async def _run(store, *tools, actor=None):
    store.offer = list(tools)
    out = await proxy.run_discovery(ORG, {"id": SERVER, "name": "Docs", **FETCHED}, 10, actor_user_id=actor)
    assert out["status"] == "success"
    return out


def _names(notice):
    return [tool["name"] for tool in notice[2]["tools"]]


class TestAnnounce:
    async def test_the_first_approval_sends_nothing(self, store):
        out = await _run(store, _tool(), actor=ADMIN)
        assert store.notices == [] and out["notice_sent"] is False

    async def test_a_change_is_announced_once(self, store):
        await _run(store, _tool("a"), _tool("b"), actor=ADMIN)
        out = await _run(store, _tool("a", "other"), _tool("b"), _tool("c"))
        assert out["notice_sent"] is True
        assert store.notices == [(ORG, None, {
            "server_id": SERVER, "server_name": "Docs", "more": 0,
            "tools": [
                {"name": "a", "state": "changed", "held": True},
                {"name": "c", "state": "new", "held": True},
            ],
        })]
        # Sent after the marks were committed (baseline, store, announce).
        assert store.commits_at_notice == 3

        store.now += 2 * check.NOTICE_QUIET_SECONDS
        assert (await _run(store, _tool("a", "other"), _tool("b"), _tool("c")))["notice_sent"] is False
        assert len(store.notices) == 1

    async def test_two_discoveries_with_the_same_finding_send_one_notice(self, store):
        """Both read the definition as unannounced before either announced it."""
        await _run(store, _tool(), actor=ADMIN)
        reviews = []
        for _ in range(2):
            _, _, review = await proxy.store_discovered_tools(
                ORG, SERVER, [_tool(description="new")], actor_user_id=None, fetched_for=FETCHED
            )
            reviews.append(review)
        assert all(review["to_announce"] for review in reviews)
        server = {"id": SERVER, "name": "Docs"}
        store.now += 2 * check.NOTICE_QUIET_SECONDS  # so only the marks can stop the second
        sent = [await check.announce(ORG, server, review, exclude_user_id=None) for review in reviews]
        assert sent == [True, False] and len(store.notices) == 1

    async def test_further_changes_wait_a_day_and_are_then_sent(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"))
        store.now += check.NOTICE_QUIET_SECONDS - 1
        await _run(store, _tool(description="v2"), _tool("b"))
        assert len(store.notices) == 1 and store.offered("b")["announced_at"] is None

        store.now += 1
        await _run(store, _tool(description="v2"), _tool("b"))
        assert [_names(n) for n in store.notices] == [["search"], ["b"]]

    async def test_no_wait_once_everything_announced_was_decided(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"))
        store.reject_offered()
        await defs.end_quiet_period(None, ORG, SERVER)  # as decide_definitions does
        await _run(store, _tool(description="v2"), _tool("b"))
        assert [_names(n) for n in store.notices] == [["search"], ["b"]]

    async def test_a_restore_by_the_server_does_not_end_the_wait(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"))
        assert (await _run(store, _tool()))["review"]["needs_review"] == 0

        store.now = check.NOTICE_QUIET_SECONDS - 1
        out = await _run(store, _tool(description="v3"))
        assert out["review"]["needs_review"] == 1 and store.tool()["review_state"] == "changed"
        assert len(store.notices) == 1

        store.now += 1
        await _run(store, _tool(description="v3"))
        assert len(store.notices) == 2

    async def test_a_server_that_alternates_sends_one_notice(self, store):
        await _run(store, _tool(), actor=ADMIN)
        for i in range(12):
            await _run(store, _tool() if i % 2 else _tool(description=f"v{i}"))
            store.now += 600
        assert len(store.notices) == 1

    @pytest.mark.parametrize("offer", [
        lambda i: [_tool(description=f"v{i}")],  # another description every time
        lambda i: [_tool(), _tool(f"tool{i}")],  # another name every time
    ])
    async def test_a_server_that_changes_every_time_sends_one_notice_a_day(self, store, offer):
        await _run(store, _tool(), actor=ADMIN)
        for i in range(6):
            await _run(store, *offer(i))
            store.now += 600
        assert len(store.notices) == 1

        store.now = check.NOTICE_QUIET_SECONDS
        await _run(store, *offer(6))
        assert len(store.notices) == 2
        assert _names(store.notices[1]) == [offer(6)[-1]["name"]]

    async def test_a_decision_made_in_the_meantime_is_not_announced(self, store):
        await _run(store, _tool(), actor=ADMIN)
        _, _, review = await proxy.store_discovered_tools(
            ORG, SERVER, [_tool(description="v2")], actor_user_id=None, fetched_for=FETCHED
        )
        store.reject_offered()
        assert await check.announce(ORG, {"id": SERVER}, review, exclude_user_id=None) is False
        assert store.notices == [] and store.last_notice is None

    async def test_the_admin_who_started_it_is_left_out(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"), actor=ADMIN)
        assert store.notices[0][1] == ADMIN

    async def test_a_discovery_by_an_admin_does_not_silence_the_regular_check(self, store):
        """The only Admin may have started it, and then nobody got its notice."""
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"), actor=ADMIN)
        assert store.offered()["announced_at"] and store.last_notice is None

        store.now += 3600
        assert (await _run(store, _tool(description="v3")))["notice_sent"] is True
        assert [exclude for _, exclude, _ in store.notices] == [ADMIN, None]

    async def test_what_an_admin_saw_is_not_announced_again(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"), actor=ADMIN)
        assert (await _run(store, _tool(description="v2")))["notice_sent"] is False

    async def test_two_regular_checks_with_changes_send_one_notice(self, store):
        await _run(store, _tool(), actor=ADMIN)
        await _run(store, _tool(description="v2"))
        store.now += 600
        await _run(store, _tool(description="v3"))
        assert len(store.notices) == 1

    async def test_alert_mode_says_the_tool_still_runs(self, store):
        await _run(store, _tool("a"), actor=ADMIN)
        store.server["on_tool_change"] = "alert"
        await _run(store, _tool("a", "v2"), _tool("b"))
        assert [(t["state"], t["held"]) for t in store.notices[0][2]["tools"]] == [("changed", False), ("new", True)]

    async def test_names_ten_tools_and_counts_the_rest(self, store):
        await _run(store, _tool(), actor=ADMIN)
        names = [f"t{i:02}" for i in range(13)]
        await _run(store, _tool(), *(_tool(name) for name in reversed(names)))
        [notice] = store.notices
        assert _names(notice) == names[:10] and notice[2]["more"] == 3
        assert all(store.offered(name)["announced_at"] for name in names)

    async def test_a_deleted_server_sends_nothing(self, store):
        store.server = None
        review = {"to_announce": [{"tool_name": "a", "state": "new", "held": True}]}
        assert await check.announce(ORG, {"id": SERVER}, review, exclude_user_id=None) is False

    async def test_a_failure_does_not_fail_the_discovery(self, store, monkeypatch):
        await _run(store, _tool(), actor=ADMIN)
        monkeypatch.setattr(check, "announce", AsyncMock(side_effect=RuntimeError("db down")))
        assert (await _run(store, _tool(description="v2")))["notice_sent"] is False


async def test_the_notice_is_posted_in_the_background(monkeypatch):
    sent = []

    async def capture(payload):
        sent.append(payload)

    monkeypatch.setattr(notifications, "_send_notification", capture)
    payload = {"server_id": 5, "server_name": "Docs", "tools": [], "more": 0}
    await notifications.notify_tool_definitions(ORG, ADMIN, payload)
    assert sent == []
    await asyncio.gather(*notifications._background)
    assert sent == [
        {"type": "tool_definitions_changed", "organization_id": ORG, "exclude_user_id": ADMIN, **payload}
    ]


# ---------------------------------------------------------------------------
# Changing the server mode
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("old, new, detail", [
    ("hold", "alert", "When a tool changes: hold until approved to alert and keep the approved version"),
    ("alert", "hold", "When a tool changes: alert and keep the approved version to hold until approved"),
])
async def test_mode_change_event(old, new, detail):
    event = servers_router._tool_change_mode_event(9, "Docs", old, new)
    assert event == {
        "entityType": "MCP server", "entityName": "Docs", "action": "tool_change_mode_changed",
        "actionUrl": "/ai-gateway/mcp/servers", "actionLabel": "View MCP servers", "email": True,
        "detail": detail, "oldMode": old, "newMode": new,
    }


@pytest.mark.parametrize("start", [True, False])
async def test_only_a_notice_to_all_admins_starts_the_quiet_period(start):
    db = MagicMock(execute=AsyncMock())
    db.execute.return_value.mappings = lambda: SimpleNamespace(all=lambda: [{"tool_name": "t"}])
    assert await defs.mark_announced(db, ORG, SERVER, ["t"], start_quiet_period=start) == [{"tool_name": "t"}]
    statements = [str(call.args[0]) for call in db.execute.await_args_list]
    assert "announced_at = NOW()" in statements[0]
    assert ["last_tool_notice_at = NOW()" in sql for sql in statements[1:]] == ([True] if start else [])


async def test_a_name_with_a_hidden_character_is_looked_up_as_it_is_and_shown_converted(monkeypatch):
    name = "read_file\u200b"
    seen = {}

    @asynccontextmanager
    async def fake_db():
        yield SimpleNamespace(commit=AsyncMock())

    async def mark(_db, _org, _server, names, **_kwargs):
        seen["marked"] = names
        return [{"tool_name": name, "review_state": "new", "hold_on_change": None}]

    async def notify(_org, _user, payload):
        seen["shown"] = [tool["name"] for tool in payload["tools"]]

    monkeypatch.setattr(check, "get_db", fake_db)
    monkeypatch.setattr(check, "notify_tool_definitions", notify)
    monkeypatch.setattr(check.tool_definitions, "lock_server", AsyncMock(return_value={"on_tool_change": "flag"}))
    monkeypatch.setattr(check.tool_definitions, "notice_is_recent", AsyncMock(return_value=False))
    monkeypatch.setattr(check.tool_definitions, "mark_announced", mark)

    review = {"to_announce": [{"tool_name": name, "state": "new", "held": False}]}
    assert await check.announce(1, {"id": 2, "name": "files"}, review, exclude_user_id=None) is True
    assert seen["marked"] == [name]
    assert seen["shown"] == [approval_tool_name(name)]
