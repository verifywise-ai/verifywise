"""The stored text of an original prompt as JSON for an answer.

The text is JSON that raw_prompt_crypto.encode made, and its encryption shows
that nobody changed it since. So it goes out as it is, in pieces, instead of
being read into objects and written again: one emoji makes Python hold a text
at 4 bytes a character, which took over 3 GB for the largest prompts.

Only one thing in it is not valid: half of a character (a lone surrogate, which
has no UTF-8), because encode keeps what the caller sent.
"""

from typing import Iterator

# About how much text is worked on at once.
STEP = 1 << 20


def json_pieces(encoded: bytearray, start: int = 0) -> Iterator[bytes]:
    """The text from `start` on as valid UTF-8, in pieces that hold whole characters."""
    while start < len(encoded):
        cut = min(start + STEP, len(encoded))
        while cut < len(encoded) and encoded[cut] & 0xC0 == 0x80:  # inside a character
            cut += 1
        # backslashreplace writes a lone surrogate as \udXXX, as JSON does.
        yield encoded[start:cut].decode("utf-8", "surrogatepass").encode("utf-8", "backslashreplace")
        start = cut
