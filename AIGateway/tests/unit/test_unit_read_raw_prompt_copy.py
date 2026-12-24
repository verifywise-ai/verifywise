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
    assert "verify_log_copy.py" in done.stderr


def _without(line, *names, of="row"):
    """The line without some fields of the row, or of the line around it."""
    row = json.loads(line["text"])
    where = row if of == "row" else line
    for name in names:
        del where[name]
    return {**line, "text": json.dumps(row)} if of == "row" else line


@pytest.mark.parametrize("change", [
    lambda line: _without(line, "content"),
    lambda line: _without(line, "key_fingerprint"),
    lambda line: _without(line, "organization_id"),
    lambda line: _without(line, "row_hash", of="line"),
    lambda line: {"id": 5, "row_hash": "0" * 64, "txt": line["text"]},
], ids=["content", "key_fingerprint", "organization_id", "row_hash", "text"])
def test_a_line_with_the_reference_that_lacks_a_field_is_damaged(copied, monkeypatch, change):
    good = _row(monkeypatch, 5, REF, KEY)
    copied.write_text(json.dumps(change(_row(monkeypatch, 5, REF, KEY))) + "\n")
    done = _run(copied, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, done.stdout) == (1, "")
    assert "not found" in done.stderr
    assert f"1 line in {json.dumps(str(copied))}" in done.stderr
    assert "holds the reference" in done.stderr
    _clean(done)

    with copied.open("a") as f:
        f.write(json.dumps(good) + "\n")
    done = _run(copied, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, json.loads(done.stdout)["id"]) == (0, 5)
    assert "1 line in" in done.stderr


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


def _file(folder, name, *lines):
    """A seal file. A line is a row, or bytes that are written as they are."""
    folder.mkdir(exist_ok=True)
    path = folder / name
    path.write_bytes(b"".join(
        line if isinstance(line, bytes) else (json.dumps(line, ensure_ascii=False) + "\n").encode() for line in lines))
    return path


def _changed_text(row):
    """The row with its outer line whole and its text no longer JSON."""
    return {**row, "text": row["text"].replace('"ref": "', '"ref" "')}


@pytest.mark.parametrize("damage", [
    lambda row: json.dumps(row).encode()[:-40],
    lambda row: b"\xff" + json.dumps(row).encode() + b"\n",
    lambda row: json.dumps(_changed_text(row)).encode() + b"\n",
], ids=["cut off", "no UTF-8", "text is no JSON"])
def test_a_damaged_line_that_holds_the_reference_is_reported(tmp_path, monkeypatch, damage):
    row = _row(monkeypatch, 5, REF, KEY)
    path = _file(tmp_path / "c", "seal-1.jsonl", b'{"id": 1, "te\n', damage(row))
    done = _run(path, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert (done.returncode, done.stdout) == (1, "")
    assert "not found" in done.stderr
    assert f'2 lines in "{path}"' in done.stderr
    assert "holds the reference" in done.stderr
    assert json.loads(row["text"])["content"][:20] not in done.stderr
    _clean(done)

    done = _run(path, uuid4(), RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert "may be in" in done.stderr
    assert "holds the reference" not in done.stderr


def test_a_later_row_that_opens_is_printed(tmp_path, monkeypatch):
    good = _row(monkeypatch, 5, REF, KEY)
    changed = _row(monkeypatch, 5, REF, KEY, content="AAAA")
    other = _row(monkeypatch, 5, REF, WRONG_KEY)
    cut = json.dumps(good).encode()[:-40]
    for n, first in enumerate((changed, other, cut)):
        folder = tmp_path / str(n)
        damaged = _file(folder, "seal-1.jsonl", first)
        _file(folder, "seal-2.jsonl", good)
        done = _run(folder, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert (done.returncode, json.loads(done.stdout)["messages"]) == (0, PAYLOAD["messages"])
        assert done.stderr == "" if first is not cut else f'1 line in "{damaged}"' in done.stderr
        _clean_errors(done)


def test_the_most_specific_problem_is_reported(tmp_path, monkeypatch):
    changed = _row(monkeypatch, 5, REF, KEY, content="AAAA")
    other = _row(monkeypatch, 5, REF, WRONG_KEY)
    for n, rows in enumerate(((changed, other), (other, changed))):
        done = _run(_file(tmp_path / str(n), "a.jsonl", *rows, b"cut"), REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert done.returncode == 1
        assert "does not open" in done.stderr
        assert "another key" not in done.stderr
        assert "1 line in" in done.stderr


@pytest.mark.skipif(os.name == "nt" or os.geteuid() == 0, reason="permissions do not stop this user")
def test_folders_and_files_that_cannot_be_read_are_reported(tmp_path, monkeypatch):
    copy = tmp_path / "copy"
    copy.mkdir()
    closed = copy / "org-7"
    inside = _file(closed, "seal-1.jsonl", _row(monkeypatch, 5, REF, KEY))
    single = _file(copy, "a.jsonl", _row(monkeypatch, 4, OLD_REF, KEY))
    closed.chmod(0)
    single.chmod(0)
    try:
        done = _run(copy, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert (done.returncode, done.stdout) == (1, "")
        for path in (closed, single):
            assert f'"{path}"' in done.stderr
        assert "not found" in done.stderr
        assert "may be in" in done.stderr

        done = _run(single, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert done.returncode == 1
        assert f'"{single}"' in done.stderr

        closed.chmod(0o700)
        done = _run(copy, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
        assert (done.returncode, json.loads(done.stdout)["id"]) == (0, 5)
        assert f'"{single}"' in done.stderr
        assert str(inside) not in done.stderr
    finally:
        closed.chmod(0o700)
        single.chmod(0o600)


def test_a_long_list_of_damaged_files_is_shortened(tmp_path):
    for n in range(25):
        _file(tmp_path / "c", f"seal-{n:02}.jsonl", b"cut")
    done = _run(tmp_path / "c", REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    assert "seal-19.jsonl" in done.stderr
    assert "seal-20.jsonl" not in done.stderr
    assert "5 more" in done.stderr


def test_characters_that_change_what_a_terminal_shows_are_escaped(tmp_path, monkeypatch):
    codes = [0x1B, *range(0x7F, 0xA0), 0x2028, 0x2029, 0x061C, 0x200E, 0x200F, *range(0x202A, 0x202F), *range(0x2066, 0x206A)]
    text = "a" + "b".join(map(chr, codes)) + "\\é日🙂\u00a0\u200d"
    monkeypatch.setattr(sys.modules[__name__], "PAYLOAD", {"messages": [{text: text}], "template_values": None})
    row = _row(monkeypatch, 5, REF, KEY, model=text, agent_run_id=text, requested_at=text)
    # A file name is printed too.
    folder = tmp_path / "x\u202ey\x1b"
    _file(folder, "a.jsonl", b"cut\n", row)
    done = _run(folder, REF, RAW_PROMPT_ENCRYPTION_KEY=KEY)
    shown = json.loads(done.stdout)
    assert shown["messages"] == [{text: text}]
    assert (shown["model"], shown["agent_run_id"], shown["requested_at"]) == (text,) * 3
    for code in codes:
        assert chr(code) not in done.stdout + done.stderr
        assert f"\\u{code:04x}" in done.stdout
    assert "é日🙂\u00a0\u200d" in done.stdout
    assert "x\\u202ey\\u001b" in done.stderr


def _clean_errors(done):
    for secret in (KEY, OLD_KEY, WRONG_KEY, "Margaret", "Traceback"):
        assert secret not in done.stderr
