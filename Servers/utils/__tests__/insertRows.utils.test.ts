const mockQuery = jest.fn();
jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));

import { insertRows, idsInOrder } from "../insertRows.utils";

describe("insertRows", () => {
  beforeEach(() => mockQuery.mockReset());

  it("runs no query for no rows", async () => {
    expect(await insertRows("things", [])).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("writes every row in one statement with per-row replacements", async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 2 }, { id: 1 }]]);
    const transaction = {} as any;

    const returned = await insertRows(
      "things",
      [
        { organization_id: 1, name: "a'); DROP TABLE x; --" },
        { organization_id: 1, name: undefined },
      ],
      { transaction, returning: ["id"], sqlValues: { created_at: "NOW()" } },
    );

    expect(returned).toEqual([{ id: 2 }, { id: 1 }]);
    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toBe(
      "INSERT INTO things (organization_id, name, created_at) VALUES " +
        "(:organization_id_0, :name_0, NOW()), (:organization_id_1, :name_1, NOW()) RETURNING id",
    );
    expect(options.replacements).toEqual({
      organization_id_0: 1,
      name_0: "a'); DROP TABLE x; --",
      organization_id_1: 1,
      name_1: null,
    });
    expect(options.transaction).toBe(transaction);
  });

  it("splits large inputs into chunks", async () => {
    mockQuery.mockResolvedValue([[]]);

    await insertRows(
      "things",
      Array.from({ length: 5 }, (_, i) => ({ n: i })),
      { chunkSize: 2 },
    );

    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect(mockQuery.mock.calls[2][1].replacements).toEqual({ n_0: 4 });
  });

  it("returns model instances when a model is given", async () => {
    const models = [{ id: 1 }];
    mockQuery.mockResolvedValueOnce(models);
    const model = {};

    expect(await insertRows("things", [{ n: 1 }], { model, returning: ["*"] })).toEqual(models);
    expect(mockQuery.mock.calls[0][1]).toMatchObject({ mapToModel: true, model });
  });

  it.each([
    ["a table name", () => insertRows("things; DROP", [{ n: 1 }])],
    ["a column name", () => insertRows("things", [{ "n) VALUES (1": 1 }])],
    ["a returning name", () => insertRows("things", [{ n: 1 }], { returning: ["id; --"] })],
    [
      "an SQL value",
      () => insertRows("things", [{ n: 1 }], { sqlValues: { at: "pg_sleep(1)" as "NOW()" } }),
    ],
  ])("refuses %s that is not a plain identifier", async (_label, call) => {
    await expect(call()).rejects.toThrow();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("refuses rows that do not share their columns", async () => {
    await expect(insertRows("things", [{ a: 1 }, { b: 2 }])).rejects.toThrow(
      "do not share their columns",
    );
  });
});

describe("idsInOrder", () => {
  it("puts returned ids in input order by key", () => {
    const returned = [
      { id: 12, meta: 2 },
      { id: 11, meta: 1 },
    ];
    expect(idsInOrder(returned, "meta", [1, 2])).toEqual([11, 12]);
  });

  it("takes repeated keys in turn and fails on a missing one", () => {
    const returned = [
      { id: 5, meta: 1 },
      { id: 6, meta: 1 },
    ];
    expect(idsInOrder(returned, "meta", [1, 1])).toEqual([5, 6]);
    expect(() => idsInOrder(returned, "meta", [3])).toThrow("no row returned");
  });
});
