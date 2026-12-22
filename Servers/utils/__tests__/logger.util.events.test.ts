import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const mockQuery = jest.fn<(...args: unknown[]) => Promise<unknown>>();
jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: unknown[]) => mockQuery(...args) },
}));

import { getEventsQuery, isEventSortBy } from "../logger.util";

// Rows written before logEvent redacted (direct callers appending
// `${error.message}`) must not be served raw to the org's members.
describe("getEventsQuery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("redacts stored descriptions on the way out and keeps the other fields", async () => {
    mockQuery.mockResolvedValueOnce([{ count: "3" }]).mockResolvedValueOnce([
      {
        id: 1,
        event_type: "Error",
        description: "Share link failed: client_secret=abc123",
        user_id: 5,
        organization_id: 7,
      },
      { id: 2, event_type: "Create", description: "Created vendor Acme", user_id: 5 },
      { id: 3, event_type: "Update", description: null, user_id: 5 },
    ]);

    const result = await getEventsQuery(7);

    expect(result.events).toEqual([
      {
        id: 1,
        event_type: "Error",
        description: "Share link failed: client_secret=[REDACTED]",
        user_id: 5,
        organization_id: 7,
      },
      { id: 2, event_type: "Create", description: "Created vendor Acme", user_id: 5 },
      { id: 3, event_type: "Update", description: null, user_id: 5 },
    ]);
    expect(result).toMatchObject({ total: 3, limit: 50, offset: 0, hasMore: false });
  });

  it("applies LIMIT/OFFSET pagination and deterministic ordering", async () => {
    mockQuery
      .mockResolvedValueOnce([{ count: "120" }])
      .mockResolvedValueOnce([{ id: 10, event_type: "Read", description: "ok" }]);

    const result = await getEventsQuery(7, { limit: 25, offset: 50 });

    expect(mockQuery).toHaveBeenCalledTimes(2);
    const [sql, options] = mockQuery.mock.calls[1] as [string, any];
    expect(sql).toContain("WHERE el.organization_id = :organization_id");
    expect(sql).toContain("ORDER BY el.timestamp DESC, el.id DESC");
    expect(sql).toContain("LIMIT :limit OFFSET :offset");
    expect(options.replacements).toEqual({ organization_id: 7, limit: 25, offset: 50 });
    expect(result).toMatchObject({ total: 120, limit: 25, offset: 50, hasMore: true });
  });

  it.each([
    ["id", "asc", "ORDER BY el.id ASC, el.id DESC"],
    ["event_type", "desc", "ORDER BY el.event_type::text DESC, el.id DESC"],
    ["description", "asc", "ORDER BY LOWER(el.description) ASC, el.id DESC"],
    ["user", "asc", "ORDER BY LOWER(u.name) ASC, LOWER(u.surname) ASC, el.user_id ASC, el.id DESC"],
  ] as const)("sorts the whole list by %s %s on the server", async (sortBy, sortDir, orderBy) => {
    mockQuery.mockResolvedValueOnce([{ count: "0" }]).mockResolvedValueOnce([]);

    await getEventsQuery(7, { sortBy, sortDir });

    const [sql] = mockQuery.mock.calls[1] as [string];
    expect(sql).toContain(orderBy);
    expect(sql).toContain("LEFT JOIN users u ON u.id = el.user_id");
  });

  it("accepts only the known sort columns", () => {
    expect(isEventSortBy("user")).toBe(true);
    expect(isEventSortBy("timestamp; DROP TABLE users")).toBe(false);
    expect(isEventSortBy("constructor")).toBe(false);
    expect(isEventSortBy(["id"])).toBe(false);
  });
});
