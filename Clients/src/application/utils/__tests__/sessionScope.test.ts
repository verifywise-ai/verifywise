import { isSameScope, scopeOfToken } from "../sessionScope";

const token = (payload: object) =>
  `${btoa(JSON.stringify({ alg: "none" }))}.${btoa(JSON.stringify(payload))}.unsigned`;

describe("scopeOfToken", () => {
  it("reads the user and organization from the token", () => {
    expect(scopeOfToken(token({ id: 3, organizationId: 9 }))).toEqual({
      userId: 3,
      organizationId: 9,
    });
  });

  it("accepts ids encoded as strings", () => {
    expect(scopeOfToken(token({ id: "3", organizationId: "9" }))).toEqual({
      userId: 3,
      organizationId: 9,
    });
  });

  it("is null without a token, an organization or a user", () => {
    expect(scopeOfToken(undefined)).toBeNull();
    expect(scopeOfToken("")).toBeNull();
    expect(scopeOfToken("not-a-jwt")).toBeNull();
    // A bootstrap super admin's token has no organization.
    expect(scopeOfToken(token({ id: 3, organizationId: null }))).toBeNull();
    expect(scopeOfToken(token({ organizationId: 9 }))).toBeNull();
  });
});

describe("isSameScope", () => {
  it("matches only the same user in the same organization", () => {
    const a = { userId: 1, organizationId: 1 };
    expect(isSameScope(a, { userId: 1, organizationId: 1 })).toBe(true);
    expect(isSameScope(a, { userId: 2, organizationId: 1 })).toBe(false);
    expect(isSameScope(a, { userId: 1, organizationId: 2 })).toBe(false);
    expect(isSameScope(a, null)).toBe(false);
    expect(isSameScope(null, null)).toBe(false);
  });
});
