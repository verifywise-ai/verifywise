import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthSession, clearSession } = vi.hoisted(() => ({
  getAuthSession: vi.fn(),
  clearSession: vi.fn(),
}));
vi.mock("../../repository/auth.repository", () => ({ getAuthSession }));
vi.mock("../clearSession", () => ({ clearSession }));

import { setSession } from "../../redux/auth/authSlice";
import { RAW_KEYS } from "../../../infrastructure/storage/storageKeys";
import { fakeSession } from "../../../test/mocks/crossOrgGuard";
import { bootstrapSession } from "../bootstrapSession";

describe("bootstrapSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("restores the session and keeps what it saved in localStorage", async () => {
    const claims = fakeSession(1, 1, "Admin");
    getAuthSession.mockResolvedValue(claims);
    localStorage.setItem(RAW_KEYS.evalsCurrentOrg, "12");
    localStorage.setItem(RAW_KEYS.advisorLlmKey, "3");
    const dispatch = vi.fn();

    await expect(bootstrapSession(dispatch)).resolves.toBe(true);

    expect(dispatch).toHaveBeenCalledWith(setSession(claims));
    expect(localStorage.getItem(RAW_KEYS.evalsCurrentOrg)).toBe("12");
    expect(localStorage.getItem(RAW_KEYS.advisorLlmKey)).toBe("3");
  });

  it("clears local state when there is no session", async () => {
    getAuthSession.mockRejectedValue(new Error("Token not found"));

    await expect(bootstrapSession(vi.fn())).resolves.toBe(false);

    expect(clearSession).toHaveBeenCalledTimes(1);
  });
});
