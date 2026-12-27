import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { AuditLedgerEntry } from "../../../../../application/repository/auditLedger.repository";

let mockIsSuperAdmin = false;
vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ isSuperAdmin: mockIsSuperAdmin }),
}));

const mockUpdateFeature = vi.fn();
let mockFeatureLoading = false;
let mockAuditLedgerEnabled: boolean | undefined = true;
vi.mock("../../../../../application/hooks/useFeatureSettings", () => ({
  useFeatureSettings: () => ({
    settings: { audit_ledger_enabled: mockAuditLedgerEnabled },
    isLoading: mockFeatureLoading,
    update: mockUpdateFeature,
  }),
}));

let mockTranslate: ((text: string) => string) | null = null;
vi.mock("../../../../../application/hooks/useTranslation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../../../application/hooks/useTranslation")>();
  return {
    ...actual,
    useTranslation: () => {
      const translation = actual.useTranslation();
      return mockTranslate ? { ...translation, t: mockTranslate } : translation;
    },
  };
});

const mockUpdateFilters = vi.fn();
const mockHandleChangePage = vi.fn();
const mockHandleChangeRowsPerPage = vi.fn();
const mockVerify = vi.fn();

let mockHookState: any;

vi.mock("../hooks/useAuditLedger", () => ({
  useAuditLedger: () => mockHookState,
}));

const mockExportAuditLedger = vi.fn();
vi.mock("../../../../../application/repository/auditLedger.repository", () => ({
  exportAuditLedger: (...args: unknown[]) => mockExportAuditLedger(...args),
}));

const mockStoreStatus = vi.fn();
vi.mock("../../../../../application/repository/rawPrompts.repository", () => ({
  getRawPromptStoreStatus: () => mockStoreStatus(),
}));

const mockTriggerBrowserDownload = vi.fn();
vi.mock("../../../../utils/browserDownload.utils", () => ({
  triggerBrowserDownload: (...args: unknown[]) => mockTriggerBrowserDownload(...args),
}));

import AuditLedger from "../index";
import palette from "../../../../themes/palette";

const buildEntry = (overrides: Partial<AuditLedgerEntry> = {}): AuditLedgerEntry => ({
  id: 1,
  entry_type: "event_log",
  user_id: 1,
  user_name: "Jane",
  user_surname: "Doe",
  occurred_at: "2025-01-01T00:00:00Z",
  event_type: "create",
  entity_type: "vendor",
  entity_id: 1,
  action: "create",
  field_name: null,
  old_value: null,
  new_value: null,
  description: null,
  entry_hash: "abcdefghijklmnop",
  prev_hash: "prevhash",
  ...overrides,
});

const defaultHookState = {
  entries: [buildEntry()],
  total: 1,
  isLoading: false,
  filters: { entity_type: "", entry_type: "", searchUser: "" },
  updateFilters: mockUpdateFilters,
  page: 0,
  rowsPerPage: 10,
  handleChangePage: mockHandleChangePage,
  handleChangeRowsPerPage: mockHandleChangeRowsPerPage,
  verify: mockVerify,
  verifyResult: null,
  isVerifying: false,
};

describe("AuditLedger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuperAdmin = false;
    mockFeatureLoading = false;
    mockAuditLedgerEnabled = true;
    mockTranslate = null;
    mockHookState = { ...defaultHookState };
    mockStoreStatus.mockResolvedValue({ enabled: false });
    mockUpdateFeature.mockResolvedValue({});
  });

  it("renders the enable/disable toggle and info box when enabled", async () => {
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Audit ledger")).toBeInTheDocument();
    expect(screen.getByText("Tamper-proof audit ledger")).toBeInTheDocument();
  });

  it("translates the name of the toggle", () => {
    mockTranslate = (text) => `translated ${text}`;
    renderWithProviders(<AuditLedger />);
    expect(screen.getByRole("switch", { name: "translated Audit ledger" })).toBeInTheDocument();
  });

  it("shows the disabled message and hides ledger content when disabled", () => {
    mockAuditLedgerEnabled = false;
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/The audit ledger is currently disabled/)).toBeInTheDocument();
    expect(screen.queryByText("Verify chain")).not.toBeInTheDocument();
  });

  it("calls updateFeature when the toggle is clicked", async () => {
    mockUpdateFeature.mockResolvedValue(undefined);
    renderWithProviders(<AuditLedger />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(mockUpdateFeature).toHaveBeenCalledWith({ audit_ledger_enabled: false });
    });
  });

  it("swallows errors from the toggle update", async () => {
    mockUpdateFeature.mockRejectedValue(new Error("fail"));
    renderWithProviders(<AuditLedger />);
    const toggle = screen.getByRole("switch");
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(mockUpdateFeature).toHaveBeenCalled();
    });
  });

  it("shows a loading spinner while entries are loading", () => {
    mockHookState = { ...defaultHookState, isLoading: true };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows an empty state when there are no entries", () => {
    mockHookState = { ...defaultHookState, entries: [], total: 0 };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("No audit ledger entries found.")).toBeInTheDocument();
  });

  it("offers custom field changes as an entity type filter", () => {
    renderWithProviders(<AuditLedger />);
    const combobox = document
      .getElementById("audit-entity-type")!
      .closest(".MuiInputBase-root")!
      .querySelector('[role="combobox"]') as HTMLElement;
    fireEvent.mouseDown(combobox);
    expect(screen.getByRole("option", { name: "Custom field" })).toBeInTheDocument();
  });

  it("renders a table row for each entry", () => {
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getByText("vendor")).toBeInTheDocument();
  });

  it("shows the unverified banner by default", () => {
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/Chain not yet verified/)).toBeInTheDocument();
  });

  it("shows an intact banner when verifyResult status is intact", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "intact", totalEntries: 5 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/All entries verified/)).toBeInTheDocument();
  });

  it("says which entries were not checked when the check stopped early", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "partial", totalEntries: 100000 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/Newer entries were not checked/)).toBeInTheDocument();
    expect(screen.queryByText(/All entries verified/)).not.toBeInTheDocument();
  });

  it("shows an empty ledger banner when verifyResult status is empty", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "empty", totalEntries: 0 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Ledger is empty")).toBeInTheDocument();
  });

  it("shows a tampering banner with brokenAtId when compromised", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "compromised", totalEntries: 5, brokenAtId: 42 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/hash chain broken at entry #42/)).toBeInTheDocument();
  });

  it("shows a generic tampering banner when compromised without brokenAtId", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "compromised", totalEntries: 5 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText(/hash chain integrity check failed/)).toBeInTheDocument();
  });

  it("shows a retention note when the verified chain starts after pruned records", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: {
        status: "intact",
        totalEntries: 5,
        prunedThrough: { id: 10, cutoff: "2025-03-15T00:00:00Z" },
      },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByTestId("ledger-pruned-note")).toHaveTextContent(
      /Records before .*2025.* removed by retention policy/,
    );
  });

  it("shows no retention note when nothing was pruned", () => {
    mockHookState = {
      ...defaultHookState,
      verifyResult: { status: "intact", totalEntries: 5 },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.queryByTestId("ledger-pruned-note")).not.toBeInTheDocument();
  });

  describe("locked copy", () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
    const copy = (overrides: Record<string, unknown> = {}) => ({
      enabled: true,
      exportedThrough: 40,
      copiedThroughTime: "2025-03-15T10:00:00Z",
      copiedEntryPruned: false,
      lastSuccessAt: hoursAgo(2),
      lastAttemptAt: hoursAgo(2),
      lastError: null,
      ...overrides,
    });
    const withCopy = (c: Record<string, unknown>) => {
      mockHookState = {
        ...defaultHookState,
        verifyResult: { status: "intact", totalEntries: 5, copy: c },
      };
    };

    it("says how far the copy in the locked bucket reaches", () => {
      withCopy(copy());
      renderWithProviders(<AuditLedger />);
      expect(screen.getByTestId("ledger-locked-copy")).toHaveTextContent(
        /^Copied to your locked bucket through .*2025.*\.$/,
      );
      expect(screen.queryByText(/Database cleanup waits/)).not.toBeInTheDocument();
    });

    it("says nothing was copied yet when the copy is on but has no progress", () => {
      withCopy(
        copy({
          exportedThrough: 0,
          copiedThroughTime: null,
          lastSuccessAt: null,
          lastAttemptAt: null,
        }),
      );
      renderWithProviders(<AuditLedger />);
      expect(screen.getByTestId("ledger-locked-copy")).toHaveTextContent("Nothing copied yet.");
      expect(screen.queryByText(/Database cleanup waits/)).not.toBeInTheDocument();
    });

    it("says retention removed the newest copied entry, without guessing a time", () => {
      withCopy(copy({ copiedThroughTime: null, copiedEntryPruned: true }));
      renderWithProviders(<AuditLedger />);
      expect(screen.getByTestId("ledger-locked-copy")).toHaveTextContent(
        "Copied to your locked bucket. Retention has since removed the newest copied entry.",
      );
      expect(screen.getByTestId("ledger-locked-copy")).not.toHaveTextContent("Nothing copied yet.");
    });

    it("shows nothing when the copy is off", () => {
      withCopy(copy({ enabled: false }));
      renderWithProviders(<AuditLedger />);
      expect(screen.queryByTestId("ledger-locked-copy")).not.toBeInTheDocument();
      expect(screen.queryByText(/Database cleanup waits/)).not.toBeInTheDocument();
    });

    it("warns when no copy succeeded in the last 36 hours", () => {
      withCopy(copy({ lastSuccessAt: hoursAgo(40) }));
      renderWithProviders(<AuditLedger />);
      expect(
        screen.getByText(
          "No copy in the last 36 hours. Database cleanup waits until the copy catches up.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByTestId("ledger-locked-copy")).not.toBeInTheDocument();
    });

    it("shows the last failure as stored", () => {
      withCopy(copy({ lastError: "upload to the bucket failed" }));
      renderWithProviders(<AuditLedger />);
      expect(
        screen.getByText(
          "The last copy failed: upload to the bucket failed. Database cleanup waits until the copy catches up.",
        ),
      ).toBeInTheDocument();
    });

    it("says only that the status could not be read, without a failed-copy warning", () => {
      withCopy(
        copy({
          exportedThrough: 0,
          copiedThroughTime: null,
          lastSuccessAt: null,
          lastAttemptAt: null,
          statusUnavailable: true,
        }),
      );
      renderWithProviders(<AuditLedger />);
      expect(screen.getByTestId("ledger-locked-copy")).toHaveTextContent(
        /^Could not read the copy status\.$/,
      );
      expect(screen.queryByText(/The last copy failed/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Database cleanup waits/)).not.toBeInTheDocument();
    });
  });

  it("calls verify when the Verify chain button is clicked", () => {
    renderWithProviders(<AuditLedger />);
    fireEvent.click(screen.getByText("Verify chain"));
    expect(mockVerify).toHaveBeenCalled();
  });

  it("keeps the verify button enabled for super admins", () => {
    mockIsSuperAdmin = true;
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Verify chain").closest("button")).not.toBeDisabled();
  });

  it("shows Verifying... label while verification is in progress", () => {
    mockHookState = { ...defaultHookState, isVerifying: true };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Verifying...")).toBeInTheDocument();
  });

  it("exports the current filters and downloads the returned file", async () => {
    const blob = new Blob(["a,b"], { type: "text/csv" });
    mockExportAuditLedger.mockResolvedValue({ blob, filename: "audit-ledger-2026-10-11.csv" });
    mockHookState = {
      ...defaultHookState,
      filters: { entity_type: "vendor", entry_type: "", searchUser: "" },
    };
    renderWithProviders(<AuditLedger />);
    fireEvent.click(screen.getByText("Export CSV"));
    await waitFor(() => {
      expect(mockExportAuditLedger).toHaveBeenCalledWith(
        { entity_type: "vendor", entry_type: undefined },
        expect.any(AbortSignal),
      );
      expect(mockTriggerBrowserDownload).toHaveBeenCalledWith(blob, "audit-ledger-2026-10-11.csv");
    });
  });

  it("re-enables the export button and downloads nothing when the export fails", async () => {
    mockExportAuditLedger.mockRejectedValue(new Error("fail"));
    renderWithProviders(<AuditLedger />);
    fireEvent.click(screen.getByText("Export CSV"));
    await waitFor(() => {
      expect(mockExportAuditLedger).toHaveBeenCalled();
      expect(screen.getByText("Export CSV").closest("button")).not.toBeDisabled();
    });
    expect(mockTriggerBrowserDownload).not.toHaveBeenCalled();
  });

  it("labels notification entries with a Notification chip", () => {
    mockHookState = {
      ...defaultHookState,
      entries: [buildEntry({ entry_type: "notification", event_type: "email", action: "sent" })],
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("Notification")).toBeInTheDocument();
  });

  it("offers Notification in the entry type filter", () => {
    mockHookState = {
      ...defaultHookState,
      filters: { ...defaultHookState.filters, entry_type: "notification" },
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getAllByText("Notification").length).toBeGreaterThan(0);
  });

  it("shows an unknown entry type as its raw name instead of crashing", () => {
    mockHookState = {
      ...defaultHookState,
      entries: [buildEntry({ entry_type: "future_type" as AuditLedgerEntry["entry_type"] })],
    };
    renderWithProviders(<AuditLedger />);
    expect(screen.getByText("future_type")).toBeInTheDocument();
  });

  describe("with the store of original prompts", () => {
    const toggle = () => screen.getByRole("switch", { name: "Audit ledger" });
    const REASON =
      "The audit ledger cannot be turned off while original AI Gateway prompts are kept. Switch that store off first.";

    it("disables the switch and says why while the store is on", async () => {
      mockStoreStatus.mockResolvedValue({ enabled: true });
      renderWithProviders(<AuditLedger />);
      expect(await screen.findByText(REASON)).toBeInTheDocument();
      expect(toggle()).toBeDisabled();
      const link = screen.getByRole("link", { name: "Open guardrail settings" });
      expect(link).toHaveAttribute("href", "/ai-gateway/settings/guardrails");
      expect(link).toHaveStyle({ color: palette.brand.primary });
    });

    it("leaves the switch usable when the store cannot be read", async () => {
      mockStoreStatus.mockRejectedValue(new Error("403"));
      renderWithProviders(<AuditLedger />);
      await waitFor(() => expect(mockStoreStatus).toHaveBeenCalled());
      expect(toggle()).toBeEnabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    });

    it("can still turn the ledger on", async () => {
      mockAuditLedgerEnabled = false;
      mockStoreStatus.mockResolvedValue({ enabled: true });
      renderWithProviders(<AuditLedger />);
      await waitFor(() => expect(mockStoreStatus).toHaveBeenCalled());
      expect(toggle()).toBeEnabled();
    });

    it("reads the store again after a refused change and shows the reason", async () => {
      mockStoreStatus.mockResolvedValueOnce({ enabled: false });
      mockStoreStatus.mockResolvedValue({ enabled: true });
      mockUpdateFeature.mockRejectedValue(new Error("409"));
      renderWithProviders(<AuditLedger />);
      await waitFor(() => expect(mockStoreStatus).toHaveBeenCalled());
      fireEvent.click(toggle());
      expect(await screen.findByText(REASON)).toBeInTheDocument();
      expect(toggle()).toBeDisabled();
    });
  });
});
