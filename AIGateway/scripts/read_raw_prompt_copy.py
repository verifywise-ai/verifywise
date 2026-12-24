#!/usr/bin/env python3
"""Open one original prompt from a downloaded copy of the VerifyWise locked log bucket.

Usage: python3 read_raw_prompt_copy.py [--key-file <file>] <file or directory> <reference>

<file or directory>: a file gateway/raw_prompt/org-<id>/seal-<seq>.jsonl, or a
directory with such files, which are all searched.
<reference>: the prompt's reference (raw_prompt_ref in the metadata of its
request log rows).

The key is never an argument, where other users of the machine could see it. It
is read from the same variables as the AI Gateway's, RAW_PROMPT_ENCRYPTION_KEY
and RAW_PROMPT_PREVIOUS_KEYS (older keys, separated by commas), or from the
key file instead: one key per line.

It needs the Python package cryptography, but no VerifyWise code, settings or
database. Prints the prompt as JSON. Exit code 0 when it was opened, 1 when it
was not, 2 for wrong arguments.

A prompt that opens has not been changed since it was written. Its other
fields (time, endpoint, outcome) are not covered by that: check the copy with
verify_log_copy.py.
"""

import base64
import hashlib
import json
import os
import sys
import zlib
from datetime import datetime, timezone
from uuid import UUID

USAGE = "usage: read_raw_prompt_copy.py [--key-file <file>] <file or directory> <reference>"

# These have to stay as in src/services/raw_prompt_crypto.py.
KEY_SIZE = 32
NONCE_SIZE = 12
MAX_ENCODED_BYTES = 400000000

SHOWN = (
    "id", "ref", "organization_id", "requested_at", "source", "endpoint_id",
    "model", "virtual_key_id", "user_id", "agent_run_id", "guardrail_outcome",
    "incomplete",
)


class Problem(Exception):
    """Something the user is told. Never quotes a key, an argument or a prompt."""


def decode_keys(entries, source):
    keys = []
    for number, entry in enumerate(entries, start=1):
        if not entry.strip():
            continue
        try:
            key = base64.b64decode(entry.strip(), validate=True)
        except ValueError:
            key = b""
        if len(key) != KEY_SIZE:
            raise Problem("Key %d in %s is not 32 bytes in base64" % (number, source))
        keys.append(key)
    return keys


def read_keys(key_file):
    if key_file is not None:
        try:
            with open(key_file, encoding="utf-8") as f:
                keys = decode_keys(f.read().splitlines(), "the key file")
        except (OSError, ValueError):
            raise Problem("The key file cannot be read") from None
        if not keys:
            raise Problem("The key file holds no key")
        return keys
    keys = decode_keys([os.environ.get("RAW_PROMPT_ENCRYPTION_KEY", "")], "RAW_PROMPT_ENCRYPTION_KEY")
    keys += decode_keys(os.environ.get("RAW_PROMPT_PREVIOUS_KEYS", "").split(","), "RAW_PROMPT_PREVIOUS_KEYS")
    if not keys:
        raise Problem("No key: set RAW_PROMPT_ENCRYPTION_KEY or name a file with --key-file")
    return keys


def seal_files(path):
    if not os.path.isdir(path):
        return [path]
    return sorted(
        os.path.join(folder, name)
        for folder, _, names in os.walk(path)
        for name in names
        if name.endswith(".jsonl")
    )


def find_row(path, ref):
    """The row with this reference, or None. Lines that are something else, such
    as rows of another log or of another version, are passed over."""
    wanted = ref.encode("ascii")
    for name in seal_files(path):
        try:
            with open(name, "rb") as f:
                for line in f:
                    if wanted not in line:
                        continue
                    try:
                        row = json.loads(json.loads(line.decode("utf-8"))["text"])
                    except (ValueError, KeyError, TypeError, RecursionError):
                        continue
                    if isinstance(row, dict) and row.get("ref") == ref and "content" in row:
                        return row
        except OSError:
            raise Problem("The copy cannot be read") from None
    return None


def open_content(row, keys):
    """The prompt in a row. The same steps as open_sealed of the gateway."""
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    def fingerprint(key):
        return hashlib.sha256(b"raw-prompt-key" + key).hexdigest()[:16]

    key = next((k for k in keys if fingerprint(k) == row.get("key_fingerprint")), None)
    if key is None:
        raise Problem("This prompt was written with another key than the ones given")
    try:
        context = b"raw_prompt\x00" + row["organization_id"].to_bytes(8, "big") + UUID(row["ref"]).bytes
        data = base64.b64decode(row["content"], validate=True)
        packed = AESGCM(key).decrypt(data[:NONCE_SIZE], data[NONCE_SIZE:], context)
        unpacking = zlib.decompressobj()
        encoded = unpacking.decompress(packed, MAX_ENCODED_BYTES + 1)
        if len(encoded) > MAX_ENCODED_BYTES or not unpacking.eof:
            raise ValueError
        payload = json.loads(encoded.decode("utf-8", "surrogatepass"), parse_constant=str)
        if not isinstance(payload, dict):
            raise ValueError
        return payload
    except (InvalidTag, zlib.error, ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
        raise Problem("This prompt does not open: its row was changed or is damaged") from None


def readable_time(value):
    """The copy holds times as seconds since 1970."""
    try:
        return datetime.fromtimestamp(value, timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f UTC")
    except (TypeError, ValueError, OverflowError, OSError):
        return value


def parse_arguments(argv):
    """(key file or None, path, reference), or None when they are wrong."""
    args = list(argv)
    key_file = None
    if args and args[0] == "--key-file":
        if len(args) < 2:
            return None
        key_file = args[1]
        args = args[2:]
    if len(args) != 2 or args[0].startswith("-"):
        return None
    try:
        return key_file, args[0], str(UUID(args[1]))
    except ValueError:
        return None


def main(argv):
    arguments = parse_arguments(argv[1:])
    # Neither message repeats an argument: one of them may be a key.
    if arguments is None:
        print(USAGE, file=sys.stderr)
        return 2
    key_file, path, ref = arguments
    if not os.path.exists(path):
        print("The file or directory does not exist\n" + USAGE, file=sys.stderr)
        return 2
    try:
        import cryptography.hazmat.primitives.ciphers.aead  # noqa: F401
    except ImportError:
        print("This script needs the Python package cryptography: pip install cryptography", file=sys.stderr)
        return 1
    try:
        keys = read_keys(key_file)
        row = find_row(path, ref)
        if row is None:
            raise Problem("The prompt was not found in this copy")
        payload = open_content(row, keys)
    except Problem as problem:
        print(problem, file=sys.stderr)
        return 1
    shown = {name: row.get(name) for name in SHOWN}
    shown["requested_at"] = readable_time(shown["requested_at"])
    shown.update(messages=payload.get("messages"), template_values=payload.get("template_values"))
    # As UTF-8 whatever the terminal is set to. Half of a character, which has
    # no UTF-8, is written as \udXXX.
    text = json.dumps(shown, ensure_ascii=False, indent=2) + "\n"
    sys.stdout.buffer.write(text.encode("utf-8", "backslashreplace"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
