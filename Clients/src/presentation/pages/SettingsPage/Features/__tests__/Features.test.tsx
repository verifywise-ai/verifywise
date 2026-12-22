import { screen, waitFor, fireEvent } from "@testing-library/react";
import { http, HttpResponse } from "msw/http";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";

const mockNavigate = vi.fn();
vi.mock("react-router", async () => {
  const actual: any = await vi.importActual("react-router");
  return { ...actual, useNavigate: () => mockNavigate };
});

let mockUserRoleName = "Admin";
vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: mockUserRoleName }),
}));

const mockToggleMode = vi.fn();
let mockIsQuantitative = false;
let mockModeLoading = false;

vi.mock("../../../../../application/hooks/useRiskAssessmentMode", () => ({
  useRiskAssessmentMode: () => ({
    isQuantitative: mockIsQuantitative,
    isLoading: mockModeLoading,
    toggleMode: mockToggleMode,
  }),
}));

import Features from "../index";

const riskSwitch = () => screen.getByRole("switch", { name: "Quantitative Risk Assessment" });
const APPROVER = "Require a second person to approve skills";
const settingsAnswer = (required: boolean) =>
  HttpResponse.json({ message: "OK", data: { skill_second_approver_required: required } });

describe("Features", () => {
  beforeEach(() => {
    server.use(http.get("*/api/feature-settings", () => settingsAnswer(false)));
    vi.clearAllMocks();
    mockUserRoleName = "Admin";
    mockIsQuantitative = false;
    mockModeLoading = false;
  });

  it("renders the Features heading and the Quantitative Risk Assessment card", () => {
    // Model Lifecycle and Manage-plugins entries were removed from this
    // page in the extensions refactor — Model Lifecycle now lives in the
    // extensions catalog and plugin management is gone entirely.
    renderWithProviders(<Features />);
    expect(screen.getByText("Features")).toBeInTheDocument();
    expect(screen.getByText("Quantitative Risk Assessment")).toBeInTheDocument();
  });

  it("shows the qualitative description when the mode is disabled", () => {
    renderWithProviders(<Features />);
    expect(screen.getByText(/risks use qualitative scoring only/)).toBeInTheDocument();
  });

  it("shows the quantitative description when the mode is enabled", () => {
    mockIsQuantitative = true;
    renderWithProviders(<Features />);
    expect(screen.getByText(/risks include monetary estimates/)).toBeInTheDocument();
  });

  it("shows a loading spinner while the mode is loading", async () => {
    mockModeLoading = true;
    renderWithProviders(<Features />);
    // The second approver setting has a spinner of its own until it has loaded.
    await screen.findByRole("switch", { name: APPROVER });
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows an admin-only note for non-admin roles and disables the toggle", () => {
    mockUserRoleName = "Editor";
    renderWithProviders(<Features />);
    expect(screen.getByText("Only admins can change this setting.")).toBeInTheDocument();
    expect(riskSwitch()).toBeDisabled();
  });

  it("calls toggleMode when the toggle is clicked by an admin", async () => {
    mockToggleMode.mockResolvedValue(undefined);
    renderWithProviders(<Features />);
    fireEvent.click(riskSwitch());
    await waitFor(() => {
      expect(mockToggleMode).toHaveBeenCalled();
    });
  });

  it("swallows errors from toggleMode", async () => {
    mockToggleMode.mockRejectedValue(new Error("fail"));
    renderWithProviders(<Features />);
    fireEvent.click(riskSwitch());
    await waitFor(() => {
      expect(mockToggleMode).toHaveBeenCalled();
    });
  });

  // The "Manage plugins" navigation entry was removed with the plugin
  // system. Extensions are managed at /extensions via the header
  // AppSwitcher, not from this Features page.

  it("saves the second approver switch", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch("*/api/feature-settings", async ({ request }) => {
        bodies.push(await request.json());
        return settingsAnswer(true);
      }),
    );
    renderWithProviders(<Features />);
    const toggle = await screen.findByRole("switch", { name: APPROVER });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    expect(bodies).toEqual([{ skill_second_approver_required: true }]);
  });

  it("returns the second approver switch to its old state when saving fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    server.use(http.patch("*/api/feature-settings", () => HttpResponse.json({}, { status: 500 })));
    renderWithProviders(<Features />);
    const toggle = await screen.findByRole("switch", { name: APPROVER });
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    log.mockRestore();
  });

  it("says when the second approver setting cannot be loaded", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    server.use(http.get("*/api/feature-settings", () => HttpResponse.json({}, { status: 500 })));
    renderWithProviders(<Features />);
    expect(await screen.findByText("Could not load this setting.")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: APPROVER })).toBeNull();
    log.mockRestore();
  });

  it("shows the second approver setting only to those who may change it", () => {
    mockUserRoleName = "Editor";
    renderWithProviders(<Features />);
    expect(riskSwitch()).toBeInTheDocument();
    expect(screen.queryByText(APPROVER)).toBeNull();
  });
});
