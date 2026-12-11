import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type {
  ApplyMissingResult,
  OrgUseCaseTemplate,
  UseCaseMissingItems,
} from "../../../../../domain/types/OrgUseCaseTemplate";

const repo = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  missing: vi.fn(),
  apply: vi.fn(),
}));
vi.mock("../../../../../application/repository/orgUseCaseTemplates.repository", () => ({
  listOrgUseCaseTemplates: () => repo.list(),
  createOrgUseCaseTemplate: (...args: unknown[]) => repo.create(...args),
  updateOrgUseCaseTemplate: (...args: unknown[]) => repo.update(...args),
  deleteOrgUseCaseTemplate: (...args: unknown[]) => repo.remove(...args),
  getTemplateMissingItems: (...args: unknown[]) => repo.missing(...args),
  applyTemplateMissingItems: (...args: unknown[]) => repo.apply(...args),
  getOrgTemplatesForPicker: vi.fn(),
}));

const frameworksResult = vi.hoisted(() => ({
  allFrameworks: [
    { id: 1, name: "EU AI Act", is_organizational: false },
    { id: 12, name: "NYC Local Law 144", is_organizational: false },
    { id: 2, name: "ISO 42001", is_organizational: true },
  ],
  loading: false,
}));
vi.mock("../../../../../application/hooks/useFrameworks", () => ({
  default: () => frameworksResult,
}));

import UseCaseTemplates from "../index";
import { skipReasonText } from "../ApplyMissingModal";

const risk = (id: number, name: string, sort = 0) => ({
  id,
  risk_name: name,
  risk_description: null,
  risk_category: [],
  likelihood: "Possible",
  severity: "Major",
  ai_lifecycle_phase: null,
  impact: null,
  sort_order: sort,
});

const template = (overrides: Partial<OrgUseCaseTemplate> = {}): OrgUseCaseTemplate => ({
  id: 7,
  name: "Refund agent",
  description: "Handles refunds",
  goal: null,
  target_industry: null,
  ai_risk_classification: null,
  high_risk_roles: [],
  frameworks: [{ id: 12, name: "NYC Local Law 144" }],
  risks: [risk(31, "Wrong refund", 0), risk(32, "Biased decisions", 1)],
  used_by_count: 3,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

const renderTab = () => renderWithProviders(<UseCaseTemplates />, { route: "/settings" });

describe("Use case templates settings tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the empty state with "New template"', async () => {
    repo.list.mockResolvedValue([]);
    renderTab();
    expect(
      await screen.findByText("Templates prefill a new use case with your frameworks and risks."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New template" })).toBeInTheDocument();
  });

  it("lists each template with its counts", async () => {
    repo.list.mockResolvedValue([template()]);
    renderTab();
    const row = await screen.findByTestId("use-case-template-row-7");
    expect(within(row).getByText("Refund agent")).toBeInTheDocument();
    expect(within(row).getByTestId("use-case-template-frameworks-7")).toHaveTextContent("1");
    expect(within(row).getByTestId("use-case-template-risks-7")).toHaveTextContent("2");
    expect(within(row).getByTestId("use-case-template-used-by-7")).toHaveTextContent("3");
  });

  it("search filters the list by name", async () => {
    repo.list.mockResolvedValue([
      template(),
      template({ id: 8, name: "Hiring screener", used_by_count: 0 }),
    ]);
    renderTab();
    await screen.findByTestId("use-case-template-row-8");
    fireEvent.change(screen.getByRole("textbox", { name: "Search" }), {
      target: { value: "hiring" },
    });
    expect(screen.getByTestId("use-case-template-row-8")).toBeInTheDocument();
    expect(screen.queryByTestId("use-case-template-row-7")).not.toBeInTheDocument();
  });

  it("creates a template with a framework and two risks", async () => {
    repo.list.mockResolvedValue([]);
    repo.create.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "  Refund agent " } });
    // The shared Autocomplete names its input only by id.
    const frameworks = document.getElementById("template-frameworks") as HTMLElement;
    fireEvent.mouseDown(frameworks);
    fireEvent.keyDown(frameworks, { key: "ArrowDown" });
    // Organizational frameworks are not offered.
    expect(screen.queryByRole("option", { name: "ISO 42001" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("option", { name: "NYC Local Law 144" }));

    fireEvent.click(screen.getByRole("button", { name: "Add risk" }));
    fireEvent.click(screen.getByRole("button", { name: "Add risk" }));
    const names = screen.getAllByLabelText(/^Risk name/);
    fireEvent.change(names[0], { target: { value: "Wrong refund" } });
    fireEvent.change(names[1], { target: { value: "Biased decisions" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.create).toHaveBeenCalledTimes(1));
    const input = repo.create.mock.calls[0][0];
    expect(input.name).toBe("Refund agent");
    expect(input.framework_ids).toEqual([12]);
    expect(input.risks.map((r: { risk_name: string }) => r.risk_name)).toEqual([
      "Wrong refund",
      "Biased decisions",
    ]);
    expect(input.risks[0]).not.toHaveProperty("id");
  });

  it("requires a name and a name for each risk", async () => {
    repo.list.mockResolvedValue([]);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));
    fireEvent.click(screen.getByRole("button", { name: "Add risk" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a template name")).toBeInTheDocument();
    expect(screen.getByText("Enter a risk name")).toBeInTheDocument();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("shows the server's error in the editor", async () => {
    repo.list.mockResolvedValue([]);
    repo.create.mockRejectedValue(
      new CustomException("A template with this name already exists.", 400, {
        data: "A template with this name already exists.",
      }),
    );
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Refund agent" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("A template with this name already exists."),
    ).toBeInTheDocument();
  });

  it("editing keeps risk ids", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.update.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    // Move the second risk up, then save.
    fireEvent.click(screen.getByRole("button", { name: "Move Biased decisions up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.update).toHaveBeenCalledTimes(1));
    const [id, input] = repo.update.mock.calls[0];
    expect(id).toBe(7);
    expect(input.risks.map((r: { id?: number }) => r.id)).toEqual([32, 31]);
    expect(input.framework_ids).toEqual([12]);
  });

  it("removing a risk leaves it out of the update", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.update.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    fireEvent.click(screen.getByRole("button", { name: "Remove Wrong refund" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.update).toHaveBeenCalledTimes(1));
    expect(repo.update.mock.calls[0][1].risks.map((r: { id?: number }) => r.id)).toEqual([32]);
  });

  /** Picks an option of a house Select; its id is on the hidden input beside the combobox. */
  const pick = async (id: string, option: string) => {
    const input = document.getElementById(id) as HTMLElement;
    const trigger = input.parentElement?.querySelector('[role="combobox"]') as HTMLElement;
    fireEvent.mouseDown(trigger);
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("a classification set then cleared saves as null", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.update.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    await pick("template-classification", "High risk");
    await pick("template-classification", "Not set");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.update).toHaveBeenCalledTimes(1));
    expect(repo.update.mock.calls[0][1].ai_risk_classification).toBeNull();
  });

  it("a risk's likelihood can be cleared", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.update.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    await pick("template-risk-likelihood-risk-31", "Not set");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.update).toHaveBeenCalledTimes(1));
    const [first, second] = repo.update.mock.calls[0][1].risks;
    expect(first.likelihood).toBeNull();
    expect(second.likelihood).toBe("Possible");
  });

  it("saves whitespace-only description and impact as null", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.update.mockResolvedValue(template());
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    fireEvent.click(screen.getByRole("button", { name: "Show details of Wrong refund" }));
    fireEvent.change(document.getElementById("template-risk-description-risk-31") as HTMLElement, {
      target: { value: "   " },
    });
    fireEvent.change(document.getElementById("template-risk-impact-risk-31") as HTMLElement, {
      target: { value: "  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(repo.update).toHaveBeenCalledTimes(1));
    const [first] = repo.update.mock.calls[0][1].risks;
    expect(first.risk_description).toBeNull();
    expect(first.impact).toBeNull();
  });

  it("refuses an impact longer than 255 characters on that risk", async () => {
    repo.list.mockResolvedValue([template()]);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-edit-7"));
    fireEvent.click(screen.getByRole("button", { name: "Show details of Biased decisions" }));
    fireEvent.change(document.getElementById("template-risk-impact-risk-32") as HTMLElement, {
      target: { value: "x".repeat(256) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const row = screen.getByTestId("template-risk-1");
    expect(
      await within(row).findByText("Potential impact can't be longer than 255 characters."),
    ).toBeInTheDocument();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("delete confirmation says how many use cases use it", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.remove.mockResolvedValue(undefined);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-delete-7"));
    expect(
      screen.getByText(
        "3 use cases use this template. They keep their frameworks and risks and lose only the link.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(repo.remove).toHaveBeenCalledWith(7));
  });

  const missingRows: UseCaseMissingItems[] = [
    {
      project_id: 101,
      project_title: "Refunds EU",
      owner_name: "Ada Lovelace",
      framework_ids: [12],
      template_risk_ids: [31, 32],
    },
    {
      project_id: 102,
      project_title: "Refunds US",
      owner_name: null,
      framework_ids: [],
      template_risk_ids: [32],
    },
  ];

  it('shows "N use cases are missing items" and applies the ticked items', async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue(missingRows);
    repo.apply.mockResolvedValue({ updated: 2, skipped: [] } satisfies ApplyMissingResult);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    expect(await screen.findByText("2 use cases are missing items")).toBeInTheDocument();
    expect(repo.missing).toHaveBeenCalledWith(7);
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();

    // Untick "Biased decisions" on the first use case.
    fireEvent.click(
      within(screen.getByTestId("missing-use-case-101")).getByRole("checkbox", {
        name: "Biased decisions",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add selected" }));
    await waitFor(() => expect(repo.apply).toHaveBeenCalledTimes(1));
    expect(repo.apply).toHaveBeenCalledWith(7, [
      { project_id: 101, framework_ids: [12], template_risk_ids: [31] },
      { project_id: 102, framework_ids: [], template_risk_ids: [32] },
    ]);
    expect(await screen.findByText("2 use cases updated")).toBeInTheDocument();
  });

  it("leaves out a use case with nothing ticked", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue(missingRows);
    repo.apply.mockResolvedValue({ updated: 1, skipped: [] } satisfies ApplyMissingResult);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    fireEvent.click(
      within(await screen.findByTestId("missing-use-case-102")).getByRole("checkbox", {
        name: "Biased decisions",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add selected" }));
    await waitFor(() => expect(repo.apply).toHaveBeenCalledTimes(1));
    expect(repo.apply.mock.calls[0][1]).toEqual([
      { project_id: 101, framework_ids: [12], template_risk_ids: [31, 32] },
    ]);
    expect(await screen.findByText("1 use case updated")).toBeInTheDocument();
  });

  it("shows skipped use cases with their reason after apply", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue(missingRows);
    repo.apply.mockResolvedValue({
      updated: 1,
      skipped: [
        {
          project_id: 101,
          project_title: "Refunds EU",
          reason: "approval_pending",
          frameworks_only: true,
        },
        {
          project_id: 102,
          project_title: "Refunds US",
          reason: "approval_rejected",
          frameworks_only: false,
        },
      ],
    } satisfies ApplyMissingResult);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    fireEvent.click(await screen.findByRole("button", { name: "Add selected" }));
    expect(await screen.findByText("1 use case updated")).toBeInTheDocument();
    const skipped = screen.getByTestId("apply-skipped-list");
    expect(within(skipped).getByText("Refunds EU")).toBeInTheDocument();
    expect(within(skipped).getByText("Approval pending: frameworks not added")).toBeInTheDocument();
    expect(within(skipped).getByText("Refunds US")).toBeInTheDocument();
    expect(within(skipped).getByText("Approval rejected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("apply-skipped-list")).not.toBeInTheDocument());
  });

  it("names the frameworks not added when only some of them failed", async () => {
    repo.list.mockResolvedValue([
      template({
        frameworks: [
          { id: 12, name: "NYC Local Law 144" },
          { id: 13, name: "Colorado AI Act" },
        ],
      }),
    ]);
    repo.missing.mockResolvedValue([{ ...missingRows[0], framework_ids: [12, 13] }]);
    repo.apply.mockResolvedValue({
      updated: 1,
      skipped: [
        {
          project_id: 101,
          project_title: "Refunds EU",
          reason: "failed",
          frameworks_only: true,
          framework_ids: [13],
        },
      ],
    } satisfies ApplyMissingResult);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    fireEvent.click(await screen.findByRole("button", { name: "Add selected" }));
    const skipped = await screen.findByTestId("apply-skipped-list");
    expect(
      within(skipped).getByText("Some frameworks not added: Colorado AI Act"),
    ).toBeInTheDocument();
  });

  it("words a frameworks-only failure by what the server reports", () => {
    const t = (key: string) => key;
    const name = (id: number) => (id === 12 ? "NYC Local Law 144" : `Framework ${id}`);
    const base = {
      project_id: 101,
      project_title: "Refunds EU",
      reason: "failed" as const,
      frameworks_only: true,
    };
    expect(skipReasonText(t, { ...base, framework_ids: [12] }, name, [12])).toBe(
      "Frameworks not added: NYC Local Law 144",
    );
    expect(skipReasonText(t, { ...base, framework_ids: [12] }, name, [12, 13])).toBe(
      "Some frameworks not added: NYC Local Law 144",
    );
    // An older server sends no ids.
    expect(skipReasonText(t, base, name, [12])).toBe("Could not be updated: frameworks not added");
  });

  it('"Add selected" is disabled when nothing is ticked', async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue([missingRows[1]]);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    const useCase = await screen.findByTestId("missing-use-case-102");
    expect(screen.getByRole("button", { name: "Add selected" })).toBeEnabled();
    fireEvent.click(within(useCase).getByRole("checkbox", { name: "Biased decisions" }));
    expect(screen.getByRole("button", { name: "Add selected" })).toBeDisabled();
  });

  it("shows an apply error in the modal", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue(missingRows);
    repo.apply.mockRejectedValue(
      new CustomException("A push for this template is already running.", 400, {
        data: "A push for this template is already running.",
      }),
    );
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    fireEvent.click(await screen.findByRole("button", { name: "Add selected" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A push for this template is already running.",
    );
    // The selection stays, so the Admin can try again.
    expect(screen.getByRole("button", { name: "Add selected" })).toBeInTheDocument();
  });

  it("says so when no use case is missing items", async () => {
    repo.list.mockResolvedValue([template()]);
    repo.missing.mockResolvedValue([]);
    renderTab();
    fireEvent.click(await screen.findByTestId("use-case-template-review-7"));
    expect(
      await screen.findByText("Every use case from this template has all its items."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add selected" })).not.toBeInTheDocument();
  });
});
