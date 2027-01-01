import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import SubmissionPreviewModal from "../SubmissionPreviewModal";
import {
  getSubmissionPreview,
  approveSubmission,
} from "../../../../application/repository/intakeForm.repository";

vi.mock("../../../../application/repository/intakeForm.repository", () => ({
  getSubmissionPreview: vi.fn(),
  approveSubmission: vi.fn(),
  rejectSubmission: vi.fn(),
}));

vi.mock("../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [], isLoading: false }),
}));

vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, role: "Admin" } }),
}));

function mockProhibitedPreview() {
  vi.mocked(getSubmissionPreview).mockResolvedValue({
    data: {
      submission: { status: "pending" },
      riskAssessment: null,
      entityPreview: { project_title: "Social scorer" },
      canDecide: true,
      form: {
        id: 1,
        name: "Intake",
        entityType: "use_case",
        schema: {
          version: "1.0",
          fields: [{ id: "f1", label: "Title", type: "text", entityFieldMapping: "project_title" }],
        },
      },
      euAiActClassification: {
        questionnaire: { version: 2, questions: [] },
        answers: {},
        current: {
          level: "Prohibited",
          reasons: ["Prohibited social scoring practice"],
          roles: [],
        },
        changedSinceSubmission: false,
      },
    },
  } as never);
}

const renderModal = () =>
  renderWithProviders(
    <SubmissionPreviewModal
      isOpen
      onClose={vi.fn()}
      submissionId={5}
      onApproved={vi.fn()}
      onRejected={vi.fn()}
      onChanged={vi.fn()}
    />,
  );

describe("SubmissionPreviewModal Prohibited EU AI Act approval (#5251)", () => {
  beforeEach(() => {
    vi.mocked(approveSubmission).mockReset();
    vi.mocked(approveSubmission).mockResolvedValue({ data: {} } as never);
  });

  it("blocks approving a Prohibited intake without a written justification", async () => {
    mockProhibitedPreview();
    renderModal();

    const approveBtn = await screen.findByRole("button", { name: /approve/i });
    fireEvent.click(approveBtn);

    expect(
      await screen.findByText(
        "A justification of at least 10 characters is required to approve a prohibited use case.",
      ),
    ).toBeInTheDocument();
    expect(approveSubmission).not.toHaveBeenCalled();
  });

  it("sends prohibitedJustification when a valid justification is provided", async () => {
    mockProhibitedPreview();
    renderModal();

    const input = await screen.findByLabelText("Justification");
    fireEvent.change(input, {
      target: { value: "Approved strictly for isolated internal compliance testing" },
    });

    const approveBtn = screen.getByRole("button", { name: /approve/i });
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(approveSubmission).toHaveBeenCalledWith(
        5,
        expect.objectContaining({
          prohibitedJustification: "Approved strictly for isolated internal compliance testing",
        }),
      );
    });
  });

  describe("on a form without the EU AI Act step", () => {
    function mockMappedLevel(level: string, submission: object = { status: "pending" }) {
      vi.mocked(getSubmissionPreview).mockResolvedValue({
        data: {
          submission,
          riskAssessment: null,
          entityPreview: { ai_risk_classification: level },
          canDecide: true,
          form: {
            id: 1,
            name: "Intake",
            entityType: "use_case",
            schema: {
              version: "1.0",
              fields: [
                {
                  id: "f1",
                  label: "Risk level",
                  type: "select",
                  entityFieldMapping: "ai_risk_classification",
                },
              ],
            },
          },
          euAiActClassification: null,
        },
      } as never);
    }

    // "unacceptable" is an older answer value the server reads as Prohibited.
    it.each(["Prohibited", "unacceptable"])("asks for a justification at %s", async (level) => {
      mockMappedLevel(level);
      renderModal();
      const input = await screen.findByLabelText("Justification");
      fireEvent.click(screen.getByRole("button", { name: /approve/i }));
      expect(
        await screen.findByText(
          "A justification of at least 10 characters is required to approve a prohibited use case.",
        ),
      ).toBeInTheDocument();
      expect(approveSubmission).not.toHaveBeenCalled();

      fireEvent.change(input, { target: { value: "Approved for an internal test only" } });
      fireEvent.click(screen.getByRole("button", { name: /approve/i }));
      await waitFor(() =>
        expect(approveSubmission).toHaveBeenCalledWith(
          5,
          expect.objectContaining({
            prohibitedJustification: "Approved for an internal test only",
          }),
        ),
      );
    });

    it("follows the level as the reviewer edits it", async () => {
      mockMappedLevel("High risk");
      renderModal();
      const level = await screen.findByLabelText("Risk level");
      expect(screen.queryByLabelText("Justification")).toBeNull();
      fireEvent.change(level, { target: { value: "Prohibited" } });
      expect(screen.getByLabelText("Justification")).toBeInTheDocument();
      fireEvent.change(level, { target: { value: "High risk" } });
      fireEvent.click(screen.getByRole("button", { name: /approve/i }));
      await waitFor(() => expect(approveSubmission).toHaveBeenCalled());
      expect(vi.mocked(approveSubmission).mock.calls[0][1]).not.toHaveProperty(
        "prohibitedJustification",
      );
    });

    it("shows the saved justification on a decided submission", async () => {
      mockMappedLevel("Prohibited", {
        status: "approved",
        decisionRecord: { prohibitedJustification: "Approved for an internal test only" },
      });
      renderModal();
      expect(await screen.findByText("Approved for an internal test only")).toBeInTheDocument();
      expect(screen.queryByLabelText("Justification")).toBeNull();
    });
  });
});
