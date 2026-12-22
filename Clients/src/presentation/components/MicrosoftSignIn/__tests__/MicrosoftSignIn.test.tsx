import { screen, act, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import {
  MICROSOFT_SSO_STORAGE_KEYS,
  createCodeChallenge,
} from "../../../../application/utils/microsoftSso";
import { MicrosoftSignIn } from "../index";

/** Dispatches a message event as if `source` had posted it. */
const postMessageFrom = (
  source: unknown,
  data: Record<string, unknown>,
  origin = window.location.origin,
) => {
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  act(() => {
    window.dispatchEvent(event);
  });
};

describe("MicrosoftSignIn", () => {
  const defaultProps = {
    isSubmitting: false,
    setIsSubmitting: vi.fn(),
    tenantId: "tenant-123",
    clientId: "client-456",
    organizationId: 1,
    onError: vi.fn(),
    text: "Sign in with Microsoft",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the sign-in button with default text", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} />);
    expect(screen.getByText("Sign in with Microsoft")).toBeInTheDocument();
  });

  it("renders with custom text", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} text="Sign in with SSO" />);
    expect(screen.getByText("Sign in with SSO")).toBeInTheDocument();
  });

  it("shows not-configured message when tenantId is missing", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} tenantId={undefined} />);
    expect(screen.getByText("Microsoft Sign-In Not Configured")).toBeInTheDocument();
  });

  it("shows not-configured message when clientId is missing", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} clientId={undefined} />);
    expect(screen.getByText("Microsoft Sign-In Not Configured")).toBeInTheDocument();
  });

  it("shows not-configured message when organizationId is missing", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} organizationId={undefined} />);
    expect(screen.getByText("Microsoft Sign-In Not Configured")).toBeInTheDocument();
  });

  it("disables button when isSubmitting is true", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} isSubmitting={true} />);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("disables button when config is missing", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} tenantId={undefined} />);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("shows not-configured text when missing required config props", () => {
    renderWithProviders(<MicrosoftSignIn {...defaultProps} tenantId={undefined} />);
    expect(screen.getByText("Microsoft Sign-In Not Configured")).toBeInTheDocument();
  });

  it("stores the attempt before opening the popup, then sends it to Microsoft with state, nonce and PKCE", async () => {
    sessionStorage.clear();
    const popup = { location: { href: "about:blank" }, close: vi.fn() };
    let storedAtOpen: Record<string, string | null> = {};
    const windowOpen = vi.spyOn(window, "open").mockImplementation(() => {
      // What the popup's copy of sessionStorage would hold.
      storedAtOpen = Object.fromEntries(
        Object.values(MICROSOFT_SSO_STORAGE_KEYS).map((key) => [key, sessionStorage.getItem(key)]),
      );
      return popup as unknown as Window;
    });
    const setIsSubmitting = vi.fn();
    renderWithProviders(<MicrosoftSignIn {...defaultProps} setIsSubmitting={setIsSubmitting} />);
    screen.getByRole("button").click();

    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    // Opened synchronously in the click, as a new window every time.
    expect(windowOpen).toHaveBeenCalledWith("about:blank", "_blank", "width=500,height=650");
    expect(storedAtOpen.sso_organization_id).toBe("1");
    expect(storedAtOpen.sso_state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(storedAtOpen.sso_nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(storedAtOpen.sso_code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);

    await waitFor(() => expect(popup.location.href).toMatch(/^https:\/\/login\.microsoftonline/));
    const url = new URL(popup.location.href);
    expect(url.pathname).toBe("/tenant-123/oauth2/v2.0/authorize");
    expect(url.searchParams.get("client_id")).toBe("client-456");
    expect(url.searchParams.get("redirect_uri")).toBe(
      `${window.location.origin}/auth/microsoft/callback`,
    );
    expect(url.searchParams.get("state")).toBe(storedAtOpen.sso_state);
    expect(url.searchParams.get("nonce")).toBe(storedAtOpen.sso_nonce);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(
      await createCodeChallenge(storedAtOpen.sso_code_verifier!),
    );
    // The verifier itself never leaves the browser in the authorize request.
    expect(popup.location.href).not.toContain(storedAtOpen.sso_code_verifier!);
    windowOpen.mockRestore();
  });

  it("clears the stored attempt when the popup is blocked", () => {
    sessionStorage.clear();
    vi.spyOn(window, "open").mockImplementation(() => null);
    renderWithProviders(<MicrosoftSignIn {...defaultProps} />);
    screen.getByRole("button").click();
    Object.values(MICROSOFT_SSO_STORAGE_KEYS).forEach((key) =>
      expect(sessionStorage.getItem(key)).toBeNull(),
    );
    vi.restoreAllMocks();
  });

  it("calls onError when popup is blocked", () => {
    vi.spyOn(window, "open").mockImplementation(() => null);
    const onError = vi.fn();
    const setIsSubmitting = vi.fn();
    renderWithProviders(
      <MicrosoftSignIn {...defaultProps} onError={onError} setIsSubmitting={setIsSubmitting} />,
    );
    screen.getByRole("button").click();
    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    expect(setIsSubmitting).toHaveBeenCalledWith(false);
    expect(onError).toHaveBeenCalledWith(
      "Popup blocked. Please allow popups for this site and try again.",
    );
    vi.restoreAllMocks();
  });

  describe("result messages", () => {
    let popup: { closed: boolean; location: { href: string }; close: () => void };

    beforeEach(() => {
      sessionStorage.clear();
      popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
      vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
    });
    afterEach(() => vi.restoreAllMocks());

    const renderAndOpen = () => {
      const setIsSubmitting = vi.fn();
      const onError = vi.fn();
      renderWithProviders(
        <MicrosoftSignIn {...defaultProps} onError={onError} setIsSubmitting={setIsSubmitting} />,
      );
      screen.getByRole("button").click();
      setIsSubmitting.mockClear();
      return { setIsSubmitting, onError };
    };

    it("accepts MICROSOFT_AUTH_SUCCESS from the popup it opened", () => {
      const { setIsSubmitting } = renderAndOpen();
      postMessageFrom(popup, {
        type: "MICROSOFT_AUTH_SUCCESS",
        session: {
          id: 1,
          roleName: "Admin",
          organizationId: 1,
          tenantId: "t1",
          isSuperAdmin: false,
        },
        expirationDate: "2026-12-31",
      });
      expect(setIsSubmitting).toHaveBeenCalledWith(false);
      expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state)).toBeNull();
    });

    it("accepts MICROSOFT_AUTH_ERROR from the popup it opened", () => {
      const { setIsSubmitting, onError } = renderAndOpen();
      postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "Sign-in was cancelled." });
      expect(setIsSubmitting).toHaveBeenCalledWith(false);
      expect(onError).toHaveBeenCalledWith("Sign-in was cancelled.");
    });

    it("ignores a same-origin message from another window, with no side effects", () => {
      const { setIsSubmitting, onError } = renderAndOpen();
      const otherWindow = { closed: false };
      postMessageFrom(otherWindow, { type: "MICROSOFT_AUTH_ERROR", error: "injected" });
      postMessageFrom(otherWindow, { type: "MICROSOFT_AUTH_SUCCESS", token: "attacker-jwt" });
      postMessageFrom(null, { type: "MICROSOFT_AUTH_SUCCESS", token: "attacker-jwt" });
      expect(onError).not.toHaveBeenCalled();
      expect(setIsSubmitting).not.toHaveBeenCalled();
      // The stored attempt is untouched.
      expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state)).not.toBeNull();
      // The real popup's result still counts afterwards.
      postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "Sign-in was cancelled." });
      expect(onError).toHaveBeenCalledWith("Sign-in was cancelled.");
    });

    it("ignores messages when no popup was opened", () => {
      const onError = vi.fn();
      renderWithProviders(<MicrosoftSignIn {...defaultProps} onError={onError} />);
      postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "test" });
      expect(onError).not.toHaveBeenCalled();
    });

    it("ignores messages from a different origin", () => {
      const { onError } = renderAndOpen();
      postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "test" }, "https://evil.com");
      expect(onError).not.toHaveBeenCalled();
    });

    it("ignores messages with unknown type", () => {
      const { onError, setIsSubmitting } = renderAndOpen();
      postMessageFrom(popup, { type: "UNKNOWN_TYPE" });
      expect(onError).not.toHaveBeenCalled();
      expect(setIsSubmitting).not.toHaveBeenCalled();
    });
  });

  it("cleans up message listener on unmount", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderWithProviders(<MicrosoftSignIn {...defaultProps} />);
    expect(addSpy).toHaveBeenCalledWith("message", expect.any(Function));
    unmount();
    expect(removeSpy).toHaveBeenCalledWith("message", expect.any(Function));
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  describe("when the popup is closed by hand", () => {
    let popup: { closed: boolean; location: { href: string }; close: () => void };

    const openPopup = (props: Partial<typeof defaultProps> = {}) => {
      const setIsSubmitting = vi.fn();
      const onError = vi.fn();
      const view = renderWithProviders(
        <MicrosoftSignIn
          {...defaultProps}
          setIsSubmitting={setIsSubmitting}
          onError={onError}
          {...props}
        />,
      );
      screen.getByRole("button").click();
      expect(setIsSubmitting).toHaveBeenLastCalledWith(true);
      return { setIsSubmitting, onError, view };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
      sessionStorage.clear();
      popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
      vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("resets the button silently after the grace period and clears this tab's attempt", () => {
      const { setIsSubmitting, onError } = openPopup();
      popup.closed = true;

      act(() => vi.advanceTimersByTime(500)); // the poll notices
      act(() => vi.advanceTimersByTime(1000)); // still inside the grace period
      expect(setIsSubmitting).not.toHaveBeenCalledWith(false);
      expect(sessionStorage.getItem(MICROSOFT_SSO_STORAGE_KEYS.state)).not.toBeNull();

      act(() => vi.advanceTimersByTime(500));
      expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
      expect(onError).not.toHaveBeenCalled();
      Object.values(MICROSOFT_SSO_STORAGE_KEYS).forEach((key) =>
        expect(sessionStorage.getItem(key)).toBeNull(),
      );
    });

    it("does not reset while the popup is open", () => {
      const { setIsSubmitting } = openPopup();
      act(() => vi.advanceTimersByTime(60_000));
      expect(setIsSubmitting).not.toHaveBeenCalledWith(false);
    });

    it("lets a result that arrives during the grace period win, and stops watching", () => {
      const { setIsSubmitting, onError } = openPopup();
      popup.closed = true;
      act(() => vi.advanceTimersByTime(500));
      postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "User cancelled" });
      expect(onError).toHaveBeenCalledWith("User cancelled");
      act(() => vi.advanceTimersByTime(10_000));
      expect(setIsSubmitting.mock.calls.filter(([value]) => value === false)).toHaveLength(1);
    });

    it("stops watching on unmount", () => {
      const { setIsSubmitting, view } = openPopup();
      view.unmount();
      popup.closed = true;
      act(() => vi.advanceTimersByTime(10_000));
      expect(setIsSubmitting).not.toHaveBeenCalledWith(false);
    });
  });
});
