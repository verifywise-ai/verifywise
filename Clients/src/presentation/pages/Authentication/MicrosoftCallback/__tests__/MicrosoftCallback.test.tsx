import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import {
  MICROSOFT_SSO_STORAGE_KEYS,
  startMicrosoftSsoAttempt,
} from "../../../../../application/utils/microsoftSso";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import MicrosoftCallback from "../index";

const mockLoginUserWithMicrosoft = vi.fn();
vi.mock("../../../../../application/repository/user.repository", async () => {
  const actual = await vi.importActual("../../../../../application/repository/user.repository");
  return {
    ...actual,
    loginUserWithMicrosoft: (...args: unknown[]) => mockLoginUserWithMicrosoft(...args),
  };
});

const mockStartSession = vi.fn();
vi.mock("../../../../../application/utils/clearSession", async () => {
  const actual = await vi.importActual("../../../../../application/utils/clearSession");
  return { ...actual, startSession: (...args: unknown[]) => mockStartSession(...args) };
});

const mockNavigate = vi.fn();
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return { ...actual, useNavigate: () => mockNavigate };
});

const callbackRoute = (params: Record<string, string>) =>
  `/auth/microsoft/callback?${new URLSearchParams(params)}`;

const expectAttemptCleared = () =>
  Object.values(MICROSOFT_SSO_STORAGE_KEYS).forEach((key) =>
    expect(sessionStorage.getItem(key)).toBeNull(),
  );

describe("Microsoft sign-in callback", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockLoginUserWithMicrosoft.mockReset();
    mockStartSession.mockReset();
    mockNavigate.mockReset();
  });

  it("redeems the code with the stored verifier and nonce when the state matches", async () => {
    const attempt = startMicrosoftSsoAttempt(4);
    mockLoginUserWithMicrosoft.mockResolvedValue({ status: 202, data: { data: { token: "jwt" } } });

    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({ code: "the-code", state: attempt.state }),
    });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/"));
    expect(mockLoginUserWithMicrosoft).toHaveBeenCalledWith({
      code: "the-code",
      organizationId: 4,
      redirectUri: `${window.location.origin}/auth/microsoft/callback`,
      codeVerifier: attempt.codeVerifier,
      nonce: attempt.nonce,
    });
    expect(mockStartSession).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ id: 1, organizationId: 1 }),
    );
    expectAttemptCleared();
  });

  it("refuses a code whose state does not match, and clears the attempt", async () => {
    startMicrosoftSsoAttempt(4);

    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({ code: "attacker-code", state: "attacker-state" }),
    });

    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).not.toHaveBeenCalled();
    expectAttemptCleared();
  });

  it("refuses a code without a state", async () => {
    startMicrosoftSsoAttempt(4);

    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({ code: "attacker-code" }),
    });

    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).not.toHaveBeenCalled();
    expectAttemptCleared();
  });

  it("refuses a code when this browser started no sign-in", async () => {
    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({ code: "attacker-code", state: "attacker-state" }),
    });

    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).not.toHaveBeenCalled();
  });

  it("uses an attempt once: a second callback with the same state is refused", async () => {
    const attempt = startMicrosoftSsoAttempt(4);
    mockLoginUserWithMicrosoft.mockResolvedValue({ status: 202, data: { data: { token: "jwt" } } });
    const route = callbackRoute({ code: "the-code", state: attempt.state });

    const first = renderWithProviders(<MicrosoftCallback />, { route });
    await waitFor(() => expect(mockLoginUserWithMicrosoft).toHaveBeenCalledTimes(1));
    first.unmount();

    renderWithProviders(<MicrosoftCallback />, { route });
    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).toHaveBeenCalledTimes(1);
  });

  it("clears the attempt when Microsoft returns an error, showing a fixed sentence", async () => {
    const attempt = startMicrosoftSsoAttempt(4);

    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({
        error: "access_denied",
        error_description: "AADSTS65004: User declined to consent",
        state: attempt.state,
      }),
    });

    expect(await screen.findByText("Sign-in was cancelled.")).toBeInTheDocument();
    expect(screen.queryByText(/AADSTS65004/)).not.toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).not.toHaveBeenCalled();
    expectAttemptCleared();
  });

  describe("text from the URL", () => {
    const crafted = "Your account is locked. Call +1 555 0100 to unlock it.";
    let postMessage: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      postMessage = vi.fn();
      Object.defineProperty(window, "opener", { value: { postMessage }, configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(window, "opener", { value: null, configurable: true });
    });

    const postedErrors = () =>
      postMessage.mock.calls.map(([message]) => (message as { error?: string }).error);

    it("never renders or posts a crafted error_description, even with a valid state", async () => {
      const attempt = startMicrosoftSsoAttempt(4);
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({
          error: "made_up_error",
          error_description: crafted,
          state: attempt.state,
        }),
      });

      expect(
        await screen.findByText("Microsoft sign-in failed. Please try again."),
      ).toBeInTheDocument();
      expect(screen.queryByText(crafted)).not.toBeInTheDocument();
      expect(postedErrors()).toEqual(["Microsoft sign-in failed. Please try again."]);
    });

    it("checks the state before reading the error: a forged error link is unverified", async () => {
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({ error: "access_denied", error_description: crafted }),
      });

      expect(
        await screen.findByText("This sign-in could not be verified. Please start it again."),
      ).toBeInTheDocument();
      expect(screen.queryByText(crafted)).not.toBeInTheDocument();
      expect(postedErrors()).toEqual([
        "This sign-in could not be verified. Please start it again.",
      ]);
    });

    it.each([
      [
        "temporarily_unavailable",
        "Microsoft sign-in is temporarily unavailable. Please try again later.",
      ],
      [
        "unauthorized_client",
        "Microsoft sign-in is not set up correctly for this organization. Contact your administrator.",
      ],
    ])("maps the %s error code to a fixed sentence", async (error, sentence) => {
      const attempt = startMicrosoftSsoAttempt(4);
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({ error, error_description: crafted, state: attempt.state }),
      });
      expect(await screen.findByText(sentence)).toBeInTheDocument();
      expect(postedErrors()).toEqual([sentence]);
    });
  });

  describe("when the server refuses the sign-in", () => {
    it("shows the server's message for a 4xx", async () => {
      const attempt = startMicrosoftSsoAttempt(4);
      mockLoginUserWithMicrosoft.mockRejectedValue(
        new CustomException("Forbidden", 403, {
          message: "Forbidden",
          data: "User does not belong to the selected organization",
        }),
      );
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({ code: "the-code", state: attempt.state }),
      });
      expect(
        await screen.findByText("User does not belong to the selected organization"),
      ).toBeInTheDocument();
    });

    it("never shows a 5xx body, only the generic sentence", async () => {
      const attempt = startMicrosoftSsoAttempt(4);
      mockLoginUserWithMicrosoft.mockRejectedValue(
        new CustomException("Internal Server Error", 500, {
          message: "Internal Server Error",
          error: "connect ECONNREFUSED 10.0.0.5:5432",
        }),
      );
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({ code: "the-code", state: attempt.state }),
      });
      expect(
        await screen.findByText("Microsoft sign-in failed. Please try again."),
      ).toBeInTheDocument();
      expect(screen.queryByText(/ECONNREFUSED/)).not.toBeInTheDocument();
    });

    it("falls back to the generic sentence when there is no response", async () => {
      const attempt = startMicrosoftSsoAttempt(4);
      mockLoginUserWithMicrosoft.mockRejectedValue(new Error("Network Error"));
      renderWithProviders(<MicrosoftCallback />, {
        route: callbackRoute({ code: "the-code", state: attempt.state }),
      });
      expect(
        await screen.findByText("Microsoft sign-in failed. Please try again."),
      ).toBeInTheDocument();
    });
  });
});
