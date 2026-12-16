import { screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { UserDateFormat } from "../../../../../domain/enums/userDateFormat.enum";

/** MUI's custom Select associates the visible label with a pointer-events:none
 * hidden input; the actual clickable element is the sibling role=combobox div. */
function openCustomSelect(hiddenInputId: string) {
  const hiddenInput = document.getElementById(hiddenInputId)!;
  const combobox = hiddenInput
    .closest(".MuiInputBase-root")!
    .querySelector('[role="combobox"]') as HTMLElement;
  fireEvent.mouseDown(combobox);
}

vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userId: 1 }),
}));

// The page now consolidates create + update into a single
// updateCurrentUserPreferences({date_format, language}) call that hits
// PATCH /users/me/preferences on the server. The old
// createNewUserPreferences / updateUserPreferencesById split is gone.
const mockUpdateCurrentUserPreferences = vi.fn();
vi.mock("../../../../../application/repository/userPreferences.repository", () => ({
  updateCurrentUserPreferences: (...args: any[]) => mockUpdateCurrentUserPreferences(...args),
}));

let mockGetLanguage = vi.fn(() => "en");
const mockSetLanguage = vi.fn();
vi.mock("../../../../../i18n/domTranslator", () => ({
  setLanguage: (...args: any[]) => mockSetLanguage(...args),
  getLanguage: () => mockGetLanguage(),
  // Alerts translate their text; English is the key.
  translateKey: (key: string) => key,
}));

const mockRefreshUserPreferences = vi.fn();
let mockHookState: any;
vi.mock("../../../../../application/hooks/useUserPreferences", () => ({
  default: () => mockHookState,
}));

import Preferences from "../index";

describe("Preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLanguage = vi.fn(() => "en");
    mockHookState = {
      userPreferences: {
        date_format: UserDateFormat.DD_MM_YYYY_DASH,
        language: "en",
        theme: "light",
      },
      isDefault: false,
      loading: false,
      refreshUserPreferences: mockRefreshUserPreferences,
    };
  });

  it("shows a loading skeleton while preferences are loading", () => {
    mockHookState = { ...mockHookState, loading: true };
    const { container } = renderWithProviders(<Preferences />);
    expect(container.querySelector(".MuiSkeleton-root")).toBeTruthy();
  });

  it("renders date format and language selects once loaded", () => {
    renderWithProviders(<Preferences />);
    expect(screen.getByLabelText(/Date format/)).toBeInTheDocument();
    expect(screen.getByLabelText("Language")).toBeInTheDocument();
  });

  it("disables Save when preferences are already saved (not default)", () => {
    renderWithProviders(<Preferences />);
    expect(screen.getByText("Save").closest("button")).toBeDisabled();
  });

  it("enables Save when preferences are default (never saved before)", () => {
    mockHookState = { ...mockHookState, isDefault: true };
    renderWithProviders(<Preferences />);
    expect(screen.getByText("Save").closest("button")).not.toBeDisabled();
  });

  it("saves preferences and shows the 'set' success when isDefault is true", async () => {
    mockHookState = { ...mockHookState, isDefault: true };
    mockUpdateCurrentUserPreferences.mockResolvedValue({ id: 1 });
    const user = userEvent.setup();
    renderWithProviders(<Preferences />);

    await user.click(screen.getByText("Save").closest("button")!);

    await waitFor(() => {
      expect(mockUpdateCurrentUserPreferences).toHaveBeenCalledWith({
        date_format: UserDateFormat.DD_MM_YYYY_DASH,
        language: "en",
        parallel_agents: false,
      });
    });
    await waitFor(() => {
      expect(screen.getByText("User preferences set successfully.")).toBeInTheDocument();
    });
    expect(mockRefreshUserPreferences).toHaveBeenCalled();
  });

  it("updates preferences when a date format change is made", async () => {
    mockUpdateCurrentUserPreferences.mockResolvedValue({ id: 1 });
    const user = userEvent.setup();
    renderWithProviders(<Preferences />);

    openCustomSelect("risk-classification-input");
    const listbox = await screen.findByRole("listbox");
    await user.click(within(listbox).getByText("MM-DD-YYYY"));

    const saveButton = await waitFor(() => {
      const btn = screen.getByText("Save").closest("button")!;
      expect(btn).not.toBeDisabled();
      return btn;
    });
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockUpdateCurrentUserPreferences).toHaveBeenCalledWith({
        date_format: UserDateFormat.MM_DD_YYYY_DASH,
        language: "en",
        parallel_agents: false,
      });
    });
    await waitFor(() => {
      expect(screen.getByText("User preferences updated successfully.")).toBeInTheDocument();
    });
  });

  it("updates the language selection and applies it via setLanguage", async () => {
    mockUpdateCurrentUserPreferences.mockResolvedValue({ id: 1 });
    const user = userEvent.setup();
    renderWithProviders(<Preferences />);

    openCustomSelect("language-input");
    const listbox = await screen.findByRole("listbox");
    await user.click(within(listbox).getByText("Deutsch"));

    const saveButton = await waitFor(() => {
      const btn = screen.getByText("Save").closest("button")!;
      expect(btn).not.toBeDisabled();
      return btn;
    });
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockSetLanguage).toHaveBeenCalledWith("de");
    });
  });

  it("shows an error alert when saving fails", async () => {
    mockHookState = { ...mockHookState, isDefault: true };
    mockUpdateCurrentUserPreferences.mockRejectedValue(new Error("Server down"));
    const user = userEvent.setup();
    renderWithProviders(<Preferences />);

    await user.click(screen.getByText("Save").closest("button")!);

    await waitFor(() => {
      expect(screen.getByText("Server down")).toBeInTheDocument();
    });
  });

  it("explains parallel agents and saves the toggle with the other preferences", async () => {
    mockUpdateCurrentUserPreferences.mockResolvedValue({ id: 1 });
    const user = userEvent.setup();
    renderWithProviders(<Preferences />);

    expect(screen.getByText("Advisor")).toBeInTheDocument();
    expect(
      screen.getByText(
        "When enabled, the Advisor runs independent sub-tasks in parallel for faster answers; disable if responses seem inconsistent.",
      ),
    ).toBeInTheDocument();

    const toggle = screen.getByRole("switch", { name: "Parallel agents" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);

    const saveButton = await waitFor(() => {
      const btn = screen.getByText("Save").closest("button")!;
      expect(btn).not.toBeDisabled();
      return btn;
    });
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockUpdateCurrentUserPreferences).toHaveBeenCalledWith({
        date_format: UserDateFormat.DD_MM_YYYY_DASH,
        language: "en",
        parallel_agents: true,
      });
    });
  });

  it("shows parallel agents on when the saved preference is enabled", () => {
    mockHookState = {
      ...mockHookState,
      userPreferences: {
        date_format: UserDateFormat.DD_MM_YYYY_DASH,
        language: "en",
        theme: "light",
        parallel_agents: true,
      },
    };
    renderWithProviders(<Preferences />);
    expect(screen.getByRole("switch", { name: "Parallel agents" })).toBeChecked();
  });

  it("syncs local language when the server language differs from the stored one", async () => {
    mockGetLanguage = vi.fn(() => "en");
    mockHookState = {
      ...mockHookState,
      userPreferences: {
        date_format: UserDateFormat.DD_MM_YYYY_DASH,
        language: "fr",
        theme: "light",
      },
    };
    renderWithProviders(<Preferences />);
    await waitFor(() => {
      expect(mockSetLanguage).toHaveBeenCalledWith("fr");
    });
  });
});
