import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthSession, clearSession } = vi.hoisted(() => ({
  getAuthSession: vi.fn(),
  clearSession: vi.fn(),
}));
vi.mock("../../repository/auth.repository", () => ({ getAuthSession }));
vi.mock("../clearSession", () => ({ clearSession }));

import { clearAuthState, setSession } from "../../redux/auth/authSlice";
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

  it.each([400, 401, 403, 406])(
    "clears local state when the server answers %s: there is no session",
    async (status) => {
      getAuthSession.mockRejectedValue({ response: { status } });

      await expect(bootstrapSession(vi.fn())).resolves.toBe(false);

      expect(clearSession).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["the server cannot be reached", new Error("Network Error")],
    ["the server is restarting", { response: { status: 503 } }],
  ])("keeps what the session saved when %s", async (_name, error) => {
    getAuthSession.mockRejectedValue(error);
    const dispatch = vi.fn();

    await expect(bootstrapSession(dispatch)).resolves.toBe(false);

    expect(clearSession).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith(clearAuthState());
  });
});
