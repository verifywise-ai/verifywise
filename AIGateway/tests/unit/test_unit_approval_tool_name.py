"""Approvals are stored and looked up under a tool name PostgreSQL accepts, and
two tools never share one."""

import pytest

from crud import mcp_approvals
from services import mcp_approval_match, mcp_guardrail_service
from utils.agent_run_id import approval_tool_name, is_listed_tool, matched_tool_names, shown_tool_name


@pytest.mark.parametrize("name", ["Bash", "x" * 255, "caf\u00e9", "a b"])
def test_a_name_that_fits_is_unchanged(name):
    assert approval_tool_name(name) == name


@pytest.mark.parametrize("name", ["x" * 256, "a\x00b", "\x00" * 400, "a\ud83d"])
def test_any_other_name_fits_once_converted(name):
    stored = approval_tool_name(name)
    assert len(stored) <= 255 and "\x00" not in stored
    stored.encode("utf-8")


@pytest.mark.parametrize("char", ["\u200b", "\n", "\x1b", "\u202e", "\u00a0", "\u3164", "\u115f", "\uffa0", "\u2800", "\u034f", "\ufe0f", "\U000e0100"])
def test_a_character_that_cannot_be_seen_shows(char):
    shown = approval_tool_name(f"Bash{char}")
    assert shown.startswith("Bash\ufffd... (") and shown.isprintable()


@pytest.mark.parametrize("name", ["Bash ", " Bash"])
def test_a_space_at_either_end_shows(name):
    assert approval_tool_name(name).startswith(f"{name}... (")


def test_names_that_differ_only_where_they_are_cut_stay_apart():
    names = ["x" * 300 + "a", "x" * 300 + "b", "p\x00", "p\ud83d", "p\ufffd"]
    assert len({approval_tool_name(name) for name in names}) == len(names)


@pytest.mark.parametrize("name", ["x" * 300, "p\x00"])
def test_a_tool_named_like_a_converted_name_stays_apart(name):
    imitation = approval_tool_name(name)
    assert approval_tool_name(imitation) != imitation


async def test_every_query_uses_the_same_name(monkeypatch):
    seen = []

    class Db:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def execute(self, _sql, params):
            seen.append(params["tool_name"])
            raise RuntimeError("stop")

    monkeypatch.setattr(mcp_approvals, "get_db", Db)
    name = approval_tool_name("x" * 300)  # converted where the call came in, and not again
    for call in (
        mcp_approvals.create_approval_request(1, {"tool_name": name}),
        mcp_approvals.get_active_request(1, 1, name, "h", native=True),
        mcp_approvals.get_approved_request(1, 1, name, "h"),
        mcp_approvals.get_pending_request(1, 1, name, "h"),
    ):
        with pytest.raises(RuntimeError):
            await call

    assert seen == [name] * 4


@pytest.mark.parametrize(
    "module, load",
    [
        (mcp_guardrail_service, lambda name: mcp_guardrail_service.load_input_rules(1, name, agent_key_id=1)),
        (mcp_approval_match, lambda name: mcp_approval_match.check_require_approval(1, name, {"a": "b"}, agent_key_id=1)),
    ],
)
async def test_rules_load_for_a_name_postgres_refuses(monkeypatch, module, load):
    seen = []

    class Db:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def execute(self, _sql, params):
            seen.append(params["tool_names"])
            raise RuntimeError("stop")

    monkeypatch.setattr(module, "get_db", Db)
    with pytest.raises(RuntimeError):
        await load(shown_tool_name("a\x00b"))

    assert seen == [[approval_tool_name("a\x00b"), "ab"]]


def test_the_name_of_a_call_is_converted_once():
    shown = shown_tool_name("x" * 300)
    assert shown == approval_tool_name("x" * 300) and shown_tool_name(shown) is shown
    assert shown_tool_name(str(shown)) != shown  # sent by an agent, it is another tool
    assert shown_tool_name("Bash") == "Bash" and shown_tool_name(None) == "unknown"


def test_rules_read_the_name_as_it_was_sent_and_as_it_is_shown():
    long = "x" * 300
    assert matched_tool_names(shown_tool_name(long)) == [approval_tool_name(long), long]
    assert matched_tool_names(shown_tool_name("Bash")) == ["Bash"]


@pytest.mark.parametrize("sent, patterns, allowed, blocked", [
    ("Bash", ["Bash"], True, True),
    ("x" * 300, ["x" * 300], True, True),
    ("x" * 300, [approval_tool_name("x" * 300)], True, True),
    ("x" * 300, ["x" * 299 + "*"], True, True),
    ("x" * 300, ["x" * 255], False, False),
    # Takes the name another tool is shown under: that one is allowed, not this.
    (approval_tool_name("x" * 300), [approval_tool_name("x" * 300)], False, True),
    ("Ba\x00sh", ["Bash"], False, True),
])
def test_a_list_has_a_tool_under_either_name(sent, patterns, allowed, blocked):
    shown = shown_tool_name(sent)
    assert is_listed_tool(shown, patterns, to_allow=True) is allowed
    assert is_listed_tool(shown, patterns, to_allow=False) is blocked
