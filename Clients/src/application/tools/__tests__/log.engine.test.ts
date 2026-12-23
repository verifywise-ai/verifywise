import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../redux/store", () => ({
  store: {
    getState: vi.fn(),
  },
}));

import { logEngine } from "../log.engine";
import { store } from "../../redux/store";
import { fakeSession } from "../../../test/mocks/crossOrgGuard";

const mockStore = vi.mocked(store);

describe("logEngine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStore.getState.mockReturnValue({ auth: { session: null } } as any);
  });

  it("logs info messages with console.info", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEngine({ type: "info", message: "test info" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toContain("[INFO]");
    expect(spy.mock.calls[0][0]).toContain("test info");
    spy.mockRestore();
  });

  it("logs error messages with console.error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logEngine({ type: "error", message: "test error" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toContain("[ERROR]");
    spy.mockRestore();
  });

  it("logs event messages with console.log", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logEngine({ type: "event", message: "test event" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toContain("[EVENT]");
    spy.mockRestore();
  });

  it("includes user details from the session when available", () => {
    mockStore.getState.mockReturnValue({ auth: { session: fakeSession(1, 5) } } as any);

    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEngine({
      type: "info",
      message: "check user",
      users: [{ id: 5, email: "user@test.com", name: "Alice", surname: "Wonder" }],
    });
    expect(spy.mock.calls[0][0]).toContain("ID: 5");
    expect(spy.mock.calls[0][0]).toContain("EMAIL: user@test.com");
    expect(spy.mock.calls[0][0]).toContain("NAME: Alice");
    spy.mockRestore();
  });

  it("uses the session user id when the user list is not loaded", () => {
    mockStore.getState.mockReturnValue({ auth: { session: fakeSession(1, 5) } } as any);

    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEngine({ type: "info", message: "check user" });
    expect(spy.mock.calls[0][0]).toContain("ID: 5");
    expect(spy.mock.calls[0][0]).toContain("EMAIL: N/A");
    spy.mockRestore();
  });

  it("shows N/A for user fields when signed out", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEngine({ type: "info", message: "no user" });
    expect(spy.mock.calls[0][0]).toContain("ID: N/A");
    expect(spy.mock.calls[0][0]).toContain("EMAIL: N/A");
    spy.mockRestore();
  });
});
