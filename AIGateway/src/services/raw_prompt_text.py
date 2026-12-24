"""The stored text of an original prompt as JSON for an answer.

The text is JSON that raw_prompt_crypto.encode made, and its encryption shows
that nobody changed it since. So it goes out as it is, in pieces, instead of
being read into objects and written again: one emoji makes Python hold a text
at 4 bytes a character, which took over 3 GB for the largest prompts.

Only two things in it are not JSON, both because encode keeps what the caller
sent: half of a character (a lone surrogate, which has no UTF-8), and NaN and
Infinity outside of strings.
"""

import re
from typing import Iterator

# About how much text is worked on at once.
STEP = 1 << 20

_CONSTANT = re.compile(rb"NaN|-?Infinity")
# The inside of a string up to its closing quote. Limited, because other
# threads wait while a match runs.
_IN_STRING = re.compile(rb'(?:[^"\\]++|\\.){1,65536}+', re.DOTALL)


def find_constants(encoded: bytearray) -> list[tuple[int, int]]:
    """Where NaN and Infinity stand as values, not as words in a string.
    ValueError when a string has no end."""
    found: list[tuple[int, int]] = []
    if b"NaN" not in encoded and b"Infinity" not in encoded:
        return found
    at = 0
    while at < len(encoded):
        quote = encoded.find(b'"', at)
        end = quote if quote >= 0 else len(encoded)
        found += [match.span() for match in _CONSTANT.finditer(encoded, at, end)]
        at = end + 1
        while quote >= 0 and encoded[at : at + 1] != b'"':
            inside = _IN_STRING.match(encoded, at)
            if inside is None:
                raise ValueError("A string in the text has no end")
            at = inside.end()
        at += 1
    return found


def _cuts(encoded: bytearray, start: int, end: int) -> Iterator[bytes]:
    """encoded[start:end] in pieces that hold whole characters, as valid UTF-8."""
    while start < end:
        cut = min(start + STEP, end)
        while cut < end and encoded[cut] & 0xC0 == 0x80:  # inside a character
            cut += 1
        # backslashreplace writes a lone surrogate as \udXXX, as JSON does.
        yield encoded[start:cut].decode("utf-8", "surrogatepass").encode("utf-8", "backslashreplace")
        start = cut


def json_pieces(encoded: bytearray, constants: list[tuple[int, int]], start: int = 0) -> Iterator[bytes]:
    """The text from `start` on as valid JSON, with the constants as strings."""
    piece = bytearray()
    for begin, end in (*constants, (len(encoded), None)):
        for part in _cuts(encoded, start, begin):
            piece += part
            if len(piece) >= STEP:
                yield bytes(piece)
                piece.clear()
        if end is not None:
            piece += b'"' + encoded[begin:end] + b'"'
            start = end
    if piece:
        yield bytes(piece)
