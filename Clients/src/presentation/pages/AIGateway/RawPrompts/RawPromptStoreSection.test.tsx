import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const authState = vi.hoisted(() => ({ role: "Admin" }));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: authState.role }),
}));

const ledger = vi.hoisted(() => ({ on: true, loading: false, refetch: vi.fn() }));
vi.mock("../../../../application/hooks/useFeatureSettings", () => ({
  useFeatureSettings: () => ({
    settings: { audit_ledger_enabled: ledger.on },
    isLoading: ledger.loading,
    refetch: ledger.refetch,
  }),
}));

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), put: vi.fn() },
}));

vi.mock("../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string) => date.slice(0, 10),
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import CustomException from "../../../../infrastructure/exceptions/customException";
import { modulesForPath } from "../../../../i18n/routeModules";
import { LANGS } from "../../../../test/i18nHelpers";
import palette from "../../../themes/palette";
import RawPromptStoreSection, { SWITCH_ERRORS } from "./RawPromptStoreSection";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const mockPut = apiServices.put as unknown as ReturnType<typeof vi.fn>;

const LABEL = "Keep original prompts in a restricted store";

const status = (overrides: Record<string, unknown> = {}) => ({
  enabled: false,
  key_problem: null,
  not_stored: 0,
  not_stored_at: null,
  ...overrides,
});

const answer = (...states: Record<string, unknown>[]) => {
  mockGet.mockReset();
  states.forEach((s) => mockGet.mockResolvedValueOnce({ data: status(s) }));
  mockGet.mockResolvedValue({ data: status(states[states.length - 1]) });
};

const toggle = () => screen.findByRole("switch", { name: LABEL });

const failure = (httpStatus: number, code?: string) =>
  new CustomException(
    "failed",
    httpStatus,
    code ? { detail: { message: "Gateway English text", code } } : { error: "x" },
  );

const confirmSwitchOn = async () => {
  fireEvent.click(await toggle());
  fireEvent.click(screen.getByRole("button", { name: "Switch on" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = "Admin";
  ledger.on = true;
  ledger.loading = false;
  mockPut.mockResolvedValue({ data: {} });
  answer({});
});

describe("RawPromptStoreSection", () => {
  it("shows the switch, off and enabled, when nothing is missing", async () => {
    renderWithProviders(<RawPromptStoreSection />);
    const control = await toggle();
    expect(control).not.toBeChecked();
    expect(control).toBeEnabled();
    expect(mockGet).toHaveBeenCalledWith(
      "/ai-gateway/raw-prompts/status",
      expect.objectContaining({ suppressGlobalErrorToast: true }),
    );
  });

  it("links to the retention period in the colour of the page's other links", async () => {
    answer({});
    renderWithProviders(<RawPromptStoreSection />);
    const link = await screen.findByRole("link", { name: "Set how long originals are kept" });
    expect(link).toHaveAttribute("href", "/settings/data-retention");
    expect(link).toHaveStyle({ color: palette.brand.primary });
  });

  it("shows nothing and asks nothing for another role", () => {
    authState.role = "Auditor";
    const { container } = renderWithProviders(<RawPromptStoreSection />);
    expect(container).toBeEmptyDOMElement();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first"],
    ["invalid", "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64"],
    [
      "same_as_encryption_key",
      "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY",
    ],
  ])("disables the switch when the key is %s", async (problem, text) => {
    answer({ key_problem: problem });
    renderWithProviders(<RawPromptStoreSection />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(await toggle()).toBeDisabled();
  });

  it("disables the switch while the audit ledger is off", async () => {
    ledger.on = false;
    renderWithProviders(<RawPromptStoreSection />);
    expect(await screen.findByText("Off: turn on the audit ledger first")).toBeInTheDocument();
    expect(await toggle()).toBeDisabled();
  });

  it("can still be switched off when the key disappeared", async () => {
    answer({ enabled: true, key_problem: "missing" }, {});
    renderWithProviders(<RawPromptStoreSection />);
    expect(
      await screen.findByText(
        "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway",
      ),
    ).toBeInTheDocument();
    const control = await toggle();
    expect(control).toBeEnabled();
    fireEvent.click(control);
    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        { store_raw_prompts: false },
        { suppressGlobalErrorToast: true },
      ),
    );
    await waitFor(() => expect(control).not.toBeChecked());
  });

  it.each([
    [1, "1 prompt could not be stored. Last: 2026-12-20"],
    [12, "12 prompts could not be stored. Last: 2026-12-20"],
  ])("warns that %s prompts were not stored", async (count, text) => {
    answer({ enabled: true, not_stored: count, not_stored_at: "2026-12-20T10:00:00+00:00" });
    renderWithProviders(<RawPromptStoreSection />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("asks before switching on, and says what it means", async () => {
    answer({}, { enabled: true });
    renderWithProviders(<RawPromptStoreSection />);
    fireEvent.click(await toggle());
    expect(mockPut).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    for (const text of [
      /Originals are encrypted\. Only a custom role with the permission/,
      /Prompts in the normal logs are redacted automatically/,
      /Model responses are logged as returned/,
      /If the encryption key is lost, the stored prompts are gone/,
      /The store grows quickly with agents/,
      /The audit ledger cannot be turned off while the store is on/,
    ]) {
      expect(dialog).toHaveTextContent(text);
    }
    fireEvent.click(screen.getByRole("button", { name: "Switch on" }));
    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith(
        "/ai-gateway/guardrails/settings",
        { store_raw_prompts: true },
        { suppressGlobalErrorToast: true },
      ),
    );
    await waitFor(async () => expect(await toggle()).toBeChecked());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("changes nothing when the confirmation is cancelled", async () => {
    renderWithProviders(<RawPromptStoreSection />);
    fireEvent.click(await toggle());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each([
    [403, "raw_prompt_store_admin_only"],
    [409, "audit_ledger_off"],
    [409, "raw_prompt_key_missing"],
    [409, "raw_prompt_store_busy"],
    [503, "raw_prompt_store_busy"],
    [503, "audit_ledger_unavailable"],
    [503, "raw_prompt_store_unknown"],
    [502, "raw_prompt_store_not_saved"],
  ])("explains a %s %s by its code and reads the settings again", async (httpStatus, code) => {
    mockPut.mockRejectedValue(failure(httpStatus, code));
    renderWithProviders(<RawPromptStoreSection />);
    await confirmSwitchOn();
    expect(await screen.findByRole("alert")).toHaveTextContent(SWITCH_ERRORS[code]);
    expect(screen.queryByText("Gateway English text")).not.toBeInTheDocument();
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
    expect(ledger.refetch).toHaveBeenCalled();
  });

  it("keeps the switch on screen while a failed save reads the settings again", async () => {
    // As the real hook does: loading again, with the last setting still there.
    ledger.refetch.mockImplementationOnce(() => {
      ledger.loading = true;
      return new Promise(() => {});
    });
    mockPut.mockRejectedValue(failure(409, "audit_ledger_off"));
    renderWithProviders(<RawPromptStoreSection />);
    await confirmSwitchOn();
    // The confirmation stays open until the reading ends, and hides the card from roles.
    expect(await screen.findByText(SWITCH_ERRORS.audit_ledger_off)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: LABEL, hidden: true })).toBeInTheDocument();
  });

  it("shows the true state after a time-out that was saved anyway", async () => {
    answer({}, { enabled: true });
    mockPut.mockRejectedValue(failure(502));
    renderWithProviders(<RawPromptStoreSection />);
    await confirmSwitchOn();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The change could not be confirmed. Check the switch before you try again.",
    );
    await waitFor(async () => expect(await toggle()).toBeChecked());
  });

  it("offers a retry when the state cannot be read, and shows no switch", async () => {
    mockGet.mockReset();
    mockGet.mockRejectedValueOnce(failure(502)).mockResolvedValue({ data: status() });
    renderWithProviders(<RawPromptStoreSection />);
    expect(
      await screen.findByText("The store of original prompts could not be read."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await toggle()).toBeInTheDocument();
  });

  it("says the state could not be read when the proxy answers for a gateway that is down", async () => {
    mockGet.mockReset();
    mockGet.mockResolvedValue({ data: { data: [] } });
    renderWithProviders(<RawPromptStoreSection />);
    expect(
      await screen.findByText("The store of original prompts could not be read."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("has every message in German, French and Spanish on the gateway route", async () => {
    const modules = await Promise.all(
      modulesForPath("/ai-gateway/settings/guardrails").map(
        (name) => import(`../../../../i18n/modules/${name}.ts`),
      ),
    );
    const own = await import("../../../../i18n/modules/rawPrompts");
    for (const lang of LANGS) {
      const dictionary = Object.assign({}, ...modules.map((module) => module[lang]));
      const keys = [...Object.values(SWITCH_ERRORS), ...Object.keys(own.de)];
      expect(keys.filter((key) => !dictionary[key])).toEqual([]);
    }
  });
});
