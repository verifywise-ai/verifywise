const mockClearInflightGets = vi.fn();
vi.mock("../../../infrastructure/api/inflightGet", () => ({
  clearInflightGets: () => mockClearInflightGets(),
}));

import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../../redux/auth/authSlice";
import { queryClient } from "../../config/queryClient";
import { clearSession, discardToken, startSession } from "../clearSession";
import { RAW_KEYS } from "../../../infrastructure/storage";

function createStore() {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        isLoading: false,
        authToken: "some-token",
        user: "user-data",
        userExists: true,
        success: true,
        message: null,
        expirationDate: Date.now() + 3600000,
        onboardingStatus: "completed",
        isOrgCreator: false,
        isSuperAdmin: false,
      },
    },
  });
}

describe("clearSession", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  it("clears the auth state and every cached query", () => {
    const store = createStore();
    queryClient.setQueryData(["projects"], [{ id: 1, name: "Previous user's project" }]);

    clearSession(store.dispatch);

    expect(store.getState().auth.authToken).toBe("");
    expect(store.getState().auth.user).toBe("");
    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it("clears the change notice view markers so the next user is asked about notices", () => {
    sessionStorage.setItem("vw-change-notice-requested:new-look-2026-11", "1");
    sessionStorage.setItem("unrelated", "keep");

    clearSession(createStore().dispatch);

    expect(sessionStorage.getItem("vw-change-notice-requested:new-look-2026-11")).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
  });

  it("clears auth before the cache so a refetch has no token to send", () => {
    const store = createStore();
    let tokenWhenCleared: string | undefined;
    vi.spyOn(queryClient, "clear").mockImplementation(() => {
      tokenWhenCleared = store.getState().auth.authToken;
    });

    clearSession(store.dispatch);

    expect(tokenWhenCleared).toBe("");
  });

  it("drops the result of a fetch that was in flight when the session was cleared", async () => {
    const store = createStore();
    let resolveFetch: (value: string[]) => void = () => {};
    const fetching = queryClient.fetchQuery({
      queryKey: ["projects"],
      queryFn: () => new Promise<string[]>((resolve) => (resolveFetch = resolve)),
    });

    clearSession(store.dispatch);
    resolveFetch(["Previous user's project"]);
    await fetching.catch(() => undefined);

    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});

describe("startSession", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  it("empties the cache, then stores the new token", () => {
    // A tab that never logged out (expired session, another user signing in)
    // must not show the previous session's cached data to the new user.
    const store = createStore();
    queryClient.setQueryData(["projects"], [{ id: 1, name: "Previous user's project" }]);
    let tokenWhenCleared: string | undefined;
    const clear = queryClient.clear.bind(queryClient);
    vi.spyOn(queryClient, "clear").mockImplementation(() => {
      tokenWhenCleared = store.getState().auth.authToken;
      clear();
    });

    startSession(store.dispatch, "new-token");

    expect(tokenWhenCleared).toBe("some-token");
    expect(store.getState().auth.authToken).toBe("new-token");
    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
  });
});

describe("in-flight GETs", () => {
  afterEach(() => {
    mockClearInflightGets.mockClear();
    queryClient.clear();
  });

  it("are dropped when a session ends or starts", () => {
    const store = createStore();
    clearSession(store.dispatch);
    startSession(store.dispatch, "new-token");

    expect(mockClearInflightGets).toHaveBeenCalledTimes(2);
  });
});

describe("discardToken", () => {
  afterEach(() => {
    mockClearInflightGets.mockClear();
    queryClient.clear();
  });

  it("drops the token and cached data but leaves the rest of the auth state", () => {
    // Registration pages drop any session without the logout reset
    // (userExists, message, flags), as they did before.
    const store = createStore();
    queryClient.setQueryData(["projects"], [{ id: 1 }]);

    discardToken(store.dispatch);

    const auth = store.getState().auth;
    expect(auth.authToken).toBe("");
    expect(auth.user).toBe("user-data");
    expect(auth.userExists).toBe(true);
    expect(auth.message).toBeNull();
    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
    expect(mockClearInflightGets).toHaveBeenCalledTimes(1);
  });
});

describe("localStorage session data", () => {
  const stamped = (entries: unknown) => JSON.stringify({ userId: 1, organizationId: 1, entries });

  const seed = () => {
    localStorage.setItem("verifywise_dashboard_metrics_cache", stamped({ riskMetrics: {} }));
    localStorage.setItem("verifywise_evals_last_project_id", "p1");
    localStorage.setItem(RAW_KEYS.evalsCurrentOrg, "org-a");
    localStorage.setItem(RAW_KEYS.advisorLlmKey, "4");
    localStorage.setItem(RAW_KEYS.initialOrgName, "Previous org");
    // Stamped with their session: kept, and only ever returned to user 1 in org 1.
    localStorage.setItem("verifywise_evals_recent_projects", stamped([{ id: "p1", name: "X" }]));
    localStorage.setItem(RAW_KEYS.recentSearches, stamped([{ query: "fraud" }]));
    // Preferences that should outlive the session.
    localStorage.setItem("vw_dark_mode", "true");
    localStorage.setItem("verifywise_columns_risks", JSON.stringify(["name"]));
  };

  const expectSessionDataCleared = () => {
    expect(localStorage.getItem("verifywise_dashboard_metrics_cache")).toBeNull();
    expect(localStorage.getItem("verifywise_evals_last_project_id")).toBeNull();
    expect(localStorage.getItem(RAW_KEYS.evalsCurrentOrg)).toBeNull();
    expect(localStorage.getItem(RAW_KEYS.advisorLlmKey)).toBeNull();
    expect(localStorage.getItem(RAW_KEYS.initialOrgName)).toBeNull();
    expect(localStorage.getItem("verifywise_evals_recent_projects")).not.toBeNull();
    expect(localStorage.getItem(RAW_KEYS.recentSearches)).not.toBeNull();
    expect(localStorage.getItem("vw_dark_mode")).toBe("true");
    expect(localStorage.getItem("verifywise_columns_risks")).toBe(JSON.stringify(["name"]));
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => queryClient.clear());

  it("is cleared on logout and forced logout (clearSession), keeping preferences", () => {
    seed();
    clearSession(createStore().dispatch);
    expectSessionDataCleared();
  });

  it("is cleared when a session starts (sign-in, organization choice, another tab's switch)", () => {
    seed();
    startSession(createStore().dispatch, "new-token");
    expectSessionDataCleared();
  });

  it("is cleared when a registration page discards the token", () => {
    seed();
    discardToken(createStore().dispatch);
    expectSessionDataCleared();
  });
});
