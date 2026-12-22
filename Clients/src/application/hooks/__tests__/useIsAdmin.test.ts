import { renderHook } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../../redux/auth/authSlice";
import uiReducer from "../../redux/ui/uiSlice";
import fileReducer from "../../redux/file/fileSlice";
import { useIsAdmin, useUserRole } from "../useIsAdmin";
import React from "react";
import { fakeSession } from "../../../test/mocks/crossOrgGuard";

function createWrapper(roleName: string | null) {
  const store = configureStore({
    reducer: { auth: authReducer, ui: uiReducer, files: fileReducer },
    preloadedState: {
      auth: {
        isLoading: false,
        session: roleName ? fakeSession(1, 1, roleName) : null,
        isSessionChecked: true,
        user: "",
        userExists: false,
        success: null,
        message: null,
        expirationDate: null,
        onboardingStatus: "completed",
        isOrgCreator: false,
        isSuperAdmin: false,
      },
    },
  });

  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(Provider, { store, children });
}

describe("useIsAdmin", () => {
  it("should return true for Admin role", () => {
    const { result } = renderHook(() => useIsAdmin(), {
      wrapper: createWrapper("Admin"),
    });
    expect(result.current).toBe(true);
  });

  it.each(["Reviewer", "Editor", "Auditor"])("should return false for %s role", (role) => {
    const { result } = renderHook(() => useIsAdmin(), {
      wrapper: createWrapper(role),
    });
    expect(result.current).toBe(false);
  });

  it("should return false when signed out", () => {
    const { result } = renderHook(() => useIsAdmin(), {
      wrapper: createWrapper(null),
    });
    expect(result.current).toBe(false);
  });
});

describe("useUserRole", () => {
  it.each(["Admin", "Reviewer", "Editor", "Auditor"])(
    "should return %s for matching session",
    (role) => {
      const { result } = renderHook(() => useUserRole(), {
        wrapper: createWrapper(role),
      });
      expect(result.current).toBe(role);
    },
  );

  it("should return null when signed out", () => {
    const { result } = renderHook(() => useUserRole(), {
      wrapper: createWrapper(null),
    });
    expect(result.current).toBeNull();
  });
});
