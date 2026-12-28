"""LiteLLM and openai print whole requests at DEBUG, and the error of a provider,
which can quote the prompt, above it. Neither may reach the application log where
original prompts can be kept; elsewhere nothing changes."""

import logging
import os
import subprocess
import sys
from pathlib import Path

import litellm
import openai._utils._logs as openai_logs
import pytest
from litellm.litellm_core_utils.litellm_logging import emit_standard_logging_payload
from litellm.litellm_core_utils.streaming_handler import CustomStreamWrapper

import app
from conftest import FakeResult, FakeSession, make_get_db
from config import settings
from services import library_logs

PROMPT = "Joanna Doe"
LOGGERS = ("LiteLLM", "LiteLLM Proxy", "LiteLLM Router", "openai", "openai._base_client", "openai.resources.made_up")
SRC = Path(app.__file__).parent


@pytest.fixture
def library(monkeypatch, caplog):
    """The two libraries with everything printed, put back at the end."""
    caplog.set_level(logging.DEBUG)
    logging.getLogger("openai.resources.made_up")
    before = [(each, each.level, list(each.filters), "setLevel" in vars(each))
              for name, each in logging.root.manager.loggerDict.items()
              if isinstance(each, logging.Logger) and name.lower().startswith(("litellm", "openai"))]
    modules = [(module, module.__class__, module.set_verbose) for module in (litellm, litellm._logging)]
    for each, *_rest in before:
        each.setLevel(logging.NOTSET)
    monkeypatch.setenv("LITELLM_PRINT_STANDARD_LOGGING_PAYLOAD", "true")
    yield
    for each, level, filters, own in before:
        if not own:
            vars(each).pop("setLevel", None)
        each.filters[:] = filters
        each.setLevel(level)
    for module, kind, verbose in modules:
        module.__class__ = kind
        module.set_verbose = verbose


def _nothing():
    pass


def _turn_on_verbose():
    litellm.set_verbose = True
    litellm._logging.set_verbose = True


def _openai_debug():
    """What importing openai does with OPENAI_LOG=debug."""
    os.environ["OPENAI_LOG"] = "debug"
    openai_logs.setup_logging()


def _every_level():
    for name in LOGGERS[:-1]:
        logging.getLogger(name).setLevel("DEBUG")


def _all_levels_unset():
    for name in LOGGERS[:-1]:
        logging.getLogger(name).setLevel(logging.NOTSET)


switches = pytest.mark.parametrize("switch", [
    _nothing, litellm._turn_on_debug, _turn_on_verbose, _openai_debug, _every_level, _all_levels_unset,
])


def _print_a_request():
    for name in LOGGERS:
        logging.getLogger(name).debug("Request options: %s", {"messages": PROMPT})
    litellm.utils.print_verbose(f"POST {PROMPT}")
    litellm.main.print_verbose(f"POST {PROMPT}")
    litellm._logging.print_verbose(f"POST {PROMPT}")
    emit_standard_logging_payload({"messages": PROMPT})


@switches
def test_no_switch_brings_a_request_back(library, monkeypatch, caplog, capsys, switch):
    monkeypatch.setenv("OPENAI_LOG", "")  # put back at the end
    library_logs.hold()
    switch()
    _print_a_request()
    printed = capsys.readouterr()
    assert PROMPT not in caplog.text + printed.out + printed.err
    assert not any(logging.getLogger(name).isEnabledFor(logging.DEBUG) for name in LOGGERS)
    assert not litellm._logging.is_debugging_on()


def test_without_the_hold_they_are_printed(library, caplog, capsys):
    _turn_on_verbose()
    _print_a_request()
    assert {r.name for r in caplog.records if PROMPT in r.getMessage()} == set(LOGGERS)
    printed = capsys.readouterr().out.splitlines()
    assert printed.count(f"POST {PROMPT}") == 3 and f'    "messages": "{PROMPT}"' in printed


def test_the_hold_prints_nothing_that_was_not_printed_before(library):
    logging.getLogger("LiteLLM").setLevel(logging.ERROR)
    library_logs.hold()
    assert logging.getLogger("LiteLLM").level == logging.ERROR
    logging.getLogger("LiteLLM").setLevel(logging.WARNING)
    assert logging.getLogger("LiteLLM").level == logging.WARNING


def _refusal():
    return litellm.BadRequestError(f"cannot answer: {PROMPT}", "gpt-4o", "openai")


def _stream_builder():
    """LiteLLM's own line: it gives the logger the text of the error only."""
    try:
        raise _refusal()
    except litellm.BadRequestError as error:
        CustomStreamWrapper._builder_failure_response(
            type("Wrapper", (), {"chunks": [], "model_response_creator": lambda *_a, **_k: None})(), error)


def _with_traceback():
    try:
        raise _refusal()
    except litellm.BadRequestError as error:
        logging.getLogger("LiteLLM").exception("Exception occured - %s", error, extra={"request": PROMPT})


def _error_as_argument():
    logging.getLogger("LiteLLM Router").error("failed: %s", _refusal())


lines = pytest.mark.parametrize("log, name, level, said", [
    (_stream_builder, "LiteLLM", "WARNING", "BadRequestError 400"),
    (_with_traceback, "LiteLLM", "ERROR", "BadRequestError 400"),
    (_error_as_argument, "LiteLLM Router", "ERROR", "BadRequestError 400"),
    (lambda: logging.getLogger("LiteLLM").error(f"chunk {PROMPT}"), "LiteLLM", "ERROR", "no error given"),
])


@lines
def test_a_line_above_debug_says_that_and_where_something_failed(library, caplog, capsys, log, name, level, said):
    library_logs.hold()
    library_logs.hold()  # a second time changes nothing
    log()
    [record] = [r for r in caplog.records if r.name == name]
    assert record.levelname == level
    assert f"{record.filename}:{record.lineno}: {said}" in record.getMessage()
    assert PROMPT not in str(vars(record)) + caplog.text + capsys.readouterr().err


@lines
def test_without_the_hold_the_line_keeps_its_text(library, caplog, log, name, level, said):
    log()
    assert PROMPT in caplog.text


@pytest.mark.parametrize("key, row, asked, held", [
    ("a key", None, False, True),
    ("", FakeResult(row=(1,)), True, True),
    ("", FakeResult(row=None), True, False),
    ("", OSError("connection refused"), True, True),
], ids=["a key", "an organization", "neither", "the database cannot say"])
async def test_when_they_are_held(library, monkeypatch, caplog, key, row, asked, held):
    class Session(FakeSession):
        async def execute(self, *args, **kwargs):
            result = await super().execute(*args, **kwargs)
            if isinstance(row, Exception):
                raise row
            return type("Found", (), {"first": lambda _self: row._row})()

    session = Session([row if isinstance(row, FakeResult) else FakeResult()])
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", key)
    monkeypatch.setattr(app, "get_db", make_get_db(session))
    await app._hold_library_logs()
    assert bool(session.queries) is asked
    assert logging.getLogger("LiteLLM").isEnabledFor(logging.DEBUG) is not held
    assert sum("Original prompts can be kept" in r.getMessage() and r.name == "uvicorn" for r in caplog.records) == held


def test_the_environment_and_a_later_import_do_not_undo_it():
    """In a process of its own: both libraries read their variable when imported."""
    script = f"""
import logging, sys
logging.basicConfig(level=logging.DEBUG)
sys.path.insert(0, {str(SRC)!r})
from services import library_logs
library_logs.hold()
for name in [n for n in sys.modules if n.split(".")[0] == "openai"]:
    del sys.modules[name]
import openai, openai.resources.responses.responses
for name in ("LiteLLM", "LiteLLM Router", "openai", "openai._base_client", "openai.resources.responses.responses"):
    assert not logging.getLogger(name).isEnabledFor(logging.DEBUG), name
print("held")
"""
    done = subprocess.run(
        [sys.executable, "-c", script], capture_output=True, text=True, timeout=120,
        env={**os.environ, "LITELLM_LOG": "DEBUG", "OPENAI_LOG": "debug"})
    assert done.returncode == 0 and "held" in done.stdout, done.stderr[-2000:]
