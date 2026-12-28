import { renderHook } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import authReducer, { type SessionClaims } from "../../redux/auth/authSlice";
import uiReducer from "../../redux/ui/uiSlice";
import fileReducer from "../../redux/file/fileSlice";
import { useAuth } from "../useAuth";
import React from "react";

function createWrapper(session: SessionClaims | null, overrides?: Record<string, unknown>) {
  const store = configureStore({
    reducer: { auth: authReducer, ui: uiReducer, files: fileReducer },
    preloadedState: {
      auth: {
        isLoading: false,
        session,
        isSessionChecked: true,
        user: "",
        userExists: false,
        success: null,
        message: null,
        expirationDate: null,
        onboardingStatus: "completed",
        isOrgCreator: false,
        isSuperAdmin: session?.isSuperAdmin ?? false,
        ...overrides,
      },
    },
  });

  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(Provider, { store, children });
}

describe("useAuth", () => {
  it("should return isAuthenticated false when signed out", () => {
    const { result } = renderHook(() => useAuth(), {
      wrapper: createWrapper(null),
    });
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.session).toBeNull();
    expect(result.current.userToken).toBeNull();
    expect(result.current.userId).toBeNull();
    expect(result.current.organizationId).toBeNull();
    expect(result.current.userRoleName).toBe("");
  });

  it("should expose userId, role and organization from session claims", () => {
    const { result } = renderHook(() => useAuth(), {
      wrapper: createWrapper({
        id: 42,
        roleName: "Admin",
        organizationId: 7,
        tenantId: "abc1234567",
        isSuperAdmin: false,
      }),
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.userId).toBe(42);
    expect(result.current.userRoleName).toBe("Admin");
    expect(result.current.organizationId).toBe(7);
    expect(result.current.tenantId).toBe("abc1234567");
    expect(result.current.userToken?.id).toBe("42");
  });

  it("should return null organizationId for a bootstrap super admin", () => {
    const { result } = renderHook(() => useAuth(), {
      wrapper: createWrapper({
        id: 5,
        roleName: "SuperAdmin",
        organizationId: null,
        tenantId: null,
        isSuperAdmin: true,
      }),
    });

    expect(result.current.organizationId).toBeNull();
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.isSuperAdmin).toBe(true);
    expect(result.current.userId).toBe(5);
  });

  it("should default isSuperAdmin to false when undefined", () => {
    const { result } = renderHook(() => useAuth(), {
      wrapper: createWrapper(
        { id: 10, roleName: "Admin", organizationId: 7, tenantId: "t7", isSuperAdmin: false },
        { isSuperAdmin: undefined },
      ),
    });

    expect(result.current.isSuperAdmin).toBe(false);
    expect(result.current.organizationId).toBe(7);
  });
});
