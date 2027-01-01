import { act, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { LANGS, setLanguage, tr } from "../../../../test/i18nHelpers";
import SubmissionPreviewModal from "../SubmissionPreviewModal";
import {
  getSubmissionPreview,
  approveSubmission,
  rejectSubmission,
  getRejectionProposal,
  escalateSubmission,
} from "../../../../application/repository/intakeForm.repository";

vi.mock("../../../../application/repository/intakeForm.repository", () => ({
  getSubmissionPreview: vi.fn(),
  approveSubmission: vi.fn(),
  rejectSubmission: vi.fn(),
  getRejectionProposal: vi.fn(),
  escalateSubmission: vi.fn(),
}));

// User 1 is a standard-lane reviewer, so Send to senior review shows when routing is on
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userId: 1, userRoleName: "Reviewer" }),
}));

function mockPreview(extra: Record<string, unknown> = {}) {
  vi.mocked(getSubmissionPreview).mockResolvedValue({
    data: {
      submission: { status: "pending" },
      riskAssessment: null,
      entityPreview: { project_title: "Hiring tool" },
      form: {
        id: 1,
        name: "Intake",
        entityType: "use_case",
        schema: {
          version: "1.0",
          fields: [{ id: "f1", label: "Title", type: "text", entityFieldMapping: "project_title" }],
        },
      },
      euAiActClassification: null,
      ...extra,
    },
  } as never);
}

function renderModal(props: {
  onApproved?: () => void;
  onRejected?: () => void;
  onChanged?: () => void;
  onClose?: () => void;
}) {
  return renderWithProviders(
    <SubmissionPreviewModal
      isOpen
      onClose={props.onClose ?? vi.fn()}
      submissionId={5}
      onApproved={props.onApproved ?? vi.fn()}
      onRejected={props.onRejected ?? vi.fn()}
      onChanged={props.onChanged ?? vi.fn()}
    />,
  );
}

function clickApprove() {
  fireEvent.click(screen.getByText("Approve and create use case"));
}

function clickReject() {
  fireEvent.click(screen.getByText("Reject this submission instead"));
  fireEvent.change(document.getElementById("reject-reason")!, {
    target: { value: "Not enough detail provided." },
  });
  fireEvent.change(document.getElementById("reject-suggested-fix")!, {
    target: { value: "Add human oversight controls and resubmit." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Reject submission" }));
}

describe("SubmissionPreviewModal review feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRejectionProposal).mockResolvedValue({
      data: {
        reason: "AI-proposed rejection reason for high risk.",
        suggestedFix: "AI-proposed fix: add oversight and policy controls.",
        source: "ai",
      },
    } as never);
  });

  it("reports approval only through onApproved", async () => {
    vi.mocked(approveSubmission).mockResolvedValue({ data: {} } as never);
    const onApproved = vi.fn();
    const onRejected = vi.fn();
    const onClose = vi.fn();
    mockPreview();
    renderModal({ onApproved, onRejected, onClose });
    await screen.findByText("Intake risk score");
    clickApprove();
    await waitFor(() => expect(onApproved).toHaveBeenCalledTimes(1));
    expect(onRejected).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reports rejection only through onRejected, never as an approval", async () => {
    vi.mocked(rejectSubmission).mockResolvedValue({ data: {} } as never);
    const onApproved = vi.fn();
    const onRejected = vi.fn();
    const onClose = vi.fn();
    mockPreview();
    renderModal({ onApproved, onRejected, onClose });
    await screen.findByText("Intake risk score");
    clickReject();
    await waitFor(() => expect(onRejected).toHaveBeenCalledTimes(1));
    expect(rejectSubmission).toHaveBeenCalledWith(
      5,
      "Not enough detail provided.",
      "Add human oversight controls and resubmit.",
    );
    expect(onApproved).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const field = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
  const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
  const openRejectForm = async (extra: Record<string, unknown> = {}) => {
    mockPreview(extra);
    const onRejected = vi.fn();
    renderModal({ onRejected });
    await screen.findByText("Intake risk score");
    fireEvent.click(screen.getByText("Reject this submission instead"));
    return onRejected;
  };
  const SENDS =
    "Sends the answers, the risk results, and policy titles and summaries to the form's AI model.";

  it("calls nothing when the reject form opens", async () => {
    await openRejectForm({ rejectionDraftUsesAi: true });
    expect(screen.getByRole("button", { name: "Draft with AI" })).toBeEnabled();
    expect(screen.getByText(SENDS)).toBeInTheDocument();
    expect(getRejectionProposal).not.toHaveBeenCalled();
    expect(field("reject-reason").value).toBe("");
  });

  it("drafts both fields on a click and lets the reviewer edit them", async () => {
    vi.mocked(rejectSubmission).mockResolvedValue({ data: {} } as never);
    const onRejected = await openRejectForm({ rejectionDraftUsesAi: true });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));

    await waitFor(() =>
      expect(field("reject-reason").value).toBe("AI-proposed rejection reason for high risk."),
    );
    expect(field("reject-suggested-fix").value).toBe(
      "AI-proposed fix: add oversight and policy controls.",
    );
    expect(vi.mocked(getRejectionProposal).mock.calls[0].slice(0, 2)).toEqual([5, true]);

    type("reject-suggested-fix", "Edited fix: document Article 14 human oversight.");
    fireEvent.click(screen.getByRole("button", { name: "Reject submission" }));

    await waitFor(() => expect(onRejected).toHaveBeenCalledTimes(1));
    expect(rejectSubmission).toHaveBeenCalledWith(
      5,
      "AI-proposed rejection reason for high risk.",
      "Edited fix: document Article 14 human oversight.",
    );
  });

  it("drafts from the risk results, without AI, for a form with no key", async () => {
    await openRejectForm({ rejectionDraftUsesAi: false });
    expect(screen.queryByText(SENDS)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Draft from risk results" }));
    await waitFor(() => expect(getRejectionProposal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(getRejectionProposal).mock.calls[0].slice(0, 2)).toEqual([5, false]);
  });

  it("keeps what the reviewer types while a draft is on its way", async () => {
    let answer: (value: unknown) => void = () => {};
    vi.mocked(getRejectionProposal).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    await openRejectForm({ rejectionDraftUsesAi: true });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    type("reject-reason", "Typed by the reviewer.");
    answer({ data: { reason: "Drafted.", suggestedFix: "Drafted fix.", source: "ai" } });

    await waitFor(() => expect(field("reject-suggested-fix").value).toBe("Drafted fix."));
    expect(field("reject-reason").value).toBe("Typed by the reviewer.");
  });

  it.each([
    ["keeps it when the AI draft fails", true, "fallback", "Typed by the reviewer."],
    ["replaces it with a good AI draft", true, "ai", "Drafted."],
    ["replaces it with a draft from the risk results", false, "fallback", "Drafted."],
  ])("text typed before the click: %s", async (_label, usesAi, source, reason) => {
    vi.mocked(getRejectionProposal).mockResolvedValueOnce({
      data: { reason: "Drafted.", suggestedFix: "Drafted fix.", source },
    } as never);
    await openRejectForm({ rejectionDraftUsesAi: usesAi });
    type("reject-reason", "Typed by the reviewer.");
    fireEvent.click(
      screen.getByRole("button", { name: usesAi ? "Draft with AI" : "Draft from risk results" }),
    );

    await waitFor(() => expect(field("reject-suggested-fix").value).toBe("Drafted fix."));
    expect(field("reject-reason").value).toBe(reason);
  });

  it("drops a draft that arrives after the reviewer rejects", async () => {
    vi.mocked(rejectSubmission).mockRejectedValueOnce(new Error("offline"));
    await openRejectForm({ rejectionDraftUsesAi: true });
    type("reject-reason", "Written by the reviewer.");
    type("reject-suggested-fix", "Fix by the reviewer.");
    let answer: (value: unknown) => void = () => {};
    vi.mocked(getRejectionProposal).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }) as never,
    );
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject submission" }));
    await screen.findByText("Failed to reject submission. Please try again.");
    expect(vi.mocked(getRejectionProposal).mock.calls[0][2]?.aborted).toBe(true);

    await act(async () =>
      answer({ data: { reason: "Late.", suggestedFix: "Late.", source: "ai" } }),
    );
    expect(field("reject-reason").value).toBe("Written by the reviewer.");
    expect(field("reject-suggested-fix").value).toBe("Fix by the reviewer.");
    expect(screen.getByRole("button", { name: "Draft with AI" })).toBeEnabled();
  });

  it("can draft again after a cancel during a draft", async () => {
    vi.mocked(getRejectionProposal).mockReturnValue(new Promise(() => {}) as never);
    await openRejectForm({ rejectionDraftUsesAi: true });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    // The modal has its own Cancel; the form's comes first.
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
    fireEvent.click(screen.getByText("Reject this submission instead"));
    expect(screen.getByRole("button", { name: "Draft with AI" })).toBeEnabled();
  });

  it("says so when drafting fails, and when the AI draft fell back to the risk results", async () => {
    vi.mocked(getRejectionProposal).mockRejectedValueOnce(new Error("offline"));
    await openRejectForm({ rejectionDraftUsesAi: true });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    expect(
      await screen.findByText("Could not draft the rejection. Try again or write both fields."),
    ).toBeInTheDocument();

    vi.mocked(getRejectionProposal).mockResolvedValueOnce({
      data: { reason: "Score 78/100.", suggestedFix: "Add safeguards.", source: "fallback" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    expect(
      await screen.findByText(
        "The AI draft failed. Empty fields were filled from the risk results.",
      ),
    ).toBeInTheDocument();
  });

  it.each(LANGS)("shows the reject form in %s", async (lang) => {
    await setLanguage(lang);
    try {
      mockPreview({ rejectionDraftUsesAi: true });
      renderModal({});
      fireEvent.click(await screen.findByText(tr(lang, "Reject this submission instead")));
      expect(await screen.findByText(tr(lang, SENDS))).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: tr(lang, "Reject submission") }));
      expect(
        await screen.findByText(tr(lang, "Please provide a reason for rejection.")),
      ).toBeInTheDocument();
      type("reject-reason", "Long enough reason.");
      type("reject-suggested-fix", "short");
      fireEvent.click(screen.getByRole("button", { name: tr(lang, "Reject submission") }));
      expect(
        await screen.findByText(tr(lang, "Suggested fix must be at least 10 characters.")),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: tr(lang, "Draft with AI") }));
      expect(
        await screen.findByText(
          tr(
            lang,
            "Pre-filled by AI from the answers, the risk results and your policies. You can edit both fields before rejecting.",
          ),
        ),
      ).toBeInTheDocument();
    } finally {
      cleanup();
      await setLanguage("en");
    }
  });

  it("blocks rejection when suggested fix is missing", async () => {
    await openRejectForm();
    type("reject-reason", "Missing required governance safeguards.");
    fireEvent.click(screen.getByRole("button", { name: "Reject submission" }));

    expect(await screen.findByText("Please provide a suggested fix.")).toBeInTheDocument();
    expect(rejectSubmission).not.toHaveBeenCalled();
  });

  it("shows an error and reports nothing when approval fails", async () => {
    vi.mocked(approveSubmission).mockRejectedValue(new Error("Network Error"));
    const onApproved = vi.fn();
    const onClose = vi.fn();
    mockPreview();
    renderModal({ onApproved, onClose });
    await screen.findByText("Intake risk score");
    clickApprove();
    expect(
      await screen.findByText("Failed to approve submission. Please try again."),
    ).toBeInTheDocument();
    expect(onApproved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows an error and reports nothing when rejection fails", async () => {
    vi.mocked(rejectSubmission).mockRejectedValue(new Error("Network Error"));
    const onApproved = vi.fn();
    const onRejected = vi.fn();
    const onClose = vi.fn();
    mockPreview();
    renderModal({ onApproved, onRejected, onClose });
    await screen.findByText("Intake risk score");
    clickReject();
    expect(
      await screen.findByText("Failed to reject submission. Please try again."),
    ).toBeInTheDocument();
    expect(onApproved).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("reports an escalation as a change, never as an approval", async () => {
    vi.mocked(escalateSubmission).mockResolvedValue({ data: {} } as never);
    const onApproved = vi.fn();
    const onRejected = vi.fn();
    const onChanged = vi.fn();
    mockPreview({
      routing: {
        lane: "standard",
        reason: "below_threshold",
        score: 20,
        threshold: 50,
        closeCallMargin: 10,
        routedAt: "2026-10-22T00:00:00.000Z",
      },
      routingEnabled: true,
      canDecide: true,
      laneReviewers: [{ id: 1, name: "Sam Standard" }],
    });
    renderModal({ onApproved, onRejected, onChanged });
    fireEvent.click(await screen.findByRole("button", { name: "Request expert review" }));
    fireEvent.change(document.getElementById("escalate-reason")!, {
      target: { value: "Touches hiring decisions." },
    });
    const sendButtons = screen.getAllByRole("button", { name: "Request expert review" });
    fireEvent.click(sendButtons[sendButtons.length - 1]);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(onApproved).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();
  });

  it("sends one approval when approve is clicked twice", async () => {
    type ApproveResult = Awaited<ReturnType<typeof approveSubmission>>;
    let resolveApprove!: (value: ApproveResult) => void;
    vi.mocked(approveSubmission).mockImplementation(
      () => new Promise<ApproveResult>((resolve) => (resolveApprove = resolve)),
    );
    mockPreview();
    renderModal({});
    await screen.findByText("Intake risk score");
    clickApprove();
    clickApprove();
    resolveApprove({ data: { customFieldSkips: [] } as never });
    await waitFor(() => expect(approveSubmission).toHaveBeenCalledTimes(1));
  });
});
