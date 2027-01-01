/**
 * The name of an error and its PostgreSQL code, for logs that must not hold
 * what was sent: a database error quotes its statement, and others their input.
 */
export const describeError = (error: unknown, fallback = "unknown error"): string => {
  const { name, original } = (error ?? {}) as { name?: string; original?: { code?: string } };
  return [name ?? fallback, original?.code].filter(Boolean).join(" ");
};
