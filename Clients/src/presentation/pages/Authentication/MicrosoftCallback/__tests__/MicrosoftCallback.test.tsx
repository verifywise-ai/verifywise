import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import {
  MICROSOFT_SSO_STORAGE_KEYS,
  startMicrosoftSsoAttempt,
} from "../../../../../application/utils/microsoftSso";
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
    expect(mockStartSession).toHaveBeenCalledWith(expect.any(Function), "jwt");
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

  it("clears the attempt when Microsoft returns an error", async () => {
    const attempt = startMicrosoftSsoAttempt(4);

    renderWithProviders(<MicrosoftCallback />, {
      route: callbackRoute({
        error: "access_denied",
        error_description: "The user cancelled",
        state: attempt.state,
      }),
    });

    expect(await screen.findByText("The user cancelled")).toBeInTheDocument();
    expect(mockLoginUserWithMicrosoft).not.toHaveBeenCalled();
    expectAttemptCleared();
  });
});
