"""scripts/read_raw_prompt_copy.py: one original prompt from a downloaded locked copy."""

import base64
import json
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import pytest

from config import settings
from services import raw_prompt_crypto as crypto

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "read_raw_prompt_copy.py"
KEY = base64.b64encode(bytes(range(32))).decode()
OLD_KEY = base64.b64encode(bytes(range(60, 92))).decode()
WRONG_KEY = base64.b64encode(bytes(range(100, 132))).decode()
ORG = 7
REF = UUID("6f1d3b0a-9c52-4f0e-8a57-0d5f3c1b2a44")
OLD_REF = UUID("6f1d3b0a-9c52-4f0e-8a57-0d5f3c1b2a45")
SECRET = "the words of Margaret Holloway 🙂"
PAYLOAD = {
    "messages": [{"role": "user", "content": SECRET}, {"omitted": {"type": "image/png", "size": 12, "sha256": "ab"}}],
    "template_values": {"who": "Ada"},
}


def _row(monkeypatch, row_id, ref, key, **values):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", key)
    content, fingerprint = crypto.seal(ORG, ref, PAYLOAD)
    row = {
        "id": row_id, "organization_id": ORG, "ref": str(ref), "source": "api", "endpoint_id": 4, "model": "m",
        "virtual_key_id": 5, "user_id": None, "agent_run_id": None, "guardrail_outcome": "blocked",
        "incomplete": True, "key_fingerprint": fingerprint, "content": content,
        "requested_at": 1798108200.25, "created_at": 1798108201.5, **values,
    }
    return {"id": row_id, "row_hash": "0" * 64, "text": json.dumps(row)}


@pytest.fixture
def copied(tmp_path, monkeypatch):
    """A seal file as the export writes it, and more that is no prompt."""
    lines = [
        {"seal": {"organization_id": ORG, "log_type": "raw_prompt", "seq": 1}},
        {"id": 1, "row_hash": "0" * 64, "removed": True},
        # A row of another log that names the original.
        {"id": 2, "row_hash": "0" * 64, "text": json.dumps({"id": 2, "metadata": {"raw_prompt_ref": str(REF)}})},
        {"id": 3, "text": "older version " + str(REF)},
        ["not a row"],
        _row(monkeypatch, 4, OLD_REF, OLD_KEY),
        _row(monkeypatch, 5, REF, KEY),
    ]
    path = tmp_path / "gateway" / "raw_prompt" / f"org-{ORG}" / "seal-0000000001.jsonl"
    path.parent.mkdir(parents=True)
    path.write_text("".join(json.dumps(line) + "\n" for line in lines), encoding="utf-8")
    return path


def _run(*args, **env):
    """The script, with none of the gateway's settings and in another folder."""
    base = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "SYSTEMROOT")}
    return subprocess.run(
        [sys.executable, str(SCRIPT), *map(str, args)], cwd="/", env={**base, "LC_ALL": "C", **env},
        capture_output=True, encoding="utf-8",
    )


def _clean(done):
    for text in (done.stdout, done.stderr):
        for secret in (KEY, OLD_KEY, WRONG_KEY, "Margaret", "Traceback"):
            assert secret not in text


def test_a_prompt_is_opened_by_its_reference(copied):
    done = _run(copied, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, done.stderr) == (0, "")
    assert json.loads(done.stdout) == {
        "id": 5, "ref": str(REF), "organization_id": ORG, "requested_at": "2026-12-24 10:30:00.250000 UTC",
        "source": "api", "endpoint_id": 4, "model": "m", "virtual_key_id": 5, "user_id": None, "agent_run_id": None,
        "guardrail_outcome": "blocked", "incomplete": True, **PAYLOAD,
    }
    assert SECRET in done.stdout


def test_a_downloaded_folder_is_searched(copied, tmp_path):
    (copied.parent / "seal-0000000000.jsonl").write_bytes(b"\xff not a seal\n")
    done = _run(tmp_path, str(REF).upper(), RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, json.loads(done.stdout)["id"]) == (0, 5)


def test_previous_keys_and_a_key_file_open_older_prompts(copied, tmp_path):
    env = {"RAW_PROMPT_ENCRYPTION_KEY": KEY, "RAW_PROMPT_PREVIOUS_KEYS": f"{WRONG_KEY}, {OLD_KEY}"}
    assert json.loads(_run(copied, OLD_REF, **env).stdout)["messages"] == PAYLOAD["messages"]

    keys = tmp_path / "keys.txt"
    keys.write_text(f"{KEY}\n\n{OLD_KEY}\n")
    for ref in (REF, OLD_REF):
        done = _run("--key-file", keys, copied, ref)
        assert (done.returncode, json.loads(done.stdout)["ref"]) == (0, str(ref))


@pytest.mark.parametrize("env, says", [
    ({"RAW_PROMPT_ENCRYPTION_KEY": WRONG_KEY}, "written with another key"),
    ({"RAW_PROMPT_ENCRYPTION_KEY": KEY[:-4]}, "not 32 bytes in base64"),
    ({}, "RAW_PROMPT_ENCRYPTION_KEY"),
])
def test_a_wrong_or_missing_key_is_said_clearly(copied, env, says):
    done = _run(copied, REF, **env)
    assert (done.returncode, done.stdout) == (1, "")
    assert says in done.stderr
    _clean(done)


def test_a_changed_row_does_not_open(copied, monkeypatch):
    for change in ({"organization_id": 8}, {"content": "AAAA"}, {"content": None}, {"organization_id": "x"}):
        copied.write_text(json.dumps(_row(monkeypatch, 5, REF, KEY, **change)) + "\n")
        done = _run(copied, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert (done.returncode, done.stdout) == (1, "")
        assert "does not open" in done.stderr
        _clean(done)


def test_a_prompt_that_is_not_in_the_file_is_no_other_error(copied):
    done = _run(copied, uuid4(), RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, done.stdout) == (1, "")
    assert "not found" in done.stderr


def test_a_key_given_as_an_argument_is_refused_and_not_repeated(copied):
    for args in ((copied, REF, KEY), (copied, KEY), ("--key", KEY, copied, REF), (f"--key-file={KEY}", copied, REF), (KEY, REF)):
        done = _run(*args, RAW_PROMPT_ENCRYPTION_KEY=OLD_KEY)
        assert done.returncode in (1, 2)
        assert done.stdout == ""
        _clean(done)


def test_a_missing_library_is_named(copied, tmp_path):
    (tmp_path / "cryptography").mkdir()
    (tmp_path / "cryptography" / "__init__.py").write_text("raise ImportError('none')")
    done = _run(copied, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY, PYTHONPATH=str(tmp_path))
    assert done.returncode == 1
    assert "pip install cryptography" in done.stderr
    _clean(done)
