import { createHash } from "crypto";
import { computeEntryHash, entryHashText } from "../../../utils/auditLedger.utils";
import {
  advanceProgress,
  ledgerCheckpointObjectName,
  ledgerEntriesObjectName,
  manifestObjectName,
  failureMessage,
  sealObjectName,
  shortError,
} from "../format";

describe("advanceProgress", () => {
  it("follows contiguous ranges from the stored value", () => {
    expect(
      advanceProgress(7, [
        { from: 8, through: 10 },
        { from: 11, through: 12 },
      ]),
    ).toBe(12);
  });

  it("does not move across a gap", () => {
    expect(advanceProgress(7, [{ from: 9, through: 10 }])).toBe(7);
  });

  it("stays at 0 with nothing to apply", () => {
    expect(advanceProgress(0, [])).toBe(0);
  });

  it("accepts ranges out of order and ignores empty and already copied ones", () => {
    expect(
      advanceProgress(7, [
        { from: 11, through: 12 },
        { from: 8, through: 7 },
        { from: 3, through: 5 },
        { from: 8, through: 10 },
      ]),
    ).toBe(12);
  });
});

describe("object names", () => {
  it("pads seal sequence numbers to 10 digits", () => {
    expect(sealObjectName("spend", 12, 7)).toBe("gateway/spend/org-12/seal-0000000007.jsonl");
  });

  it("pads ledger ids to 10 digits", () => {
    expect(ledgerEntriesObjectName(3, 41, 1200)).toBe(
      "ledger/org-3/entries-0000000041-0000001200.jsonl",
    );
    expect(ledgerCheckpointObjectName(3, 40)).toBe("ledger/org-3/checkpoint-0000000040.json");
  });

  it("names a run's manifest by its UTC time", () => {
    expect(manifestObjectName(new Date("2026-12-19T02:30:05.123Z"))).toBe(
      "runs/20261219T023005Z/manifest.json",
    );
  });
});

describe("entryHashText", () => {
  it("is the exact text computeEntryHash hashes", () => {
    const payload = {
      id: 5,
      entry_type: "event_log",
      user_id: null,
      occurred_at: "2026-12-19T05:16:27.123Z",
      event_type: "Create",
      entity_type: null,
      entity_id: null,
      action: null,
      field_name: null,
      old_value: null,
      new_value: null,
      description: "Créé le modèle",
      prev_hash: "0".repeat(64),
    };
    const text = entryHashText(payload);
    expect(createHash("sha256").update(text, "utf8").digest("hex")).toBe(computeEntryHash(payload));
    expect(text.startsWith('{"action":null,')).toBe(true);
    expect(text).toContain('"description":"Créé le modèle"');
  });
});

describe("error messages", () => {
  it("names the error class or code, never its text", () => {
    const err = Object.assign(new Error("connect ECONNREFUSED postgres://u:p@db:5432/x"), {
      name: "SequelizeConnectionRefusedError",
    });
    expect(shortError("export failed", err)).toBe("export failed: SequelizeConnectionRefusedError");
    const coded = Object.assign(new Error("boom at /var/data"), { code: "ENOSPC" });
    expect(shortError("export failed", coded)).toBe("export failed: Error ENOSPC");
  });

  it("records only the fixed text of a known step", () => {
    expect(failureMessage("export")).toBe("Export from the database failed");
    expect(failureMessage("upload")).toBe("Upload to the bucket failed");
    expect(failureMessage("verify_upload")).toBe("Checking the uploaded files failed");
    expect(failureMessage("record")).toBe("Recording the copy failed");
    expect(failureMessage("upload to gs://secret-bucket/x failed")).toBe("The copy failed");
    expect(failureMessage("toString")).toBe("The copy failed");
    expect(failureMessage("")).toBe("The copy failed");
  });
});
