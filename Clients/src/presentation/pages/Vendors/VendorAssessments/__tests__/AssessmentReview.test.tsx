import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import dayjs from "dayjs";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type {
  VendorAssessmentDetail,
  VendorAssessmentHistory,
} from "../../../../../domain/interfaces/i.vendorAssessment";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  history: vi.fn(),
  decide: vi.fn(),
  reassess: vi.fn(),
  can: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("../../../../../application/repository/vendorAssessment.repository", async (original) => ({
  ...(await original<object>()),
  getVendorAssessment: mocks.get,
  getVendorAssessmentHistory: mocks.history,
  decideVendorAssessment: mocks.decide,
  reassessVendorAssessment: mocks.reassess,
}));
vi.mock("../../../../../application/hooks/useCan", () => ({
  useCan: (key: string) => mocks.can(key),
  useCanCheck: () => (key: string) => mocks.can(key),
  usePermissionsSettled: () => true,
}));
vi.mock("../../../../../application/hooks/useVendors", () => ({
  useVendors: () => ({ data: [] }),
}));
vi.mock("../../../../../application/contexts/Extensions.context", async (original) => ({
  ...(await original<object>()),
  useExtensions: () => ({ isEnabled: () => true, loaded: true }),
}));
// The real header loads the dashboard's own buttons and help, which need the whole app.
vi.mock("../../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({
    title,
    alert,
    children,
  }: {
    title: string;
    alert?: React.ReactNode;
    children: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {alert}
      {children}
    </div>
  ),
}));
// The suggested risks have their own tests (AssessmentSuggestions.test.tsx).
vi.mock("../AssessmentSuggestions", () => ({ default: () => null }));
vi.mock("react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => mocks.navigate,
  useParams: () => ({ id: "21" }),
}));

import AssessmentDetailPage from "../AssessmentDetailPage";
import { buildDecision } from "../ReviewDecisionModal";

const QUESTIONS = {
  version: "1",
  sections: [],
  fields: [
    { id: "q1", type: "text", label: "Product name", order: 0, evidence: "none" },
    { id: "q2", type: "text", label: "Hosting region", order: 1, evidence: "optional" },
  ],
} as unknown as VendorAssessmentDetail["questions_snapshot"];

const detail = (over: Partial<VendorAssessmentDetail> = {}): VendorAssessmentDetail => ({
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
  questions_snapshot: QUESTIONS,
  rounds: [
    {
      round: 1,
      status: "submitted",
      clarifications: null,
      answers: { q1: { value: "Chatbot" }, q2: { value: "EU" } },
      submitted_at: "2026-12-10T10:00:00.000Z",
      answers_hash: "h1",
      updated_at: "2026-12-10T10:00:00.000Z",
    },
  ],
  files: [],
  ...over,
});

const NO_HISTORY: VendorAssessmentHistory = { rounds: [], earlier_assessments: [] };

/** `review` and `edit` are the two rights the page asks for. */
const rights = (granted: { review?: boolean; edit?: boolean }) =>
  mocks.can.mockImplementation((key: string) =>
    key === "vendorAssessment.review" ? Boolean(granted.review) : Boolean(granted.edit),
  );

beforeEach(() => {
  vi.clearAllMocks();
  rights({ review: true, edit: true });
  mocks.get.mockResolvedValue(detail());
  mocks.history.mockResolvedValue(NO_HISTORY);
});

describe("buildDecision", () => {
  const today = dayjs("2026-12-18");
  const form = { note: "", sharedNote: "", reviewDate: dayjs("2027-12-18"), asked: [] };

  it("builds an approval with only what was written", () => {
    expect(buildDecision("approve", { ...form, note: " fine " }, today)).toEqual({
      input: { outcome: "approve", note: "fine", reviewDate: "2027-12-18" },
    });
  });

  it("needs a next review date after today to approve", () => {
    expect(buildDecision("approve", { ...form, reviewDate: null }, today)).toEqual({
      errors: { reviewDate: "Choose the date of the next review." },
    });
    expect(buildDecision("approve", { ...form, reviewDate: today }, today)).toEqual({
      errors: { reviewDate: "Choose a date after today." },
    });
  });

  it("needs a reason to reject", () => {
    expect(buildDecision("reject", form, today)).toEqual({
      errors: { note: "Say why the assessment is rejected." },
    });
    expect(buildDecision("reject", { ...form, note: "Gaps", sharedNote: "Sorry" }, today)).toEqual({
      input: { outcome: "reject", note: "Gaps", sharedNote: "Sorry" },
    });
  });

  it("needs a message, and a text for every question added, to ask for a clarification", () => {
    expect(
      buildDecision("clarify", { ...form, asked: [{ questionId: "q2", message: " " }] }, today),
    ).toEqual({
      errors: {
        "sharedNote": "Write a message for the vendor.",
        "asked-q2": "Write what you ask.",
      },
    });
    expect(
      buildDecision(
        "clarify",
        { ...form, sharedNote: "Two points", asked: [{ questionId: "q2", message: " Where? " }] },
        today,
      ),
    ).toEqual({
      input: {
        outcome: "clarify",
        clarifications: {
          message: "Two points",
          questions: [{ questionId: "q2", message: "Where?" }],
        },
      },
    });
  });
});

describe("assessment review", () => {
  it("offers the decision to a reviewer of a submitted assessment only", async () => {
    renderWithProviders(<AssessmentDetailPage />);
    expect(
      await screen.findByText("This assessment is waiting for a decision"),
    ).toBeInTheDocument();
    for (const name of ["Approve", "Reject", "Ask to clarify"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("shows no decision to someone who may edit but not review", async () => {
    rights({ edit: true });
    renderWithProviders(<AssessmentDetailPage />);
    await screen.findByText("Chatbot");
    expect(screen.queryByText("This assessment is waiting for a decision")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("shows no decision while the vendor is still answering", async () => {
    mocks.get.mockResolvedValue(detail({ status: "in_progress", rounds: [], submitted_at: null }));
    renderWithProviders(<AssessmentDetailPage />);
    await screen.findByText(/The vendor has not submitted answers yet/);
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("approves with the next review a year ahead", async () => {
    mocks.decide.mockResolvedValue({ ...detail({ status: "approved" }), contact_notified: true });
    renderWithProviders(<AssessmentDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Approve this assessment?")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Note for the vendor/), {
      target: { value: "Thank you" },
    });
    const dialog = screen.getByRole("dialog");
    const submit = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Approve",
    ) as HTMLElement;
    fireEvent.click(submit);

    await waitFor(() => expect(mocks.decide).toHaveBeenCalledTimes(1));
    expect(mocks.decide).toHaveBeenCalledWith(21, {
      outcome: "approve",
      sharedNote: "Thank you",
      reviewDate: dayjs().add(12, "month").format("YYYY-MM-DD"),
    });
    expect(
      await screen.findByText("Assessment approved. The vendor is marked as reviewed."),
    ).toBeInTheDocument();
  });

  it("does not reject without a reason", async () => {
    renderWithProviders(<AssessmentDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    const submit = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Reject",
    ) as HTMLElement;
    fireEvent.click(submit);
    expect(await screen.findByText("Say why the assessment is rejected.")).toBeInTheDocument();
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it("warns when the decision is saved but the contact was not emailed", async () => {
    mocks.decide.mockResolvedValue({
      ...detail({ status: "clarification_requested" }),
      contact_notified: false,
    });
    renderWithProviders(<AssessmentDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask to clarify" }));
    fireEvent.change(await screen.findByLabelText(/Message for the vendor/), {
      target: { value: "One point" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() =>
      expect(mocks.decide).toHaveBeenCalledWith(21, {
        outcome: "clarify",
        clarifications: { message: "One point", questions: [] },
      }),
    );
    expect(
      await screen.findByText(/the email to the contact could not be sent/),
    ).toBeInTheDocument();
  });

  it("keeps the modal open and shows why when the server refuses", async () => {
    mocks.decide.mockRejectedValue(new Error("Only a submitted assessment can be decided."));
    renderWithProviders(<AssessmentDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask to clarify" }));
    fireEvent.change(await screen.findByLabelText(/Message for the vendor/), {
      target: { value: "One point" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(
      await screen.findByText("Only a submitted assessment can be decided."),
    ).toBeInTheDocument();
    expect(screen.getByText("Ask the vendor to clarify")).toBeInTheDocument();
  });
});

describe("assessment rounds and decisions", () => {
  it("marks what changed in a round and what the reviewer asked", async () => {
    const clarifications = {
      message: "One point to look at again",
      questions: [{ questionId: "q2", message: "Which country?" }],
      requested_by: 4,
      requested_at: "2026-12-11T10:00:00.000Z",
    };
    mocks.get.mockResolvedValue(
      detail({
        current_round: 2,
        rounds: [
          ...detail().rounds,
          {
            round: 2,
            status: "submitted",
            clarifications,
            answers: { q1: { value: "Chatbot" }, q2: { value: "Germany" } },
            submitted_at: "2026-12-12T10:00:00.000Z",
            answers_hash: "h2",
            updated_at: "2026-12-12T10:00:00.000Z",
          },
        ],
        files: [
          {
            id: 5,
            round: 1,
            question_id: "q2",
            filename: "hosting.pdf",
            type: "application/pdf",
            size: 1200,
            created_at: "",
          },
        ],
      }),
    );
    mocks.history.mockResolvedValue({
      rounds: [
        { round: 1, status: "submitted", changed_question_ids: [] },
        { round: 2, status: "submitted", changed_question_ids: ["q2"] },
      ],
      earlier_assessments: [],
    });
    renderWithProviders(<AssessmentDetailPage />);

    expect(await screen.findByText("Germany")).toBeInTheDocument();
    expect(await screen.findAllByText("Changed in this round")).toHaveLength(1);
    expect(screen.getByText("One point to look at again")).toBeInTheDocument();
    expect(screen.getByText("Which country?")).toBeInTheDocument();
    // The file sent with round 1 still belongs to the answer.
    expect(screen.getByText("hosting.pdf")).toBeInTheDocument();
    expect(screen.getByText("Sent with an earlier round")).toBeInTheDocument();
  });

  it("shows the open request while the vendor has not answered it", async () => {
    mocks.get.mockResolvedValue(
      detail({
        status: "clarification_requested",
        current_round: 2,
        rounds: [
          ...detail().rounds,
          {
            round: 2,
            status: "draft",
            clarifications: {
              message: "Please add the region",
              questions: [],
              requested_by: 4,
              requested_at: "2026-12-11T10:00:00.000Z",
            },
            answers: null,
            submitted_at: null,
            answers_hash: null,
            updated_at: "2026-12-11T10:00:00.000Z",
          },
        ],
      }),
    );
    renderWithProviders(<AssessmentDetailPage />);
    expect(await screen.findByText("Please add the region")).toBeInTheDocument();
    expect(screen.getByText(/The vendor has not answered yet/)).toBeInTheDocument();
    // Round 1 is still what staff read.
    expect(screen.getByText("EU")).toBeInTheDocument();
  });

  it("shows the decision with both notes and starts a reassessment", async () => {
    mocks.get.mockResolvedValue(
      detail({
        status: "approved",
        decided_at: "2026-12-15T10:00:00.000Z",
        decision_note: "Checked the report",
        shared_note: "Thank you",
      }),
    );
    mocks.reassess.mockResolvedValue({ id: 30 });
    renderWithProviders(<AssessmentDetailPage />);

    expect(await screen.findByText("Checked the report")).toBeInTheDocument();
    expect(screen.getByText("Thank you")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reassess" }));
    await waitFor(() => expect(mocks.reassess).toHaveBeenCalledWith(21));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/vendors/assessments/30"));
  });

  it("offers no reassessment without vendor.edit, and links the assessments before this one", async () => {
    rights({ review: true });
    mocks.get.mockResolvedValue(
      detail({
        status: "rejected",
        decided_at: "2026-12-15T10:00:00.000Z",
        previous_assessment_id: 12,
      }),
    );
    mocks.history.mockResolvedValue({
      rounds: [],
      earlier_assessments: [
        {
          id: 12,
          template_name: "Last year's review",
          status: "approved",
          sent_at: null,
          submitted_at: null,
          decided_at: "2025-12-15T10:00:00.000Z",
          created_at: "2025-12-01T10:00:00.000Z",
        },
      ],
    });
    renderWithProviders(<AssessmentDetailPage />);
    const link = await screen.findByRole("link", { name: "Last year's review" });
    expect(link).toHaveAttribute("href", "/vendors/assessments/12");
    expect(screen.queryByRole("button", { name: "Reassess" })).not.toBeInTheDocument();
  });
});
