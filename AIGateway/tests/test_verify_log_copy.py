"""Tests for scripts/verify_log_copy.py (standalone check of the locked log copy).

Self-contained: builds a bucket copy in a temp dir with the same formulas the
exporter uses, then runs the script as a subprocess.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "verify_log_copy.py"
GENESIS = "0" * 64


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def jl(*values):
    return "".join(json.dumps(v, ensure_ascii=False) + "\n" for v in values)


def build_seals(root, org=1, log_type="spend", seals=3, removed_row=None, pruned_seq=None):
    """seals of 2 rows each; returns {seq: path}."""
    prev, after, paths = GENESIS, 0, {}
    for seq in range(1, seals + 1):
        ids = [after + 1, after + 2]
        rows, hashes = [], []
        for i in ids:
            text = json.dumps({"id": i, "model": "gpt-é", "created_at": 1.5})
            h = sha(text)
            hashes.append(h)
            if removed_row == i:
                rows.append({"id": i, "row_hash": h, "removed": True})
            else:
                rows.append({"id": i, "row_hash": h, "text": text})
        batch = sha(",".join(hashes))
        last = "1797680180.%06d" % seq
        s_hash = sha("|".join([prev, str(org), log_type, str(seq), str(after), str(ids[-1]), "2", last, batch]))
        seal = {
            "organization_id": org, "log_type": log_type, "seq": seq, "after_id": after,
            "through_id": ids[-1], "row_count": 2, "first_created_at": last,
            "last_created_at": last, "batch_hash": batch, "prev_seal_hash": prev,
            "seal_hash": s_hash, "hash_version": 1,
        }
        if pruned_seq == seq:
            seal["rows_pruned"] = True
            rows = []
        p = root / "gateway" / log_type / ("org-%d" % org) / ("seal-%010d.jsonl" % seq)
        write(p, jl({"seal": seal}, *rows))
        paths[seq] = p
        prev, after = s_hash, ids[-1]
    return paths


def entry_line(entry_id, prev):
    text = json.dumps({"id": str(entry_id), "prev_hash": prev, "d": "é"}, sort_keys=True, separators=(",", ":"))
    h = sha(text)
    return {"id": entry_id, "text": text, "entry_hash": h, "prev_hash": prev}, h


def build_ledger(root, org=1, ids=(2, 5, 9), first_prev=GENESIS, name=None):
    prev, lines = first_prev, []
    for i in ids:
        line, prev = entry_line(i, prev)
        lines.append(line)
    p = root / "ledger" / ("org-%d" % org) / (name or "entries-%010d-%010d.jsonl" % (ids[0], ids[-1]))
    write(p, jl(*lines))
    return p, lines


def build_manifest(root, ranges):
    files = []
    for p in sorted(root.rglob("*")):
        rel = p.relative_to(root).as_posix()
        if p.is_file() and not rel.startswith("runs/"):
            b = p.read_bytes()
            files.append({"path": rel, "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b)})
    m = {"version": 1, "createdAt": "2026-12-19T02:30:05.123Z", "files": files, "ranges": ranges}
    write(root / "runs" / "20261219T023005Z" / "manifest.json", json.dumps(m, indent=2) + "\n")


def run(root):
    r = subprocess.run([sys.executable, str(SCRIPT), str(root)], capture_output=True, text=True)
    return r.returncode, r.stdout


def full_copy(root):
    build_seals(root)
    build_ledger(root)
    build_manifest(root, [
        {"organizationId": 1, "logType": "spend", "from": 1, "through": 3, "rowsPruned": 0},
        {"organizationId": 1, "logType": "audit_ledger", "from": 1, "through": 9, "rowsPruned": 0},
    ])


@pytest.fixture
def root(tmp_path):
    return tmp_path / "bucket"


def test_intact_copy_passes(root):
    full_copy(root)
    code, out = run(root)
    assert code == 0, out
    assert "OK" in out


def test_edited_row_text_is_reported(root):
    full_copy(root)
    p = root / "gateway/spend/org-1/seal-0000000002.jsonl"
    p.write_text(p.read_text().replace("gpt-", "gpt+", 1), encoding="utf-8")
    code, out = run(root)
    assert code == 1
    assert "gateway/spend/org-1/seal-0000000002.jsonl: row 3 text does not match its hash" in out


def test_missing_seal_is_reported(root):
    full_copy(root)
    (root / "gateway/spend/org-1/seal-0000000002.jsonl").unlink()
    code, out = run(root)
    assert code == 1
    assert "seal 2 missing" in out


def test_removed_row_line_still_verifies(root):
    build_seals(root, removed_row=3)
    build_manifest(root, [])
    code, out = run(root)
    assert code == 0, out


def test_broken_prev_link_is_reported(root):
    paths = build_seals(root)
    lines = paths[2].read_text().split("\n")
    seal = json.loads(lines[0])
    seal["seal"]["prev_seal_hash"] = "1" * 64
    lines[0] = json.dumps(seal)
    paths[2].write_text("\n".join(lines))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "seal 2 does not link to seal 1" in out


def test_ledger_entry_edited_is_reported(root):
    full_copy(root)
    p = next((root / "ledger/org-1").glob("entries-*"))
    lines = [json.loads(x) for x in p.read_text().splitlines()]
    lines[0]["text"] = lines[0]["text"].replace('"d"', '"e"')
    p.write_text(jl(*lines))
    code, out = run(root)
    assert code == 1
    assert "text does not match its hash" in out


def test_ledger_chain_break_is_reported_but_id_gaps_are_not(root):
    build_ledger(root, ids=(2, 5, 9))
    build_manifest(root, [])
    assert run(root)[0] == 0  # gaps 2 -> 5 -> 9 are normal
    p, lines = build_ledger(root, ids=(2, 5, 9))
    lines[1]["prev_hash"] = "2" * 64
    p.write_text(jl(*lines))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "entry 5 does not link to the entry before it (2)" in out


def test_ledger_first_entry_after_checkpoint_links_to_anchor(root):
    anchor = "a" * 64
    build_ledger(root, ids=(41, 44), first_prev=anchor)
    write(root / "ledger/org-1/checkpoint-0000000040.json", jl({
        "id": 3, "organization_id": 1, "pruned_through_id": 40, "anchor_hash": anchor,
        "cutoff": "2025-11-19T13:36:42.000Z", "rows_deleted": 2, "created_at": "2026-12-19T13:36:42.000Z"}))
    build_manifest(root, [{"organizationId": 1, "logType": "audit_ledger", "from": 1, "through": 44, "rowsPruned": 2}])
    code, out = run(root)
    assert code == 0, out


def test_ledger_without_checkpoint_must_start_at_genesis(root):
    build_ledger(root, ids=(41, 44), first_prev="a" * 64)
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "entry 41 does not start from the genesis value or a checkpoint" in out


def test_range_ending_on_checkpoint_without_entries_file(root):
    write(root / "ledger/org-1/checkpoint-0000000040.json", jl({
        "id": 3, "organization_id": 1, "pruned_through_id": 40, "anchor_hash": "a" * 64,
        "cutoff": "x", "rows_deleted": 2, "created_at": "x"}))
    build_manifest(root, [{"organizationId": 1, "logType": "audit_ledger", "from": 1, "through": 40, "rowsPruned": 2}])
    code, out = run(root)
    assert code == 0, out


def test_overlapping_ledger_files_are_deduped_and_differences_reported(root):
    p, lines = build_ledger(root, ids=(2, 5, 9))
    # a later run exports 2..12 (overlaps)
    prev, more = GENESIS, []
    for i in (2, 5, 9, 12):
        line, prev = entry_line(i, prev)
        more.append(line)
    write(root / "ledger/org-1/entries-0000000002-0000000012.jsonl", jl(*more))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 0, out
    # now a differing duplicate of id 5
    more[1] = dict(more[1], entry_hash="3" * 64)
    write(root / "ledger/org-1/entries-0000000002-0000000012.jsonl", jl(*more))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "entry 5 differs from the same entry in another file" in out


def test_manifest_sha_mismatch_is_reported(root):
    full_copy(root)
    p = root / "gateway/spend/org-1/seal-0000000003.jsonl"
    p.write_text(p.read_text() + "\n")  # harmless blank line, bytes differ
    code, out = run(root)
    assert code == 1
    assert "gateway/spend/org-1/seal-0000000003.jsonl: does not match the sha256 or size" in out


def test_manifest_file_missing_is_reported(root):
    full_copy(root)
    (root / "ledger/org-1").joinpath("entries-0000000002-0000000009.jsonl").unlink()
    code, out = run(root)
    assert code == 1
    assert "listed in runs/20261219T023005Z/manifest.json but missing" in out


def test_rows_pruned_seal_is_reported_not_a_crash(root):
    build_seals(root, pruned_seq=2)
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "seal 2: rows were deleted before the copy was made" in out
    assert "Traceback" not in out


def test_garbage_file_does_not_crash(root):
    full_copy(root)
    write(root / "gateway/spend/org-1/seal-0000000004.jsonl", "not json\n")
    code, out = run(root)
    assert code == 1
    assert "Traceback" not in out


def test_usage_error(tmp_path):
    r = subprocess.run([sys.executable, str(SCRIPT)], capture_output=True, text=True)
    assert r.returncode == 2


def test_relabelled_gateway_row_is_reported(root):
    paths = build_seals(root)
    lines = [json.loads(x) for x in paths[1].read_text().splitlines()]
    lines[1]["id"] = 2  # row 1 now claims id 2; text and hash untouched
    paths[1].write_text(jl(*lines))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "row 2 id does not match its text" in out


def test_relabelled_ledger_entry_is_reported(root):
    p, lines = build_ledger(root, ids=(2, 5, 9))
    lines[1]["id"] = 6
    p.write_text(jl(*lines))
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "entry 6 id does not match its text" in out


def test_seal_in_wrong_directory_is_reported(root):
    build_seals(root, org=1)
    moved = root / "gateway/spend/org-2"
    moved.mkdir(parents=True)
    (root / "gateway/spend/org-1/seal-0000000001.jsonl").rename(moved / "seal-0000000001.jsonl")
    build_manifest(root, [])
    code, out = run(root)
    assert code == 1
    assert "gateway/spend/org-2/seal-0000000001.jsonl: seal does not match its file name" in out
    wrong_type = root / "gateway/guardrail/org-1"
    wrong_type.mkdir(parents=True)
    (root / "gateway/spend/org-1/seal-0000000002.jsonl").rename(wrong_type / "seal-0000000002.jsonl")
    code, out = run(root)
    assert code == 1
    assert "gateway/guardrail/org-1/seal-0000000002.jsonl: seal does not match its file name" in out
