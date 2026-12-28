export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export interface LimitOffset {
  limit: number;
  offset: number;
}

/**
 * Parses and clamps `limit` / `offset` list query parameters so unbounded
 * `SELECT`s cannot return an entire table (or crash Postgres on negatives).
 *
 * Follows the existing per-file convention: invalid or missing values fall
 * back to the default page size (so does 0), `limit` is capped at `maxLimit`, and
 * `offset` is floored at 0.
 */
export function parseLimitOffset(
  query: { limit?: unknown; offset?: unknown },
  {
    defaultLimit = DEFAULT_PAGE_SIZE,
    maxLimit = MAX_PAGE_SIZE,
  }: { defaultLimit?: number; maxLimit?: number } = {},
): LimitOffset {
  const rawLimit = typeof query.limit === "string" ? parseInt(query.limit, 10) : NaN;
  const rawOffset = typeof query.offset === "string" ? parseInt(query.offset, 10) : NaN;
  // 0 means the default, as it did when each controller parsed these itself.
  const limit =
    Number.isFinite(rawLimit) && rawLimit !== 0
      ? Math.min(Math.max(rawLimit, 1), maxLimit)
      : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;
  return { limit, offset };
}
