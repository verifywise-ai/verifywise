"""
What the application log may say about an error.

A provider's error can quote the prompt, a database error the row it refused,
and a traceback prints both, with those of every error it came from. Where that
must not reach the log, it says what kind of error it was.
"""

from typing import Any

from utils.pg_text import error_name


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
    ids = ", ".join(f"{name}={value}" for name, value in about.items() if value is not None)
    return f"{error_type(error)} ({ids})" if ids else error_type(error)


class ErrorWithoutText(Exception):
    """Raised in place of an error whose text, or that of an error it came from,
    can quote a prompt. Its message and its traceback hold neither."""

    def __init__(self, error: BaseException):
        came_from = error.__cause__ or error.__context__
        super().__init__(error_type(error) + (f" from {error_type(came_from)}" if came_from else ""))
        self.__traceback__ = error.__traceback__  # where it was raised
