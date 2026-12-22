import { isSameScope, scopeOfSession } from "../sessionScope";
import { fakeSession } from "../../../test/mocks/crossOrgGuard";

describe("scopeOfSession", () => {
  it("reads the user and organization from the session claims", () => {
    expect(scopeOfSession(fakeSession(9, 3))).toEqual({
      userId: 3,
      organizationId: 9,
    });
  });

  it("accepts ids encoded as strings", () => {
    expect(
      scopeOfSession({
        id: "3",
        organizationId: "9",
        roleName: "Admin",
        tenantId: "t",
        isSuperAdmin: false,
      } as any),
    ).toEqual({
      userId: 3,
      organizationId: 9,
    });
  });

  it("is null without a session, an organization or a user", () => {
    expect(scopeOfSession(undefined)).toBeNull();
    expect(scopeOfSession(null)).toBeNull();
    // A bootstrap super admin's session has no organization.
    expect(scopeOfSession(fakeSession(null, 3))).toBeNull();
    expect(
      scopeOfSession({
        organizationId: 9,
        roleName: "Admin",
        tenantId: "t",
        isSuperAdmin: false,
      } as any),
    ).toBeNull();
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
