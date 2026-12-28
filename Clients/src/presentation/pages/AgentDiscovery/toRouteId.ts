/** Reads an id from an address. Anything that cannot be one is undefined. */
export const toRouteId = (value: string | null | undefined): number | undefined =>
  value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : undefined;
