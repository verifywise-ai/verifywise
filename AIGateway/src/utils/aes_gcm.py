"""
AES-256-GCM on bytes, with a key and a context given by the caller.

The context is authenticated but not stored: pass what ties the value to its
place (such as its row), and the value does not open anywhere else. Pass None
only when nothing ties it: the value then opens wherever it is put.
"""

import os
from typing import Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY_SIZE = 32
NONCE_SIZE = 12
TAG_SIZE = 16


def _cipher(key: bytes) -> AESGCM:
    # AESGCM also takes 16 and 24 byte keys, which would be AES-128 and AES-192.
    if len(key) != KEY_SIZE:
        raise ValueError(f"The key must be {KEY_SIZE} bytes")
    return AESGCM(key)


def encrypt_bytes(key: bytes, plaintext: bytes, context: Optional[bytes]) -> bytes:
    """Encrypt with a new random nonce. Returns nonce, then ciphertext, then tag."""
    cipher = _cipher(key)
    nonce = os.urandom(NONCE_SIZE)
    return nonce + cipher.encrypt(nonce, plaintext, context)


def decrypt_bytes(key: bytes, data: bytes, context: Optional[bytes]) -> bytes:
    """Open what encrypt_bytes returned.

    Raises cryptography.exceptions.InvalidTag when the key or context is not the
    one it was encrypted with, or the data was changed, and ValueError when the
    key has the wrong length or the data is too short to hold anything.
    """
    cipher = _cipher(key)
    if len(data) < NONCE_SIZE + TAG_SIZE:
        raise ValueError("The encrypted data is too short")
    # A view, so that a large ciphertext is not copied.
    return cipher.decrypt(data[:NONCE_SIZE], memoryview(data)[NONCE_SIZE:], context)
