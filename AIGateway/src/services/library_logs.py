"""
What LiteLLM and openai may print where original prompts can be kept, or where a
guardrail rule checks answers.

At DEBUG both print the whole request and LiteLLM the whole answer. Above it
LiteLLM prints the text of the errors it meets, and a provider's error can quote
the prompt or the answer. A deployment that keeps prompts in a restricted store
must not have them in the application log, nor an answer that a rule blocks or
masks, whatever LITELLM_LOG, OPENAI_LOG or LiteLLM's own switches say.
"""

import logging
import os
import sys
from types import ModuleType

import litellm
import litellm._logging

from utils.error_text import error_type

logger = logging.getLogger("uvicorn")

# Others below them inherit the level.
_LITELLM = ("LiteLLM", "LiteLLM Proxy", "LiteLLM Proxy.stdout", "LiteLLM Router", "litellm")
_OPENAI = ("openai", "openai._base_client")


class _NeverVerbose(ModuleType):
    """LiteLLM prints requests to stdout, not to its log, while set_verbose is true."""

    set_verbose = property(lambda _module: False, lambda _module, _value: None)


class _WithoutText(logging.Filter):
    """Leaves of a line where it was logged and the type of the error. LiteLLM
    often passes on the text of an error only, so the error is the one being
    handled at that moment if the line has none."""

    def filter(self, record: logging.LogRecord) -> logging.LogRecord:
        given = record.args if isinstance(record.args, tuple) else ()
        errors = (record.exc_info[1] if record.exc_info else None, *given, sys.exc_info()[1])
        error = next((e for e in errors if isinstance(e, BaseException)), None)
        what = error_type(error) if error else "no error given"
        # A new record: the old one's other attributes can hold text too.
        return logging.LogRecord(
            record.name, record.levelno, record.pathname, record.lineno,
            f"{record.filename}:{record.lineno}: {what} (text not logged: original prompts can be kept or answers are checked)",
            None, None, record.funcName,
        )


_without_text = _WithoutText()
_held = False


def _hold_level(held: logging.Logger) -> None:
    """INFO or above from now on, whatever sets its level."""
    def set_level(level) -> None:
        logging.Logger.setLevel(held, level)
        if held.level < logging.INFO:  # NOTSET too: the root logger may be at DEBUG
            logging.Logger.setLevel(held, logging.INFO)

    level = held.getEffectiveLevel()
    held.setLevel = set_level
    held.setLevel(level)


def hold() -> None:
    """Hold both libraries at INFO or above, and LiteLLM's lines without their text,
    for as long as the process runs: lines about a call can come after it ended.
    Only the first call does something, so it may be made for every answer."""
    global _held
    if _held:
        return
    for name in (*_LITELLM, *_OPENAI):
        logging.getLogger(name)  # one that is imported later gets this logger
    for name, held in list(logging.root.manager.loggerDict.items()):
        library = name.split(".")[0]
        if not isinstance(held, logging.Logger) or library not in (*_LITELLM, *_OPENAI):
            continue
        _hold_level(held)
        if library in _LITELLM and _without_text not in held.filters:
            held.filters.insert(0, _without_text)  # LiteLLM's own turns the error into text
    for module in (litellm, litellm._logging):
        module.__class__ = _NeverVerbose
    os.environ.pop("LITELLM_PRINT_STANDARD_LOGGING_PAYLOAD", None)  # prints every call to stdout
    _held = True
    logger.info(
        "Original prompts can be kept here, or answers are checked: LiteLLM and openai log at INFO or above, "
        "and LiteLLM without error texts"
    )
