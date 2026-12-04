const mockQuery = jest.fn();
jest.mock("../../database/db", () => ({
  sequelize: {
    query: (...args: any[]) => mockQuery(...args),
  },
}));

import { createNewSubClausesQuery, createNewAnnexControlsQuery } from "../iso27001.utils";
import { STATUSES } from "../../types/status.type";

const transaction = {} as any;
const DEMO_OWNER = 42;

/**
 * The rows are written by one multi-row INSERT; it returns meta ids 1..count
 * (in reverse, since RETURNING order is not promised).
 */
const mockInserts = (count: number, metaColumn: string) => {
  const returned = Array.from({ length: count }, (_, i) => ({
    id: 100 + i + 1,
    [metaColumn]: i + 1,
  }));
  mockQuery.mockResolvedValueOnce([returned.reverse()]);
};

/** The replacements of row `rowIndex` of the single INSERT, without the row suffix. */
const replacementsOf = (rowIndex: number) => {
  expect(mockQuery).toHaveBeenCalledTimes(1);
  const all = mockQuery.mock.calls[0][1].replacements as Record<string, unknown>;
  const suffix = `_${rowIndex}`;
  return Object.fromEntries(
    Object.entries(all)
      .filter(([key]) => key.endsWith(suffix))
      .map(([key, value]) => [key.slice(0, -suffix.length), value]),
  );
};

describe("ISO 27001 demo seeding with demo text shorter than the struct table", () => {
  beforeEach(() => jest.clearAllMocks());

  // The struct tables are migration-seeded and outgrew the structure file:
  // subclauses_struct_iso27001 holds 26 rows, the ISO 27001:2022 structure
  // supplies 25 demo entries. Indexing past the end used to throw
  // "Cannot read properties of undefined (reading 'implementation_description')"
  // and roll back the whole demo seed.
  it("falls back to empty demo text for sub-clauses beyond the demo array", async () => {
    mockInserts(3, "subclause_meta_id");
    const demo = [
      { implementation_description: "first", auditor_feedback: "ok" },
      { implementation_description: "second", auditor_feedback: "ok" },
    ];

    await createNewSubClausesQuery(
      [1, 2, 3],
      7,
      true,
      demo,
      1,
      transaction,
      true,
      DEMO_OWNER,
      true,
    );

    expect(replacementsOf(0)).toMatchObject({ implementation_description: "first" });
    expect(replacementsOf(2)).toMatchObject({
      implementation_description: "",
      auditor_feedback: "",
    });
  });

  it("falls back to empty demo text for annex controls beyond the demo array", async () => {
    mockInserts(2, "annexcontrol_meta_id");
    const demo = [{ implementation_description: "first", auditor_feedback: "ok" }];

    await createNewAnnexControlsQuery(
      [1, 2],
      7,
      demo,
      true,
      1,
      transaction,
      true,
      DEMO_OWNER,
      true,
    );

    expect(replacementsOf(0)).toMatchObject({ implementation_description: "first" });
    expect(replacementsOf(1)).toMatchObject({
      implementation_description: "",
      auditor_feedback: "",
    });
  });

  it("writes null demo text when AI data insertion is off", async () => {
    mockInserts(1, "subclause_meta_id");

    await createNewSubClausesQuery([1], 7, false, [], 1, transaction, false, DEMO_OWNER, false);

    expect(replacementsOf(0)).toMatchObject({
      implementation_description: null,
      auditor_feedback: null,
      status: "Not started",
      owner: null,
      is_demo: false,
    });
  });
});

describe("ISO 27001 demo seeding tags and owns rows like ISO 42001", () => {
  beforeEach(() => jest.clearAllMocks());

  it("walks statuses in order and marks sub-clauses as demo", async () => {
    mockInserts(3, "subclause_meta_id");

    await createNewSubClausesQuery([1, 2, 3], 7, false, [], 1, transaction, true, DEMO_OWNER, true);

    expect(replacementsOf(0)).toMatchObject({
      status: STATUSES[0],
      owner: DEMO_OWNER,
      is_demo: true,
    });
    expect(replacementsOf(1)).toMatchObject({ status: STATUSES[1], owner: DEMO_OWNER });
    expect(replacementsOf(2)).toMatchObject({ status: STATUSES[2], owner: DEMO_OWNER });
  });

  it("walks statuses in order and marks annex controls as demo", async () => {
    mockInserts(3, "annexcontrol_meta_id");

    await createNewAnnexControlsQuery(
      [1, 2, 3],
      7,
      [],
      false,
      1,
      transaction,
      true,
      DEMO_OWNER,
      true,
    );

    expect(replacementsOf(0)).toMatchObject({
      status: STATUSES[0],
      owner: DEMO_OWNER,
      is_demo: true,
    });
    expect(replacementsOf(1)).toMatchObject({ status: STATUSES[1], owner: DEMO_OWNER });
    expect(replacementsOf(2)).toMatchObject({ status: STATUSES[2], owner: DEMO_OWNER });
  });
});

describe("ISO 27001 seeding writes all rows in one statement", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns the new ids in input order whatever order RETURNING uses", async () => {
    mockInserts(3, "subclause_meta_id");

    const ids = await createNewSubClausesQuery([1, 2, 3], 7, false, [], 1, transaction, false);

    expect(ids).toEqual([101, 102, 103]);
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toContain("INSERT INTO subclauses_iso27001");
    expect(sql).toContain("RETURNING id, subclause_meta_id");
    expect(options).toMatchObject({ transaction });
    expect(replacementsOf(2)).toMatchObject({ organization_id: 1, projects_frameworks_id: 7 });
  });

  it("runs no query for no rows", async () => {
    expect(await createNewAnnexControlsQuery([], 7, [], false, 1, transaction, false)).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
