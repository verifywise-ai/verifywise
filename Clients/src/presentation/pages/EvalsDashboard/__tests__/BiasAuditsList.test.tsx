// NOTE: deepEval.mocks MUST be the first import - it exports vi.hoisted
// handles, so Vitest requires it to be imported before any other module.
import { deepEvalMocks, resetDeepEvalMocks } from "./deepEval.mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import BiasAuditsList from "../BiasAuditsList";
import type { BiasAuditSummary } from "../../../../application/repository/deepEval.repository";

// HelperIcon requires the UserGuide sidebar provider; the modal has its own
// suite (NewBiasAuditModal coverage) and only needs to open/close here.
vi.mock("../../../components/HelperIcon", () => ({
  default: () => <div data-testid="helper-icon" />,
}));
vi.mock("../NewBiasAuditModal", () => ({
  default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="new-bias-audit-modal" /> : null,
}));

const audits: BiasAuditSummary[] = [
  {
    id: "audit-1",
    orgId: "org-1",
    projectId: null,
    presetId: "nyc_ll144",
    presetName: "NYC Local Law 144",
    mode: "quantitative_audit",
    status: "completed",
    config: { systemName: "Hiring Bot" },
    results: { flags_count: 2 } as never,
    error: null,
    createdAt: "2025-06-01T10:00:00Z",
    updatedAt: "2025-06-01T10:00:00Z",
    completedAt: "2025-06-01T10:05:00Z",
    createdBy: "user-1",
    modelInventoryId: 7,
  },
  {
    id: "audit-2",
    orgId: "org-1",
    projectId: null,
    presetId: "eeoc_guidelines",
    presetName: "EEOC Guidelines",
    mode: "framework_assessment",
    status: "completed",
    config: {},
    results: { flags_count: 0 } as never,
    error: null,
    createdAt: "2025-06-02T10:00:00Z",
    updatedAt: "2025-06-02T10:00:00Z",
    completedAt: "2025-06-02T10:05:00Z",
    createdBy: "user-1",
    modelInventoryId: null,
  },
  {
    id: "audit-3",
    orgId: "org-1",
    projectId: null,
    presetId: "custom",
    presetName: "Custom audit",
    mode: "custom",
    status: "running",
    config: {},
    results: null,
    error: null,
    createdAt: "2025-06-03T10:00:00Z",
    updatedAt: "2025-06-03T10:00:00Z",
    completedAt: null,
    createdBy: "user-1",
  },
];

const renderList = (onViewAudit = vi.fn()) =>
  renderWithProviders(<BiasAuditsList orgId="org-1" onViewAudit={onViewAudit} />);

beforeEach(() => {
  resetDeepEvalMocks();
  localStorage.clear();
  deepEvalMocks.listBiasAudits.mockResolvedValue(audits);
});

describe("BiasAuditsList", () => {
  it("loads and renders one row per audit with status, mode, result and link state", async () => {
    renderList();
    expect(await screen.findByText("Hiring Bot")).toBeInTheDocument();
    // system name present: preset name rendered as the secondary line
    expect(screen.getByText("NYC Local Law 144")).toBeInTheDocument();
    // system name absent: preset name is the primary line (EEOC appears once)
    expect(screen.getByText("EEOC Guidelines")).toBeInTheDocument();
    expect(screen.getAllByText("Completed")).toHaveLength(2);
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByText("Quantitative")).toBeInTheDocument();
    expect(screen.getByText("Framework")).toBeInTheDocument();
    expect(screen.getByText("2 flags")).toBeInTheDocument();
    expect(screen.getByText("No flags")).toBeInTheDocument();
    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(screen.getAllByText("Unlinked")).toHaveLength(2);
    expect(deepEvalMocks.listBiasAudits).toHaveBeenCalledWith({ org_id: "org-1" });
  });

  it("shows the empty state when there are no audits", async () => {
    deepEvalMocks.listBiasAudits.mockResolvedValue([]);
    renderList();
    expect(
      await screen.findByText(
        "No bias audits yet. Audit your models for fairness across demographic groups.",
      ),
    ).toBeInTheDocument();
  });

  it("shows an error alert when the list fails to load", async () => {
    deepEvalMocks.listBiasAudits.mockRejectedValue(new Error("boom"));
    renderList();
    expect(await screen.findByText("Failed to load bias audits")).toBeInTheDocument();
  });

  it("filters rows by preset name and system name", async () => {
    renderList();
    await screen.findByText("Hiring Bot");
    fireEvent.change(screen.getByLabelText("Search bias audits"), {
      target: { value: "hiring" },
    });
    expect(screen.getByText("Hiring Bot")).toBeInTheDocument();
    expect(screen.queryByText("EEOC Guidelines")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search bias audits"), {
      target: { value: "eeoc" },
    });
    expect(screen.getByText("EEOC Guidelines")).toBeInTheDocument();
    expect(screen.queryByText("Hiring Bot")).not.toBeInTheDocument();
  });

  it("sorts by a column when its header is clicked", async () => {
    renderList();
    const header = await screen.findByText("FRAMEWORK");
    fireEvent.click(header);
    await waitFor(() => {
      const rows = screen.getAllByRole("row").slice(1); // skip the header row
      expect(within(rows[0]).getByText("Custom audit")).toBeInTheDocument();
    });
  });

  it("calls onViewAudit when a row is clicked", async () => {
    const onViewAudit = vi.fn();
    renderList(onViewAudit);
    fireEvent.click(await screen.findByText("Hiring Bot"));
    expect(onViewAudit).toHaveBeenCalledWith("audit-1");
  });

  it("deletes an audit after confirmation", async () => {
    renderList();
    const row = (await screen.findByText("Hiring Bot")).closest("tr")!;
    const [viewButton, deleteButton] = within(row).getAllByRole("button");
    expect(viewButton).toBeDefined();
    fireEvent.click(deleteButton);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deepEvalMocks.deleteBiasAudit).toHaveBeenCalledWith("audit-1"));
    await waitFor(() => expect(screen.queryByText("Hiring Bot")).not.toBeInTheDocument());
  });

  it("keeps the audit and shows an error alert when the delete fails", async () => {
    deepEvalMocks.deleteBiasAudit.mockRejectedValue(new Error("boom"));
    renderList();
    const row = (await screen.findByText("Hiring Bot")).closest("tr")!;
    fireEvent.click(within(row).getAllByRole("button")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByText("Failed to delete audit. Please try again."),
    ).toBeInTheDocument();
    expect(screen.getByText("Hiring Bot")).toBeInTheDocument();
  });

  it("persists the sort choice to localStorage", async () => {
    renderList();
    fireEvent.click(await screen.findByText("MODE"));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem("verifywise_bias_audits_sorting")!)).toEqual({
        key: "mode",
        direction: "asc",
      }),
    );
  });
});
