"""Unit tests for utils.aes_gcm, and that values stored before it still open."""

import os
import sys

import pytest
from cryptography.exceptions import InvalidTag

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from config import settings  # noqa: E402
from utils.aes_gcm import NONCE_SIZE, TAG_SIZE, decrypt_bytes, encrypt_bytes  # noqa: E402
from utils.encryption import decrypt  # noqa: E402

KEY, OTHER = bytes(range(32)), bytes(32)

# Made by encrypt() before it was moved onto utils.aes_gcm, with the key below
# (the public development default, which CI also uses). Do not regenerate it:
# it stands for the values already in existing databases.
STORED_BEFORE_KEY = "default-key-change-this-in-production-32chars!!"
STORED_BEFORE = (
    "c0dd116ea0119bc5b6acd133:58b7c4969706900f471774796deb1444:8de01111170edac581e4649002"
)


def test_round_trip_with_context():
    assert decrypt_bytes(KEY, encrypt_bytes(KEY, b"text", b"org:1:ref"), b"org:1:ref") == b"text"


def test_layout_is_nonce_then_ciphertext_then_tag():
    assert (NONCE_SIZE, TAG_SIZE) == (12, 16)
    assert len(encrypt_bytes(KEY, b"text", None)) == NONCE_SIZE + len(b"text") + TAG_SIZE


def test_the_same_text_never_encrypts_the_same():
    assert encrypt_bytes(KEY, b"text", None) != encrypt_bytes(KEY, b"text", None)


@pytest.mark.parametrize("key, context", [(OTHER, b"org:1"), (KEY, b"org:2"), (KEY, None)])
def test_does_not_open_with_another_key_or_context(key, context):
    with pytest.raises(InvalidTag):
        decrypt_bytes(key, encrypt_bytes(KEY, b"text", b"org:1"), context)


@pytest.mark.parametrize("length", [0, 16, 31, 33])
def test_a_key_of_another_length_is_refused_not_padded(length):
    with pytest.raises(ValueError):
        encrypt_bytes(b"k" * length, b"text", None)
    with pytest.raises(ValueError):
        decrypt_bytes(b"k" * length, bytes(40), None)


def test_changed_or_short_data_is_refused():
    data = encrypt_bytes(KEY, b"text", None)
    with pytest.raises(InvalidTag):
        decrypt_bytes(KEY, data[:-1] + bytes([data[-1] ^ 1]), None)
    with pytest.raises(ValueError):
        decrypt_bytes(KEY, bytes(27), None)


def test_values_stored_before_still_open(monkeypatch):
    monkeypatch.setattr(settings, "encryption_key", STORED_BEFORE_KEY)
    assert decrypt(STORED_BEFORE) == "stored before"


@pytest.mark.parametrize("lengths", [(16, 16), (12, 12), (0, 28)])
def test_a_stored_value_with_other_part_lengths_is_refused(lengths):
    nonce, tag = (b"\x01" * n for n in lengths)
    with pytest.raises(ValueError, match="Invalid encrypted format"):
        decrypt(f"{nonce.hex()}:{tag.hex()}:{b'text'.hex()}")
