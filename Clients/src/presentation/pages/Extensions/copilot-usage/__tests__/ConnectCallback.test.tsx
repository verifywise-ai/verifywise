import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router";
import { ThemeProvider } from "@mui/material";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { store } from "../../../../../application/redux/store";
import { light } from "../../../../themes";
import ConnectCallback from "../ConnectCallback";
import CopilotUsageConfiguration from "../CopilotUsageConfiguration";
import { ACTIVE, fakeCopilotUsageApi, NOT_CONNECTED, overview, refusal, routesOf } from "./fakeApi";

const permission = vi.hoisted(() => ({ allowed: true, settled: true }));
vi.mock("../../../../../application/hooks/useCan", () => ({
  useCan: () => permission.allowed,
  useCanCheck: () => () => permission.allowed,
  usePermissionsSettled: () => permission.settled,
}));

const CALLBACK = "/extensions/copilot-usage/callback";
const SETTINGS = "/extensions/copilot-usage/settings";
const STEP_KEY = "vw.copilotUsage.connectStep";
const CONSENT_URL = "https://login.microsoftonline.com/t/v2.0/adminconsent?state=next";

// What the router works on. `window.location` is replaced below, to catch full page loads.
const page = document.defaultView!;
const original = window.location;
const assign = vi.fn();

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <div data-testid="path">{location.pathname + location.search}</div>
      <div data-testid="history-state">{JSON.stringify(location.state)}</div>
      <Link to={SETTINGS}>Leave</Link>
    </>
  );
}

let queryClient: QueryClient;

function tree() {
  return (
    <StrictMode>
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={light}>
            <BrowserRouter>
              <LocationProbe />
              <Routes>
                <Route path={CALLBACK} element={<ConnectCallback />} />
                <Route path={SETTINGS} element={<CopilotUsageConfiguration />} />
                <Route path="/" element={<div>Dashboard</div>} />
              </Routes>
            </BrowserRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </Provider>
    </StrictMode>
  );
}

function open(search: string, step?: "sign_in" | "consent") {
  if (step) sessionStorage.setItem(STEP_KEY, step);
  page.history.pushState(null, "", CALLBACK + search);
  return render(tree());
}

const onSettings = () =>
  waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent(SETTINGS));

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  permission.allowed = true;
  permission.settled = true;
  assign.mockReset();
  sessionStorage.clear();
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    // Live, since the router reads the address from it.
    value: new Proxy({} as Location, {
      get: (_target, key) =>
        key === "assign" ? assign : (original as unknown as Record<PropertyKey, unknown>)[key],
    }),
  });
});
afterEach(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: original,
  });
});

describe("the return from the Microsoft sign-in", () => {
  it("sends the code once under StrictMode, with the address bar already clean, and goes on to consent", async () => {
    const replace = vi.spyOn(page.history, "replaceState");
    const push = vi.spyOn(page.history, "pushState");
    let addressDuringCall = "";
    const calls = fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () => {
        addressDuringCall = page.location.href;
        return { consent_url: CONSENT_URL };
      },
    });
    open("?code=the-code&state=the-state&session_state=x", "sign_in");
    push.mockClear();

    expect(await screen.findByRole("status")).toHaveTextContent("Connecting to Microsoft 365");
    await waitFor(() => expect(assign).toHaveBeenCalledWith(CONSENT_URL));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      {
        route: "POST /connection/sign-in/complete",
        body: { code: "the-code", state: "the-state" },
      },
    ]);
    expect(addressDuringCall).toMatch(/\/extensions\/copilot-usage\/callback$/);
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(Object.values({ ...sessionStorage })).toEqual(["consent"]);
  });

  it("does not follow a consent address on another host", async () => {
    fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () => ({ consent_url: "https://evil.example/consent" }),
      "GET /settings": () => overview(),
    });
    open("?code=c&state=s", "sign_in");
    await onSettings();
    expect(
      await screen.findByText(
        "The page was not opened because its address is not a Microsoft sign-in address.",
      ),
    ).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("returns with a message when the sign-in was cancelled, without a call", async () => {
    const calls = fakeCopilotUsageApi({ "GET /settings": () => overview() });
    open("?error=access_denied&error_description=secret-text&state=s", "sign_in");
    await onSettings();
    expect(await screen.findByText("Microsoft sign-in was cancelled.")).toBeInTheDocument();
    expect(new Set(routesOf(calls))).toEqual(new Set(["GET /settings", "GET /app-registration"]));
    expect(sessionStorage).toHaveLength(0);
    expect(document.body).not.toHaveTextContent("secret-text");
  });

  it("shows the refusal of a used state while an active connection stays connected", async () => {
    fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () =>
        refusal(
          400,
          "invalid_state",
          "This sign-in link has expired or was already used. Start again",
        ),
      "GET /settings": () => overview({ connection: ACTIVE }),
    });
    open("?code=c&state=used", "sign_in");
    await onSettings();
    expect(
      await screen.findByText("This sign-in link has expired or was already used. Start again"),
    ).toBeInTheDocument();
    expect(await screen.findByText("Microsoft 365 is connected.")).toBeInTheDocument();
    // Shown once: a reload of the settings page must not repeat it.
    await waitFor(() => expect(screen.getByTestId("history-state")).toHaveTextContent("null"));
  });

  it("shows the server's message for a 502", async () => {
    fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () =>
        refusal(
          502,
          "microsoft_unavailable",
          "Microsoft is temporarily unavailable. Try again later",
        ),
      "GET /settings": () => overview(),
    });
    open("?code=c&state=s", "sign_in");
    expect(
      await screen.findByText("Microsoft is temporarily unavailable. Try again later"),
    ).toBeInTheDocument();
  });
});

describe("the return from admin consent", () => {
  it("sends the state only, never the tenant, and shows the connection", async () => {
    const calls = fakeCopilotUsageApi({
      "POST /connection/consent/complete": () => ACTIVE,
      "GET /settings": () => overview({ connection: ACTIVE }),
    });
    open("?admin_consent=True&tenant=other-tenant&state=s", "consent");
    await onSettings();
    expect(await screen.findByText("Microsoft 365 is connected.")).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.startsWith("POST"))).toEqual([
      { route: "POST /connection/consent/complete", body: { state: "s" } },
    ]);
  });

  it("sends a refusal too, so that its state is used up", async () => {
    const calls = fakeCopilotUsageApi({
      "POST /connection/consent/complete": () => ({
        ...NOT_CONNECTED,
        status_reason: "consent_declined",
      }),
      "GET /settings": () =>
        overview({ connection: { ...NOT_CONNECTED, status_reason: "consent_declined" } }),
    });
    open("?error=access_denied&state=s", "consent");
    await onSettings();
    expect(await screen.findByText(/permission was declined/)).toBeInTheDocument();
    expect(calls[0]).toEqual({
      route: "POST /connection/consent/complete",
      body: { state: "s", error: "access_denied" },
    });
  });

  it("says that a working connection was kept after a refusal", async () => {
    fakeCopilotUsageApi({
      "POST /connection/consent/complete": () => ACTIVE,
      "GET /settings": () => overview({ connection: ACTIVE }),
    });
    open("?error=access_denied&state=s", "consent");
    expect(
      await screen.findByText("The permission was declined. Your existing connection was kept."),
    ).toBeInTheDocument();
  });
});

describe("leaving the callback page before the server answers", () => {
  /** An answer that waits until `send` is called. */
  function held(answer: () => object) {
    let send!: () => void;
    const released = new Promise<void>((resolve) => (send = resolve));
    return { send, answer: () => released.then(answer) };
  }
  const leave = async () => {
    fireEvent.click(screen.getByRole("link", { name: "Leave" }));
    await screen.findByText("Microsoft 365 is not connected.");
  };
  const reads = (calls: ReturnType<typeof fakeCopilotUsageApi>) =>
    routesOf(calls).filter((route) => route === "GET /settings").length;

  it("does not open Microsoft's consent page", async () => {
    const signIn = held(() => ({ consent_url: CONSENT_URL }));
    const calls = fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": signIn.answer,
      "GET /settings": () => overview(),
    });
    open("?code=c&state=s", "sign_in");
    await waitFor(() => expect(calls).toHaveLength(1));
    await leave();
    const before = reads(calls);
    signIn.send();
    // The second read shows that the answer was handled.
    await waitFor(() => expect(reads(calls)).toBeGreaterThan(before));
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
    expect(screen.getByTestId("path")).toHaveTextContent(SETTINGS);
  });

  it("shows the new connection on the settings page", async () => {
    let connection = NOT_CONNECTED;
    const consent = held(() => (connection = ACTIVE));
    const calls = fakeCopilotUsageApi({
      "POST /connection/consent/complete": consent.answer,
      "GET /settings": () => overview({ connection }),
    });
    open("?admin_consent=True&state=s", "consent");
    await waitFor(() => expect(calls).toHaveLength(1));
    await leave();
    consent.send();
    expect(await screen.findByText("Microsoft 365 is connected.")).toBeInTheDocument();
  });
});

describe("the message from the callback page", () => {
  const CANCELLED = "Microsoft sign-in was cancelled.";
  const PENDING = { ...ACTIVE, status: "pending" as const, status_reason: "consent_not_ready" };

  it("goes when a new connection action starts", async () => {
    fakeCopilotUsageApi({
      "GET /settings": () => overview({ connection: PENDING }),
      "POST /connection/check": () => new Promise(() => undefined),
    });
    open("?error=access_denied&state=s", "sign_in");
    expect(await screen.findByText(CANCELLED)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
    expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument();
  });

  it("goes when the connection changes, and stays when only something else does", async () => {
    let current = overview({ connection: PENDING });
    const calls = fakeCopilotUsageApi({ "GET /settings": () => current });
    open("?error=access_denied&state=s", "sign_in");
    expect(await screen.findByText(/not active in Microsoft 365 yet/)).toBeInTheDocument();
    const readAgain = async (next: typeof current) => {
      current = next;
      const before = calls.length;
      act(() => void queryClient.invalidateQueries());
      await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    };
    await readAgain(
      overview({
        connection: PENDING,
        settings: { ...current.settings, retention_days: 60 },
      }),
    );
    await waitFor(() => expect(screen.getByDisplayValue("60")).toBeInTheDocument());
    expect(screen.getByText(CANCELLED)).toBeInTheDocument();
    await readAgain(overview({ connection: ACTIVE }));
    expect(await screen.findByText("Microsoft 365 is connected.")).toBeInTheDocument();
    expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument();
  });
});

describe("the callback page", () => {
  it("goes back with a message when there is nothing to finish", async () => {
    const calls = fakeCopilotUsageApi({ "GET /settings": () => overview() });
    open("");
    await onSettings();
    expect(
      await screen.findByText("The Microsoft 365 connection did not finish. Try again."),
    ).toBeInTheDocument();
    expect(new Set(routesOf(calls))).toEqual(new Set(["GET /settings", "GET /app-registration"]));
  });

  it("goes back when the browser restores it from its page cache", async () => {
    fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () => ({ consent_url: CONSENT_URL }),
      "GET /settings": () => overview(),
    });
    open("?code=c&state=s", "sign_in");
    await waitFor(() => expect(assign).toHaveBeenCalled());
    act(() => {
      const event = new Event("pageshow");
      Object.defineProperty(event, "persisted", { value: true });
      window.dispatchEvent(event);
    });
    await onSettings();
    // A read still under way would be counted as a call of the next test.
    expect(await screen.findByText("Microsoft 365 is not connected.")).toBeInTheDocument();
  });

  it("makes no call and drops the query for a user without the permission", async () => {
    permission.allowed = false;
    const calls = fakeCopilotUsageApi({});
    open("?code=c&state=s", "sign_in");
    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/$/);
    expect(calls).toEqual([]);
  });

  it("keeps the query until the permissions are known", async () => {
    permission.settled = false;
    permission.allowed = false;
    const calls = fakeCopilotUsageApi({
      "POST /connection/sign-in/complete": () => ({ consent_url: CONSENT_URL }),
    });
    const { rerender } = open("?code=c&state=s", "sign_in");
    expect(calls).toEqual([]);
    expect(page.location.search).toBe("?code=c&state=s");
    permission.settled = true;
    permission.allowed = true;
    rerender(tree());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(calls[0].body).toEqual({ code: "c", state: "s" });
  });
});
