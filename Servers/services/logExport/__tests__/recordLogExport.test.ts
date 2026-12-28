/**
 * Record step of the locked copy, against a mocked database: what it writes
 * for a manifest that does or does not continue the stored progress.
 */
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { recordLogExport } from "../recordLogExport.service";

const query = sequelize.query as unknown as jest.Mock;
const transaction = sequelize.transaction as unknown as jest.Mock;

let dir: string;
beforeEach(() => {
  jest.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), "vw-record-unit-"));
  transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({}));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Records one spend range for organization 1 whose stored progress is `stored`. */
async function record(stored: number, range: { from: number; through: number }) {
  query.mockImplementation(async (sql: string) =>
    sql.includes("FOR UPDATE") ? [{ exported_through: stored }] : undefined,
  );
  const manifestPath = join(dir, "manifest.json");
  writeFileSync(
    manifestPath,
    JSON.stringify({
      version: 1,
      createdAt: "2026-12-19T02:30:00.000Z",
      files: [],
      ranges: [{ organizationId: 1, logType: "spend", rowsPruned: 0, ...range }],
    }),
  );
  await recordLogExport({ manifestPath });
  const upsert = query.mock.calls.find(([sql]) => sql.includes("INSERT INTO"));
  return upsert![1].replacements;
}

describe("recordLogExport", () => {
  it("stores an out-of-step range as an error and moves nothing", async () => {
    const r = await record(5, { from: 8, through: 10 });
    expect(r).toMatchObject({ next: 5, outOfStep: true, rowsPruned: 0 });
    expect(r.error).toBe("copy out of step: the run did not continue the stored progress");
  });

  it("moves progress along a range that continues the stored value", async () => {
    const r = await record(5, { from: 6, through: 9 });
    expect(r).toMatchObject({ next: 9, outOfStep: false, error: null });
  });

  it("records an empty range as a success without moving progress", async () => {
    const r = await record(5, { from: 6, through: 5 });
    expect(r).toMatchObject({ next: 5, outOfStep: false, error: null });
  });
});
