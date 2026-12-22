import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { VendorAssessmentSummary } from "../../../../../domain/interfaces/i.vendorAssessment";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  templates: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  action: vi.fn(),
  can: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("../../../../../application/repository/vendorAssessment.repository", async (original) => ({
  ...(await original<object>()),
  listVendorAssessments: mocks.list,
  listVendorQuestionnaireTemplates: mocks.templates,
  createVendorAssessment: mocks.create,
  updateVendorAssessment: mocks.update,
  runVendorAssessmentAction: mocks.action,
}));
vi.mock("../../../../../application/hooks/useCan", () => ({
  useCan: () => mocks.can(),
  useCanCheck: () => () => mocks.can(),
  usePermissionsSettled: () => true,
}));
vi.mock("../../../../../application/hooks/useAiApps", () => ({
  useAiApps: () => ({ data: { ai_apps: [], total: 0 } }),
}));
vi.mock("react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => mocks.navigate,
}));

import VendorAssessments from "../index";

const assessment = (over: Partial<VendorAssessmentSummary>): VendorAssessmentSummary => ({
  id: 1,
  vendor_id: 7,
  vendor_name: "Acme AI",
  ai_app_id: null,
  ai_app_name: null,
  template_id: 3,
  template_name: "AI vendor due diligence",
  contact_name: "Jo Doe",
  contact_email: "jo@acme.test",
  status: "sent",
  current_round: 1,
  due_date: "2999-01-01",
  sent_at: "2026-12-01T10:00:00.000Z",
  submitted_at: null,
  decided_at: null,
  decision_note: null,
  shared_note: null,
  previous_assessment_id: null,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
  invitation: { state: "active", expires_at: "2026-12-31T10:00:00.000Z", last_opened_at: null },
  ...over,
});

const VENDORS = [{ id: 7, vendor_name: "Acme AI" }];
const onNotify = vi.fn();

const renderTab = () =>
  renderWithProviders(<VendorAssessments vendors={VENDORS} onNotify={onNotify} />);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.can.mockReturnValue(true);
  mocks.templates.mockResolvedValue([
    {
      id: 3,
      name: "AI vendor due diligence",
      description: null,
      is_system: true,
      archived_at: null,
      created_by: null,
      created_at: "",
      updated_at: "",
      question_count: 30,
      assessment_count: 0,
    },
  ]);
});

describe("Assessments tab", () => {
  it("lists the assessments with their status and invitation", async () => {
    mocks.list.mockResolvedValue([
      assessment({}),
      assessment({ id: 2, vendor_name: "Beta ML", status: "in_progress", due_date: "2020-01-01" }),
    ]);
    renderTab();
    const row = (await screen.findByText("Acme AI")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Sent")).toBeInTheDocument();
    expect(within(row).getByText("Link active")).toBeInTheDocument();
    expect(within(row).queryByText("Overdue")).not.toBeInTheDocument();
    const late = screen.getByText("Beta ML").closest("tr") as HTMLElement;
    expect(within(late).getByText("In progress")).toBeInTheDocument();
    expect(within(late).getByText("Overdue")).toBeInTheDocument();
  });

  it("opens the assessment when its row is clicked", async () => {
    mocks.list.mockResolvedValue([assessment({ id: 12 })]);
    renderTab();
    fireEvent.click(await screen.findByText("Acme AI"));
    expect(mocks.navigate).toHaveBeenCalledWith("/vendors/assessments/12");
  });

  it("says how to start when there is no assessment", async () => {
    mocks.list.mockResolvedValue([]);
    renderTab();
    expect(
      await screen.findByText("No assessments yet. Send a questionnaire to a contact at a vendor."),
    ).toBeInTheDocument();
  });

  it("offers a retry when the list cannot be loaded", async () => {
    mocks.list.mockRejectedValueOnce(new Error("down")).mockResolvedValue([assessment({})]);
    renderTab();
    expect(await screen.findByText("The assessments could not be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Acme AI")).toBeInTheDocument();
  });

  it("shows no way to create or change an assessment without vendor.edit", async () => {
    mocks.can.mockReturnValue(false);
    mocks.list.mockResolvedValue([assessment({})]);
    renderTab();
    await screen.findByText("Acme AI");
    expect(screen.queryByRole("button", { name: "New assessment" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assessment actions" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Questionnaires" })).toBeInTheDocument();
  });

  it("revokes the link after a confirmation", async () => {
    mocks.list.mockResolvedValue([assessment({ id: 5 })]);
    mocks.action.mockResolvedValue(assessment({ id: 5 }));
    renderTab();
    await screen.findByText("Acme AI");
    fireEvent.click(screen.getByRole("button", { name: "Assessment actions" }));
    expect(screen.queryByText("Send to vendor")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Revoke link"));
    expect(mocks.action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revoke link" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledWith(5, "invitation/revoke"));
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith("success", "Invitation link revoked."),
    );
  });

  it("tells the user when an action is refused", async () => {
    mocks.list.mockResolvedValue([
      assessment({
        status: "draft",
        invitation: { state: "none", expires_at: null, last_opened_at: null },
      }),
    ]);
    mocks.action.mockRejectedValue({
      message: "The due date has passed. Choose a later one.",
      status: 400,
    });
    renderTab();
    await screen.findByText("Acme AI");
    fireEvent.click(screen.getByRole("button", { name: "Assessment actions" }));
    fireEvent.click(screen.getByText("Send to vendor"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith(
        "error",
        "The due date has passed. Choose a later one.",
      ),
    );
  });

  it("asks for the contact and the due date before sending a new assessment", async () => {
    mocks.list.mockResolvedValue([]);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "New assessment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    expect(await screen.findByText("Choose a vendor.")).toBeInTheDocument();
    expect(screen.getByText("Choose a questionnaire.")).toBeInTheDocument();
    expect(screen.getByText("Enter the contact's name.")).toBeInTheDocument();
    expect(screen.getByText("Enter the contact's email address.")).toBeInTheDocument();
    expect(screen.getByText("Choose a due date.")).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("needs only the vendor and the questionnaire to save a draft", async () => {
    mocks.list.mockResolvedValue([]);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "New assessment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Choose a vendor.")).toBeInTheDocument();
    expect(screen.queryByText("Choose a due date.")).not.toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
