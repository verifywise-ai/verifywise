import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { VendorAssessmentSummary } from "../../../../../domain/interfaces/i.vendorAssessment";

const mocks = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("../../../../../application/repository/vendorAssessment.repository", async (original) => ({
  ...(await original<object>()),
  listVendorAssessments: mocks.list,
}));

import VendorAssessmentsList from "../VendorAssessmentsList";

const assessment = (over: Partial<VendorAssessmentSummary> = {}): VendorAssessmentSummary => ({
  id: 21,
  vendor_id: 7,
  vendor_name: "Acme AI",
  ai_app_id: null,
  ai_app_name: null,
  template_id: 3,
  template_name: "AI vendor due diligence",
  contact_name: "Jo Doe",
  contact_email: "jo@acme.test",
  status: "submitted",
  current_round: 1,
  due_date: "2999-01-01",
  sent_at: "2026-12-01T10:00:00.000Z",
  submitted_at: "2026-12-10T10:00:00.000Z",
  decided_at: null,
  decision_note: null,
  shared_note: null,
  previous_assessment_id: null,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
  invitation: { state: "active", expires_at: "2026-12-31T10:00:00.000Z", last_opened_at: null },
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("a vendor's assessments", () => {
  it("asks for this vendor only and links each assessment with its status", async () => {
    mocks.list.mockResolvedValue([
      assessment(),
      assessment({
        id: 12,
        template_name: "Last year's review",
        status: "approved",
        decided_at: "2025-12-15T10:00:00.000Z",
      }),
      assessment({ id: 30, template_name: "Late one", status: "sent", due_date: "2020-01-01" }),
    ]);
    renderWithProviders(<VendorAssessmentsList vendorId={7} />);

    const link = await screen.findByRole("link", { name: "AI vendor due diligence" });
    expect(link).toHaveAttribute("href", "/vendors/assessments/21");
    expect(mocks.list).toHaveBeenCalledWith({ vendorId: 7 });
    expect(screen.getByRole("link", { name: "Last year's review" })).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
    // Only the open assessment past its due date is overdue.
    expect(screen.getAllByText("Overdue")).toHaveLength(1);
  });

  it("says so when the vendor has none", async () => {
    mocks.list.mockResolvedValue([]);
    renderWithProviders(<VendorAssessmentsList vendorId={7} />);
    expect(await screen.findByText(/This vendor has no assessments yet/)).toBeInTheDocument();
  });

  it("offers another try when the list cannot be loaded", async () => {
    mocks.list.mockRejectedValue(new Error("down"));
    renderWithProviders(<VendorAssessmentsList vendorId={7} />);
    expect(await screen.findByText("The assessments could not be loaded.")).toBeInTheDocument();
  });
});
