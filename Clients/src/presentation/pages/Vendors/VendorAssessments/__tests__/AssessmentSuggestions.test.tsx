import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { VendorAssessmentDetail } from "../../../../../domain/interfaces/i.vendorAssessment";
import type { VendorRiskFinding } from "../../../../../domain/interfaces/i.vendorResearch";
import { finding, formEdits } from "../../VendorResearchFindings/__tests__/fixtures";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  accept: vi.fn(),
  dismiss: vi.fn(),
  retry: vi.fn(),
}));

vi.mock("../../../../../application/repository/vendorResearch.repository", async (original) => ({
  ...(await original<object>()),
  listVendorRiskFindings: mocks.list,
  acceptVendorRiskFinding: mocks.accept,
  dismissVendorRiskFinding: mocks.dismiss,
}));
vi.mock("../../../../../application/repository/vendorAssessment.repository", async (original) => ({
  ...(await original<object>()),
  retryVendorAssessmentAnalysis: mocks.retry,
}));
vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userId: 4, userRoleName: "Admin" }),
}));
vi.mock("../../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [{ id: 4 }, { id: 9 }] }),
}));
// The vendor risk form has its own tests: the stand-in does what the form does with a preview.
vi.mock("../../../../components/Modals/NewRisk", async () => ({
  default: (await import("../../VendorResearchFindings/__tests__/vendorRiskFormStub"))
    .VendorRiskFormStub,
}));

import AssessmentSuggestions, { ANALYSIS_STALE_MS, analysisNote } from "../AssessmentSuggestions";

const NOW = Date.parse("2026-12-18T12:00:00.000Z");

const assessment = (over: Partial<VendorAssessmentDetail> = {}): VendorAssessmentDetail =>
  ({
    id: 21,
    vendor_id: 7,
    status: "submitted",
    analysis_enabled: false,
    analysis: { status: "off" },
    questions_snapshot: {
      version: "1",
      sections: [],
      fields: [
        { id: "q1", type: "select", label: "Do you train on customer data?", order: 0 },
        { id: "q2", type: "text", label: "Hosting region", order: 1 },
      ],
    },
    rounds: [{ round: 1, status: "submitted", clarifications: null, answers: {} }],
    files: [],
    ...over,
  }) as unknown as VendorAssessmentDetail;

/** A suggestion from an answer option: no rationale, and it cites the question. */
const ruleSuggestion = (over: Partial<VendorRiskFinding> = {}): VendorRiskFinding =>
  finding({
    id: 31,
    source: "questionnaire",
    run_id: null,
    assessment_id: 21,
    round: 1,
    category: "questionnaire",
    credibility: null,
    rationale: null,
    risk_description: "The vendor trains its models on customer data",
    sources: [{ questionId: "q1", quote: "Yes" }],
    ...over,
  } as Partial<VendorRiskFinding>);

const renderSection = (
  detail: VendorAssessmentDetail = assessment(),
  props: { canEdit?: boolean } = {},
) => {
  const handlers = { onNotify: vi.fn(), onRefresh: vi.fn() };
  renderWithProviders(
    <AssessmentSuggestions
      assessment={detail}
      vendors={[{ id: 7, vendor_name: "Acme AI", assignee: 9 }]}
      canEdit={props.canEdit ?? true}
      {...handlers}
    />,
  );
  return handlers;
};

beforeEach(() => {
  vi.clearAllMocks();
  formEdits.current = {};
  mocks.list.mockResolvedValue({ rows: [ruleSuggestion()], total: 1 });
});

describe("analysisNote", () => {
  const note = (
    status: NonNullable<VendorAssessmentDetail["analysis"]>["status"],
    over: Partial<VendorAssessmentDetail> = {},
    stageStartedAt?: string,
  ) =>
    analysisNote(
      {
        status: "submitted",
        analysis_enabled: true,
        analysis: { status, stageStartedAt },
        ...over,
      },
      NOW,
    );

  it("says nothing while the organization has the analysis off", () => {
    expect(note("complete", { analysis_enabled: false })).toBeNull();
    expect(note("ai_failed", { analysis_enabled: undefined })).toBeNull();
  });

  it("says a running analysis is running, and offers no second run", () => {
    const running = note("running", {}, new Date(NOW - 60_000).toISOString());
    expect(running).toMatchObject({ variant: "info", retry: false });
    expect(running?.body).toMatch(/is running/);
  });

  it("takes an analysis that started too long ago, or at no known time, for lost", () => {
    const old = new Date(NOW - ANALYSIS_STALE_MS - 1000).toISOString();
    expect(note("pending", {}, old)).toMatchObject({ variant: "warning", retry: true });
    expect(note("running")).toMatchObject({ variant: "warning", retry: true });
  });

  it("offers a run after a failure and when there was no key", () => {
    expect(note("ai_failed")).toMatchObject({ variant: "warning", retry: true });
    expect(note("ai_not_configured")?.body).toMatch(/no LLM key/);
    expect(note("ai_not_configured")?.retry).toBe(true);
  });

  it("offers a run when the switch came after the answers", () => {
    expect(note("off")).toMatchObject({ variant: "info", retry: true });
    expect(note("off", { analysis: undefined })).toMatchObject({ retry: true });
  });

  it("offers no run once the assessment is decided", () => {
    expect(note("ai_failed", { status: "approved" })?.retry).toBe(false);
    expect(note("off", { status: "approved" })).toBeNull();
  });

  it("says who wrote the suggestions when the analysis is complete", () => {
    expect(note("complete")).toMatchObject({ variant: "info", retry: false });
  });
});

describe("the suggested risks of an assessment", () => {
  it("asks for every suggestion of this assessment, decided ones too", async () => {
    renderSection();
    await screen.findByText("The vendor trains its models on customer data");
    expect(mocks.list).toHaveBeenCalledWith({ status: "all", assessmentId: 21, limit: 200 });
  });

  it("says so when no risk is suggested", async () => {
    mocks.list.mockResolvedValue({ rows: [], total: 0 });
    renderSection();
    expect(
      await screen.findByText("No risks are suggested from these answers."),
    ).toBeInTheDocument();
  });

  it("shows the failure with a way to read the list again", async () => {
    mocks.list.mockRejectedValueOnce(new Error("down"));
    renderSection();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The suggested risks could not be loaded.");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("The vendor trains its models on customer data"),
    ).toBeInTheDocument();
  });

  it("names the question a suggestion rests on, with the answer quoted", async () => {
    renderSection();
    fireEvent.click(
      await screen.findByRole("button", { name: /The vendor trains its models on customer data/ }),
    );
    expect(await screen.findByText("Do you train on customer data?")).toBeInTheDocument();
    expect(
      screen.getByText("The vendor picked an answer that carries this risk in the questionnaire."),
    ).toBeInTheDocument();
    // On the assessment itself there is nowhere else to go.
    expect(screen.queryByText("Open the assessment")).not.toBeInTheDocument();
  });

  it("says an AI suggestion is one", async () => {
    mocks.list.mockResolvedValue({
      rows: [ruleSuggestion({ rationale: "The answer names no region." })],
      total: 1,
    });
    renderSection();
    fireEvent.click(
      await screen.findByRole("button", { name: /The vendor trains its models on customer data/ }),
    );
    expect(
      await screen.findByText(
        "Suggested by AI from the vendor's answers. Check the quoted answers before you add it.",
      ),
    ).toBeInTheDocument();
  });

  it("lists what was decided apart from what is pending", async () => {
    mocks.list.mockResolvedValue({
      rows: [
        ruleSuggestion(),
        ruleSuggestion({ id: 32, status: "accepted", risk_description: "No audit report" }),
        ruleSuggestion({ id: 33, status: "dismissed", risk_description: "No SSO" }),
      ],
      total: 3,
    });
    renderSection();
    expect(await screen.findByText("Added to the register")).toBeInTheDocument();
    expect(screen.getByText("Dismissed")).toBeInTheDocument();
    expect(screen.getByText("No audit report")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Preview suggested risk" })).toHaveLength(1);
  });

  it("adds a suggestion to the register through the vendor risk form", async () => {
    mocks.accept.mockResolvedValue({ vendorRisk: { id: 90 }, finding: ruleSuggestion() });
    const { onNotify } = renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Preview suggested risk" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.accept).toHaveBeenCalledTimes(1));
    expect(mocks.accept.mock.calls[0][0]).toBe(31);
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith("success", "Risk added to the register"),
    );
  });

  it("offers no decision to someone who may not edit vendors", async () => {
    renderSection(assessment({ analysis_enabled: true, analysis: { status: "ai_failed" } }), {
      canEdit: false,
    });
    await screen.findByText("The vendor trains its models on customer data");
    expect(
      screen.queryByRole("button", { name: "Preview suggested risk" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run AI analysis" })).not.toBeInTheDocument();
  });

  it("runs the analysis again after a failure", async () => {
    mocks.retry.mockResolvedValue({ analysis: { status: "pending" } });
    const { onNotify } = renderSection(
      assessment({ analysis_enabled: true, analysis: { status: "ai_failed" } }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Run AI analysis" }));
    await waitFor(() => expect(mocks.retry).toHaveBeenCalledWith(21));
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith("success", "The AI analysis has started."),
    );
  });

  it("reports a refused run", async () => {
    mocks.retry.mockRejectedValue(new Error("The analysis is already running"));
    const { onNotify } = renderSection(
      assessment({ analysis_enabled: true, analysis: { status: "ai_failed" } }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Run AI analysis" }));
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith("error", "The analysis is already running"),
    );
  });

  it("reads the assessment again while the analysis runs", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { onRefresh } = renderSection(
        assessment({
          analysis_enabled: true,
          analysis: { status: "running", stageStartedAt: new Date().toISOString() },
        }),
      );
      await screen.findByText(/The AI analysis of the answers is running/);
      expect(onRefresh).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5000);
      expect(onRefresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
