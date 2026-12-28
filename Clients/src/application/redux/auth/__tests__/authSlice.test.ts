import reducer, {
  clearAuthState,
  setSession,
  setExpiration,
  setUserExists,
  setOnboardingStatus,
  setIsOrgCreator,
  setIsSuperAdmin,
} from "../authSlice";

const initialState = {
  isLoading: false,
  session: null,
  isSessionChecked: false,
  user: "",
  userExists: false,
  success: null,
  message: null,
  expirationDate: null,
  onboardingStatus: "completed",
  isOrgCreator: false,
  isSuperAdmin: false,
};

const adminSession = {
  id: 1,
  roleName: "Admin",
  organizationId: 7,
  tenantId: "tenant-7",
  isSuperAdmin: false,
};

describe("authSlice", () => {
  it("returns initial state without a token or session", () => {
    const state = reducer(undefined, { type: "unknown" });
    expect(state).toEqual(initialState);
    expect(state).not.toHaveProperty("authToken");
  });

  describe("clearAuthState", () => {
    it("resets auth state to logged out defaults", () => {
      const modified = {
        ...initialState,
        session: { ...adminSession, isSuperAdmin: true },
        isSessionChecked: true,
        user: "john",
        isSuperAdmin: true,
      };
      const state = reducer(modified, clearAuthState());
      expect(state.session).toBeNull();
      expect(state.isSessionChecked).toBe(true);
      expect(state.user).toBe("");
      expect(state.isSuperAdmin).toBe(false);
      expect(state.userExists).toBe(true);
      expect(state.message).toBe("Logged out successfully");
    });
  });

  describe("setSession", () => {
    it("stores session claims and marks the session as checked", () => {
      const state = reducer(initialState, setSession(adminSession));
      expect(state.session).toEqual(adminSession);
      expect(state.isSessionChecked).toBe(true);
      expect(state.isSuperAdmin).toBe(false);
      expect(state).not.toHaveProperty("authToken");
    });

    it("syncs isSuperAdmin and clears it when the session ends", () => {
      const superAdmin = reducer(
        initialState,
        setSession({ ...adminSession, organizationId: null, isSuperAdmin: true }),
      );
      expect(superAdmin.isSuperAdmin).toBe(true);
      expect(reducer(superAdmin, setSession(null)).isSuperAdmin).toBe(false);
    });
  });

  describe("setExpiration", () => {
    it("sets expiration date", () => {
      const state = reducer(initialState, setExpiration(1234567890));
      expect(state.expirationDate).toBe(1234567890);
    });

    it("sets expiration to null", () => {
      const withExpiry = { ...initialState, expirationDate: 1234567890 };
      const state = reducer(withExpiry, setExpiration(null));
      expect(state.expirationDate).toBeNull();
    });
  });

  describe("setUserExists", () => {
    it("sets userExists to true", () => {
      const state = reducer(initialState, setUserExists(true));
      expect(state.userExists).toBe(true);
    });
  });

  describe("setOnboardingStatus", () => {
    it("sets onboarding status", () => {
      const state = reducer(initialState, setOnboardingStatus("pending"));
      expect(state.onboardingStatus).toBe("pending");
    });
  });

  describe("setIsOrgCreator", () => {
    it("sets isOrgCreator to true", () => {
      const state = reducer(initialState, setIsOrgCreator(true));
      expect(state.isOrgCreator).toBe(true);
    });
  });

  describe("setIsSuperAdmin", () => {
    it("sets isSuperAdmin to true", () => {
      const state = reducer(initialState, setIsSuperAdmin(true));
      expect(state.isSuperAdmin).toBe(true);
    });
  });
});
