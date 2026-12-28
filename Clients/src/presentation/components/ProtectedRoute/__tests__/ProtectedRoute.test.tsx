import { screen, waitFor } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router";
import { http, HttpResponse } from "msw/http";
import { server } from "../../../../test/mocks/server";
import { queryClient } from "../../../../application/config/queryClient";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { fakeSession } from "../../../../test/mocks/crossOrgGuard";
import { AUTH_BROADCAST_STORAGE_KEY } from "../../../../application/utils/authBroadcast";
import ProtectedRoute from "../index";

const session = fakeSession(1, 1, "Admin");

// Dummy components for test routes
const Dashboard = () => <div data-testid="dashboard">Dashboard</div>;
const LoginPage = () => (
  <div data-testid="login-page">Login {JSON.stringify(useLocation().state)}</div>
);

/** Helper that renders ProtectedRoute within a <Routes> so redirects work. */
function renderProtected(options: {
  route?: string;
  session?: typeof session | null;
  isSessionChecked?: boolean;
}) {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<ProtectedRoute Component={Dashboard} />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/vendors"
        element={<ProtectedRoute Component={() => <div data-testid="vendors">Vendors</div>} />}
      />
    </Routes>,
    {
      route: options.route ?? "/",
      preloadedAuth: {
        session: options.session ?? null,
        isSessionChecked: options.isSessionChecked ?? true,
        userExists: true,
      },
    },
  );
}

describe("ProtectedRoute", () => {
  const originalLocation = window.location;
  const mockAssign = vi.fn();

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockAssign.mockClear();
    // A forced logout loads /login as a new page, which jsdom cannot do.
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: { ...originalLocation, assign: mockAssign },
    });
  });

  afterEach(() => {
    // The query cache is a module singleton shared across tests.
    queryClient.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it("redirects to /login when there is no session", async () => {
    renderProtected({ route: "/", session: null });

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
  });

  it("leaves the query out of the login redirect", async () => {
    // A sign-in return (?code=...&state=...) must not be copied into the browser history.
    renderProtected({
      route: "/vendors?code=the-code&state=the-state#the-hash",
      session: null,
    });

    const login = await screen.findByTestId("login-page");
    expect(login).toHaveTextContent("/vendors");
    expect(login).not.toHaveTextContent(/the-code|the-state|the-hash/);
  });

  it("renders the protected component when a session exists", async () => {
    renderProtected({ route: "/", session });

    await waitFor(() => {
      expect(screen.getByTestId("dashboard")).toBeInTheDocument();
    });
  });

  it("redirects to /login for nested protected routes without session", async () => {
    renderProtected({ route: "/vendors", session: null });

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
  });

  it("renders nested protected route with a session", async () => {
    renderProtected({ route: "/vendors", session });

    await waitFor(() => {
      expect(screen.getByTestId("vendors")).toBeInTheDocument();
    });
  });

  it("bootstraps the session from the httpOnly cookie via /v1/auth/session on reload", async () => {
    const { store } = renderProtected({
      route: "/",
      session: null,
      isSessionChecked: false,
    });

    // While the cookie session is being checked, show the loading state, not /login.
    expect(screen.getByTestId("session-loading")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("dashboard")).toBeInTheDocument();
    });
    expect(store.getState().auth.session?.id).toBe(1);
  });

  it("redirects to /login without an error toast when cookie bootstrap is unauthenticated", async () => {
    server.use(
      http.get("/api/v1/auth/session", () =>
        HttpResponse.json({ message: "Bad Request", data: "Token not found" }, { status: 400 }),
      ),
    );

    const { store } = renderProtected({
      route: "/",
      session: null,
      isSessionChecked: false,
    });

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
    expect(store.getState().auth.session).toBeNull();
    expect(mockAssign).not.toHaveBeenCalled();
  });

  it("clears auth, cache, and redirects when another tab broadcasts logout", async () => {
    queryClient.setQueryData(["projects"], [{ id: 1, name: "Previous user's project" }]);
    const { store } = renderProtected({ route: "/", session });

    window.dispatchEvent(
      new StorageEvent("storage", {
        key: AUTH_BROADCAST_STORAGE_KEY,
        newValue: JSON.stringify({
          id: "other-tab-event",
          tabId: "other-tab",
          type: "logout",
          at: Date.now(),
        }),
      }),
    );

    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith("/login"));
    expect(store.getState().auth.session).toBeNull();
    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
  });
});
