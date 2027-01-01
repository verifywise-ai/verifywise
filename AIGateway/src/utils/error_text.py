"""
What the application log may say about an error.

A provider's error can quote the prompt, a database error the row it refused,
and a traceback prints both, with those of every error it came from. Where that
must not reach the log, it says what kind of error it was.
"""

from typing import Any, Optional

from utils.pg_text import error_name


def prompts_kept(guardrail_settings: Optional[dict]) -> bool:
    """Whether an organization keeps its original prompts in the restricted
    store, so that no log may quote what it sent."""
    return bool((guardrail_settings or {}).get("store_raw_prompts"))


def error_type(error: BaseException) -> str:
    """The type of an error with its SQLSTATE or the provider's status, as in
    "BadRequestError 400". Holds none of its text."""
    cause = getattr(error, "cause", None)  # what llm_service's ProviderCallError wraps
    if isinstance(cause, BaseException):
        error = cause
    status = getattr(error, "status_code", None)
    return f"{error_name(error)} {status}" if isinstance(status, int) else error_name(error)


def error_for_log(error: BaseException, hidden: bool, **about: Any) -> str:
    """The text of an error for a log line. When it is hidden: its type, and
    what `about` says of the call (ids only), as the text no longer tells."""
    if not hidden:
        return str(error)
    return error_type(error) + _ids(about)


# What a provider answers before its model has written anything.
_REFUSED_FIRST = frozenset({401, 403, 404, 429})


def refused_before_answering(error: BaseException) -> bool:
    """Whether a provider refused the call before its model wrote anything, so
    that the error cannot quote an answer. A 400 can: a provider refuses a tool
    call or JSON that does not fit, with the model's words. LiteLLM makes a 429 of
    any error whose text speaks of a rate limit, also one in an answer that began
    with a 200, so each error it came from must have such a status too."""
    seen: set[int] = set()
    came_from: Optional[BaseException] = error
    while came_from is not None and id(came_from) not in seen:
        if _status_of(came_from) not in _REFUSED_FIRST:
            return False
        seen.add(id(came_from))  # a cause set by hand can lead back to it
        came_from = came_from.__cause__ or came_from.__context__
    return True


def _status_of(error: BaseException) -> Optional[int]:
    """The provider's status. The HTTP client's error has it in its response, and
    that of LiteLLM's compiled part, which serves /v1/messages, as its first argument."""
    status = getattr(error, "status_code", None)
    if status is None:
        status = getattr(getattr(error, "response", None), "status_code", None)
    if status is None and type(error).__name__ == "RustUpstreamError":
        status = next(iter(error.args), None)
    return status if isinstance(status, int) else None


def _ids(about: dict) -> str:
    ids = ", ".join(f"{name}={value}" for name, value in about.items() if value is not None)
    return f" ({ids})" if ids else ""


class ErrorWithoutText(Exception):
    """Raised in place of an error whose text, or that of an error it came from,
    can quote a prompt. Its message and its traceback hold neither. about: as in
    error_for_log."""

    def __init__(self, error: BaseException, **about: Any):
        came_from = error.__cause__ or error.__context__
        from_what = f" from {error_type(came_from)}" if came_from else ""
        super().__init__(error_type(error) + from_what + _ids(about))
        self.__traceback__ = error.__traceback__  # where it was raised
