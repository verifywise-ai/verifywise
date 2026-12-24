#!/usr/bin/env python3
"""Check a downloaded copy of the VerifyWise locked log bucket.

Usage: python3 verify_log_copy.py <downloaded bucket directory>

Standard library only. It needs no VerifyWise code and no database. It checks:

* every file listed in a run manifest exists and matches its sha256 and size;
* gateway seal files (gateway/<type>/org-<id>/seal-<seq>.jsonl): every row text
  hashes to its row hash, the batch hash and seal hash recompute, seals link by
  their previous hash and none is missing;
* audit ledger files (ledger/org-<id>/): every entry text hashes to its entry
  hash and the chain of previous hashes is unbroken (ledger ids are shared by
  all organizations, so gaps in ids are normal and are not reported).

One line per problem is printed, then a summary line. Exit code 0 only when
no problem was found.
"""

import hashlib
import json
import os
import re
import sys

GENESIS = "0" * 64
LOG_TYPES = ("spend", "guardrail", "agent_control", "raw_prompt")

SEAL_RE = re.compile(r"^seal-(\d+)\.jsonl$")
ENTRIES_RE = re.compile(r"^entries-(\d+)-(\d+)\.jsonl$")
CHECKPOINT_RE = re.compile(r"^checkpoint-(\d+)\.json$")


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def sha256_file(path):
    h = hashlib.sha256()
    size = 0
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def read_lines(path):
    """Return (list of parsed JSON values, list of (line number, error))."""
    values, errors = [], []
    with open(path, "rb") as f:
        raw = f.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return [], [(0, "is not valid UTF-8")]
    for number, line in enumerate(text.split("\n"), start=1):
        if not line.strip():
            continue
        try:
            values.append((number, json.loads(line)))
        except ValueError:
            errors.append((number, "line is not valid JSON"))
    return values, errors


class Report:
    def __init__(self):
        self.problems = []
        self.checked = 0

    def add(self, where, message):
        self.problems.append("%s: %s" % (where, message) if where else message)


def seal_hash(prev, org, log_type, seq, after, through, count, last_created, batch):
    return sha256_text(
        "|".join(
            [
                prev,
                str(org),
                log_type,
                str(seq),
                str(after),
                str(through),
                str(count),
                last_created,
                batch,
            ]
        )
    )


def is_hex64(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def verify_seal_file(root, rel, org, log_type, seq, report):
    """Verify one seal file. Returns the seal dict when it could be read."""
    lines, errors = read_lines(os.path.join(root, rel))
    for number, message in errors:
        report.add(rel, "line %d: %s" % (number, message) if number else message)
    if not lines or not isinstance(lines[0][1], dict) or not isinstance(
        lines[0][1].get("seal"), dict
    ):
        report.add(rel, "first line is not a seal")
        return None
    seal = lines[0][1]["seal"]
    required = (
        "organization_id",
        "log_type",
        "seq",
        "after_id",
        "through_id",
        "row_count",
        "last_created_at",
        "batch_hash",
        "prev_seal_hash",
        "seal_hash",
    )
    missing = [k for k in required if k not in seal]
    if missing:
        report.add(rel, "seal is missing %s" % ", ".join(missing))
        return None
    if (
        seal["organization_id"] != org
        or seal["log_type"] != log_type
        or seal["seq"] != seq
    ):
        report.add(rel, "seal does not match its file name, organization and log type")

    pruned = seal.get("rows_pruned") is True
    row_hashes = []
    previous_id = None
    row_lines = 0
    for number, row in lines[1:]:
        if not isinstance(row, dict) or not is_int(row.get("id")):
            report.add(rel, "line %d is not a row" % number)
            continue
        row_lines += 1
        row_id = row["id"]
        if previous_id is not None and row_id <= previous_id:
            report.add(rel, "row %d is out of order" % row_id)
        previous_id = row_id
        if is_int(seal["after_id"]) and is_int(seal["through_id"]):
            if not (seal["after_id"] < row_id <= seal["through_id"]):
                report.add(rel, "row %d is outside the seal range" % row_id)
        row_hash = row.get("row_hash")
        if not is_hex64(row_hash):
            report.add(rel, "row %d has no valid row hash" % row_id)
            continue
        if row.get("removed") is True:
            pass
        elif isinstance(row.get("text"), str):
            if sha256_text(row["text"]) != row_hash:
                report.add(rel, "row %d text does not match its hash" % row_id)
            else:
                # The row text carries the row's id (a number) and, where the
                # table has one, its organization: they must match the line
                # and the seal, or the line has been relabelled.
                try:
                    inner = json.loads(row["text"])
                except ValueError:
                    inner = None
                if not isinstance(inner, dict) or inner.get("id") != row_id:
                    report.add(rel, "row %d id does not match its text" % row_id)
                elif "organization_id" in inner and inner["organization_id"] != org:
                    report.add(rel, "row %d belongs to another organization" % row_id)
        else:
            report.add(rel, "row %d has neither text nor a removal mark" % row_id)
        row_hashes.append(row_hash)

    if pruned:
        report.add(
            rel,
            "seal %d: rows were deleted before the copy was made" % seq,
        )
    else:
        if row_lines != seal["row_count"]:
            report.add(
                rel,
                "seal has %s rows but the file has %d" % (seal["row_count"], row_lines),
            )
        if sha256_text(",".join(row_hashes)) != seal["batch_hash"]:
            report.add(rel, "batch hash does not match the rows")

    try:
        expected = seal_hash(
            seal["prev_seal_hash"],
            seal["organization_id"],
            seal["log_type"],
            seal["seq"],
            seal["after_id"],
            seal["through_id"],
            seal["row_count"],
            seal["last_created_at"],
            seal["batch_hash"],
        )
    except (TypeError, ValueError):
        report.add(rel, "seal values are not valid")
        return seal
    if expected != seal["seal_hash"]:
        report.add(rel, "seal hash does not match the seal")
    return seal


def verify_gateway(root, report):
    """Returns {(org, type): set of seq present}."""
    present = {}
    base = os.path.join(root, "gateway")
    if not os.path.isdir(base):
        return present
    for log_type in sorted(os.listdir(base)):
        type_dir = os.path.join(base, log_type)
        if log_type not in LOG_TYPES or not os.path.isdir(type_dir):
            continue
        for org_name in sorted(os.listdir(type_dir)):
            m = re.fullmatch(r"org-(\d+)", org_name)
            org_dir = os.path.join(type_dir, org_name)
            if not m or not os.path.isdir(org_dir):
                continue
            org = int(m.group(1))
            seals = {}
            for name in sorted(os.listdir(org_dir)):
                sm = SEAL_RE.match(name)
                if not sm:
                    continue
                seq = int(sm.group(1))
                rel = "gateway/%s/%s/%s" % (log_type, org_name, name)
                report.checked += 1
                seals[seq] = verify_seal_file(root, rel, org, log_type, seq, report)
            present[(org, log_type)] = set(seals)
            where = "gateway/%s/%s" % (log_type, org_name)
            previous = None
            for seq in range(1, (max(seals) if seals else 0) + 1):
                seal = seals.get(seq)
                if seq not in seals:
                    report.add(where, "seal %d missing" % seq)
                    previous = None
                    continue
                rel = "%s/seal-%010d.jsonl" % (where, seq)
                if seal is not None and "seal_hash" in seal:
                    if seq == 1:
                        if seal.get("prev_seal_hash") != GENESIS:
                            report.add(rel, "first seal does not start from the genesis value")
                        if seal.get("after_id") != 0:
                            report.add(rel, "first seal does not start at row 0")
                    elif previous is not None:
                        if seal.get("prev_seal_hash") != previous.get("seal_hash"):
                            report.add(
                                rel,
                                "seal %d does not link to seal %d" % (seq, seq - 1),
                            )
                        if seal.get("after_id") != previous.get("through_id"):
                            report.add(
                                rel,
                                "seal %d does not continue where seal %d ended" % (seq, seq - 1),
                            )
                previous = seal if seal is not None and "seal_hash" in seal else None
    return present


def verify_ledger(root, report):
    """Returns {org: (set of entry ids, set of checkpoint pruned_through ids)}."""
    found = {}
    base = os.path.join(root, "ledger")
    if not os.path.isdir(base):
        return found
    for org_name in sorted(os.listdir(base)):
        m = re.fullmatch(r"org-(\d+)", org_name)
        org_dir = os.path.join(base, org_name)
        if not m or not os.path.isdir(org_dir):
            continue
        entries = {}  # id -> parsed line
        checkpoints = {}  # pruned_through_id -> record
        for name in sorted(os.listdir(org_dir)):
            rel = "ledger/%s/%s" % (org_name, name)
            if CHECKPOINT_RE.match(name):
                report.checked += 1
                lines, errors = read_lines(os.path.join(root, rel))
                for number, message in errors:
                    report.add(rel, message)
                if len(lines) != 1 or not isinstance(lines[0][1], dict):
                    report.add(rel, "is not a checkpoint")
                    continue
                cp = lines[0][1]
                if not is_int(cp.get("pruned_through_id")) or not is_hex64(
                    cp.get("anchor_hash")
                ):
                    report.add(rel, "checkpoint has no valid pruned_through_id and anchor_hash")
                    continue
                previous = checkpoints.get(cp["pruned_through_id"])
                if previous is None or cp.get("id", 0) > previous.get("id", 0):
                    checkpoints[cp["pruned_through_id"]] = cp
            elif ENTRIES_RE.match(name):
                report.checked += 1
                lines, errors = read_lines(os.path.join(root, rel))
                for number, message in errors:
                    report.add(rel, "line %d: %s" % (number, message) if number else message)
                for number, entry in lines:
                    if (
                        not isinstance(entry, dict)
                        or not is_int(entry.get("id"))
                        or not isinstance(entry.get("text"), str)
                        or not is_hex64(entry.get("entry_hash"))
                        or not is_hex64(entry.get("prev_hash"))
                    ):
                        report.add(rel, "line %d is not a ledger entry" % number)
                        continue
                    existing = entries.get(entry["id"])
                    if existing is not None:
                        if existing != entry:
                            report.add(
                                rel,
                                "entry %d differs from the same entry in another file"
                                % entry["id"],
                            )
                        continue
                    entries[entry["id"]] = entry
                    if sha256_text(entry["text"]) != entry["entry_hash"]:
                        report.add(rel, "entry %d text does not match its hash" % entry["id"])
                    else:
                        try:
                            inner = json.loads(entry["text"])
                        except ValueError:
                            inner = None
                        if not isinstance(inner, dict) or inner.get("prev_hash") != entry["prev_hash"]:
                            report.add(
                                rel,
                                "entry %d previous hash does not match its text" % entry["id"],
                            )
                        elif inner.get("id") != str(entry["id"]):
                            report.add(
                                rel,
                                "entry %d id does not match its text" % entry["id"],
                            )
        anchors = {cp["anchor_hash"] for cp in checkpoints.values()}
        previous = None
        where = "ledger/%s" % org_name
        for entry_id in sorted(entries):
            entry = entries[entry_id]
            if previous is None:
                if entry["prev_hash"] != GENESIS and entry["prev_hash"] not in anchors:
                    report.add(
                        where,
                        "entry %d does not start from the genesis value or a checkpoint" % entry_id,
                    )
            elif entry["prev_hash"] != previous["entry_hash"]:
                # Entries between a checkpoint's range and the next entry were
                # deleted by retention before the copy; the next entry then
                # links to the checkpoint's anchor.
                ok = any(
                    previous["id"] <= pruned < entry_id and cp["anchor_hash"] == entry["prev_hash"]
                    for pruned, cp in checkpoints.items()
                )
                if not ok:
                    report.add(
                        where,
                        "entry %d does not link to the entry before it (%d)"
                        % (entry_id, previous["id"]),
                    )
            previous = entry
        found[int(m.group(1))] = (set(entries), set(checkpoints))
    return found


def verify_manifests(root, gateway, ledger, report):
    runs = os.path.join(root, "runs")
    manifests = []
    if os.path.isdir(runs):
        for run in sorted(os.listdir(runs)):
            path = os.path.join(runs, run, "manifest.json")
            if os.path.isfile(path):
                manifests.append(("runs/%s/manifest.json" % run, path))
    if not manifests:
        report.add("", "no run manifest found under runs/")
        return
    for rel, path in manifests:
        report.checked += 1
        try:
            with open(path, "rb") as f:
                manifest = json.loads(f.read().decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            report.add(rel, "manifest is not valid JSON")
            continue
        if not isinstance(manifest, dict) or manifest.get("version") != 1:
            report.add(rel, "manifest is not a version 1 manifest")
            continue
        for item in manifest.get("files") or []:
            fpath = item.get("path") if isinstance(item, dict) else None
            if not isinstance(fpath, str):
                report.add(rel, "manifest lists a file without a path")
                continue
            full = os.path.normpath(os.path.join(root, fpath))
            if not full.startswith(os.path.normpath(root) + os.sep) or not os.path.isfile(full):
                report.add(fpath, "listed in %s but missing" % rel)
                continue
            digest, size = sha256_file(full)
            if digest != item.get("sha256") or size != item.get("bytes"):
                report.add(fpath, "does not match the sha256 or size in %s" % rel)
        for rng in manifest.get("ranges") or []:
            if not isinstance(rng, dict) or not is_int(rng.get("from")) or not is_int(
                rng.get("through")
            ):
                report.add(rel, "manifest has an invalid range")
                continue
            org, log_type = rng.get("organizationId"), rng.get("logType")
            if rng["through"] < rng["from"]:
                continue
            if log_type in LOG_TYPES:
                have = gateway.get((org, log_type), set())
                for seq in range(rng["from"], rng["through"] + 1):
                    if seq not in have:
                        report.add(
                            "gateway/%s/org-%s" % (log_type, org),
                            "seal %d missing (listed in %s)" % (seq, rel),
                        )
                        if seq - rng["from"] > 100000:
                            break
            elif log_type == "audit_ledger":
                ids, pruned = ledger.get(org, (set(), set()))
                if rng["through"] not in ids and rng["through"] not in pruned:
                    report.add(
                        "ledger/org-%s" % org,
                        "entry %d missing (end of a range in %s)" % (rng["through"], rel),
                    )


def verify(root):
    report = Report()
    gateway = verify_gateway(root, report)
    ledger = verify_ledger(root, report)
    verify_manifests(root, gateway, ledger, report)
    return report


def main(argv):
    if len(argv) != 2 or not os.path.isdir(argv[1]):
        print("usage: verify_log_copy.py <downloaded bucket directory>", file=sys.stderr)
        return 2
    report = verify(os.path.abspath(argv[1]))
    for line in sorted(report.problems):
        print(line)
    if report.problems:
        print("FAILED: %d problems found in %d files checked" % (len(report.problems), report.checked))
        return 1
    print("OK: %d files checked, no problems found" % report.checked)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
