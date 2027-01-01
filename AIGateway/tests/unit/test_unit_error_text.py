"""utils/error_text: when the text of a provider's error cannot quote an answer."""

from types import SimpleNamespace

import pytest

from services import llm_service
from utils.error_text import refused_before_answering


class _Error(Exception):
    """An error with the attributes of LiteLLM's and the HTTP client's own."""

    def __init__(self, status=None, response=None, came_from=None):
        super().__init__("the provider's text")
        if status is not None:
            self.status_code = status
        if response is not None:
            self.response = SimpleNamespace(status_code=response)
        self.__cause__ = came_from


class RustUpstreamError(Exception):
    """As in LiteLLM's compiled part, which answers /v1/messages: no status_code."""


def _chain(*errors):
    for error, came_from in zip(errors, errors[1:]):
        error.__cause__ = came_from
    return errors[0]


@pytest.mark.parametrize("length", [1, 2])
def test_a_chain_of_errors_that_ends_in_itself_is_read_once(length):
    errors = [_Error(429) for _ in range(length)]
    _chain(*errors, errors[0])
    assert refused_before_answering(errors[0])
    errors[-1].status_code = 400
    assert not refused_before_answering(errors[0])


@pytest.mark.parametrize("status", [401, 403, 404, 429])
def test_a_refusal_of_the_http_call_is_one(status):
    # LiteLLM's error, the one it came from and the HTTP client's, whose status is that of its response
    assert refused_before_answering(_chain(_Error(status), _Error(status), _Error(response=status)))
    assert refused_before_answering(_chain(_Error(status), RustUpstreamError(status, "the provider's text")))


@pytest.mark.parametrize("came_from", [
    _Error(),                          # OpenAI's error event in a stream that began with a 200
    _Error("rate_limit_exceeded"),     # the code of an error in a 200 body
    _Error(400),
    _Error(response=400),
    _Error(response=200),
    RustUpstreamError(200, "cut off"),
    RustUpstreamError("the provider's text"),
])
def test_a_status_litellm_gave_for_the_words_of_an_error_is_none(came_from):
    """It makes a 429 of any error that speaks of a rate limit."""
    assert not refused_before_answering(_chain(_Error(429), came_from))


def test_an_error_without_any_status_is_none():
    assert not refused_before_answering(RuntimeError("the provider's text"))


@pytest.mark.parametrize("status, is_kept", [(403, True), (400, False)])
async def test_a_refusal_by_vertex_is_read_from_the_error_it_was_raised_for(status, is_kept):
    """The gateway's own VertexCallError, free of key material, has no status."""
    async def call():
        with llm_service._vertex_errors("vertex_ai/gemini-2.5-flash", {"credentials": None}):
            raise _Error(status)

    with pytest.raises(llm_service.ProviderCallError) as raised:
        await llm_service.unquoted(call())
    assert ("the provider's text" in str(raised.value)) == is_kept
