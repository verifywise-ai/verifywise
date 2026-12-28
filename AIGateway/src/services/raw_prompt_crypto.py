"""
Keys, sealing and opening for the restricted store of original prompts.

One prompt is JSON, compressed, then AES-256-GCM with RAW_PROMPT_ENCRYPTION_KEY.
The organization and the row's reference are authenticated with it, so content
moved to another row or organization does not open. Every row holds a fingerprint
of its key; RAW_PROMPT_PREVIOUS_KEYS are used for reading only.

Nothing here puts a key, a prompt or the encrypted text into a log or an error.
"""

import base64
import json
import logging
import zlib
from functools import lru_cache
from hashlib import sha256
from typing import Optional
from uuid import UUID

from cryptography.exceptions import InvalidTag

from config import settings
from utils.aes_gcm import KEY_SIZE, decrypt_bytes, encrypt_bytes
from utils.encryption import _get_key

logger = logging.getLogger(__name__)

# What one prompt may unpack to. The writer takes 64 MB of memory
# (raw_prompt_writer.MAX_WAITING_BYTES), and JSON makes at most 6 bytes of one
# (a control character becomes \u0001), so every prompt it stored fits.
MAX_ENCODED_BYTES = 400_000_000

# How much is unpacked at once.
STEP = 1 << 20

KEY_PROBLEM_MESSAGES = {
    "missing": "RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway",
    "invalid": "RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64",
    "same_as_encryption_key": "RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must not be the same as ENCRYPTION_KEY",
}


class RawPromptKeyMissing(Exception):
    """RAW_PROMPT_ENCRYPTION_KEY cannot be used; `problem` is key_problem()'s answer."""

    def __init__(self, problem: str):
        super().__init__(KEY_PROBLEM_MESSAGES[problem])
        self.problem = problem


class RawPromptUnreadable(Exception):
    """No key with this fingerprint, or the content does not open with it."""


def _decode_key(raw: str) -> Optional[bytes]:
    """The key in base64 text, or None when it is not exactly 32 bytes."""
    try:
        key = base64.b64decode(raw, validate=True)
    except ValueError:
        return None
    return key if len(key) == KEY_SIZE else None


def _is_encryption_key(raw: str, key: Optional[bytes]) -> bool:
    """Whether the text, or the key in it, is what ENCRYPTION_KEY holds. That
    one is padded text (utils/encryption.py), so its bytes are compared as well."""
    if raw == settings.encryption_key.strip():
        return True
    try:
        return key == _get_key()
    except ValueError:  # not set, or not ASCII: the gateway has no such key
        return False


def _current_key() -> tuple[Optional[bytes], Optional[str]]:
    """(key, None), or (None, problem)."""
    raw = settings.raw_prompt_encryption_key
    if not raw:
        return None, "missing"
    key = _decode_key(raw)
    if _is_encryption_key(raw, key):
        return None, "same_as_encryption_key"
    if key is None:
        return None, "invalid"
    return key, None


def key_problem() -> Optional[str]:
    """None when the key can be used, else "missing", "invalid" or
    "same_as_encryption_key"."""
    return _current_key()[1]


@lru_cache(maxsize=1)
def _previous_keys(raw: str) -> tuple[bytes, ...]:
    """The keys in RAW_PROMPT_PREVIOUS_KEYS. Cached, so that a bad entry is
    logged once and not for every prompt opened."""
    keys = []
    for position, entry in enumerate(raw.split(","), start=1):
        if not entry.strip():
            continue
        key = _decode_key(entry.strip())
        if key is None:
            logger.error(
                "Skipping entry %d of RAW_PROMPT_PREVIOUS_KEYS: it is not 32 bytes in base64. "
                "Prompts written with it cannot be opened.",
                position,
            )
        else:
            keys.append(key)
    return tuple(keys)


def fingerprint(key: bytes) -> str:
    """Tells which key a prompt was written with, without giving it away."""
    return sha256(b"raw-prompt-key" + key).hexdigest()[:16]


def _context(organization_id: int, ref: UUID) -> bytes:
    # Fixed widths, so no two pairs give the same context.
    return b"raw_prompt\x00" + organization_id.to_bytes(8, "big") + ref.bytes


def encode(payload: dict) -> bytes:
    """The JSON text of one prompt, as it is compressed and encrypted.
    ValueError for NaN and Infinity, which JSON does not have."""
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    # surrogatepass: half an emoji in a prompt must not lose the whole prompt.
    return text.encode("utf-8", "surrogatepass")


def seal(organization_id: int, ref: UUID, payload: dict) -> tuple[str, str]:
    """Encrypt one prompt. Returns (content in base64, fingerprint of the key).

    Raises RawPromptKeyMissing while key_problem() names a problem."""
    return seal_encoded(organization_id, ref, encode(payload))


def seal_encoded(organization_id: int, ref: UUID, encoded: bytes) -> tuple[str, str]:
    """seal() for a prompt that encode() has already turned into text."""
    key, problem = _current_key()
    if key is None:
        raise RawPromptKeyMissing(problem)
    data = encrypt_bytes(key, zlib.compress(encoded), _context(organization_id, ref))
    return base64.b64encode(data).decode("ascii"), fingerprint(key)


def _decompress(data: bytes) -> bytearray:
    """All of the compressed text, or ValueError when it is cut or over MAX_ENCODED_BYTES.

    In steps into one growing buffer: in one call zlib would collect the text
    in blocks and copy them together, and hold it twice."""
    unpacking = zlib.decompressobj()
    encoded = bytearray()
    packed = memoryview(data)
    at = 0
    while not unpacking.eof:
        # With all input given, b"" still brings out what zlib held back.
        waiting = unpacking.unconsumed_tail
        if not waiting:
            waiting = packed[at : at + STEP]
            at += STEP
        piece = unpacking.decompress(waiting, STEP)
        if not piece and not waiting:
            raise ValueError("The compressed text is cut")
        encoded += piece
        if len(encoded) > MAX_ENCODED_BYTES:
            raise ValueError("The compressed text is too large")
    return encoded


def open_text(organization_id: int, ref: UUID, content: str, key_fingerprint: str) -> bytearray:
    """The text encode() made of a prompt, or RawPromptUnreadable. Previous keys
    open their prompts even while the current key has a problem."""
    current, _ = _current_key()
    keys = (*((current,) if current else ()), *_previous_keys(settings.raw_prompt_previous_keys))
    key = next((k for k in keys if fingerprint(k) == key_fingerprint), None)
    if key is None:
        raise RawPromptUnreadable("No configured key has the fingerprint of this prompt's key")
    try:
        data = base64.b64decode(content, validate=True)
        del content  # each form is let go once the next one is there
        data = decrypt_bytes(key, data, _context(organization_id, ref))
        return _decompress(data)
    except (InvalidTag, ValueError, zlib.error):
        # from None: the cause's text could quote the content.
        raise RawPromptUnreadable("This prompt does not open with its key") from None


def open_sealed(organization_id: int, ref: UUID, content: str, key_fingerprint: str) -> dict:
    """The payload seal() was given, or RawPromptUnreadable. The gateway's route
    passes open_text on instead, since objects take many times the memory."""
    encoded = open_text(organization_id, ref, content, key_fingerprint)
    try:
        payload = json.loads(encoded.decode("utf-8", "surrogatepass"))
    except (ValueError, RecursionError):
        raise RawPromptUnreadable("This prompt is not in the form it was stored in") from None
    if not isinstance(payload, dict):
        raise RawPromptUnreadable("This prompt is not in the form it was stored in")
    return payload
