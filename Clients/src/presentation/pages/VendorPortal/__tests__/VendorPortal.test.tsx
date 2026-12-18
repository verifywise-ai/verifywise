import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import type { PortalAssessment } from "../../../../domain/interfaces/i.vendorPortal";
import { VendorPortalError } from "../../../../infrastructure/api/vendorPortalClient";

const api = vi.hoisted(() => ({
  openPortalInvitation: vi.fn(),
  requestPortalCode: vi.fn(),
  verifyPortalCode: vi.fn(),
  getPortalAssessment: vi.fn(),
  savePortalAnswers: vi.fn(),
  submitPortalAssessment: vi.fn(),
  uploadPortalFile: vi.fn(),
  deletePortalFile: vi.fn(),
  downloadPortalFile: vi.fn(),
}));
vi.mock("../../../../application/repository/vendorPortal.repository", () => api);

import VendorPortal from "../index";

const TOKEN = "t".repeat(43);
const INVITATION = { masked_email: "j***@acme.test", code_minutes: 10 };

const assessment = (over: Partial<PortalAssessment> = {}): PortalAssessment => ({
  status: "open",
  writable: true,
  organization_name: "Northwind Bank",
  vendor_name: "Acme AI",
  questionnaire_name: "AI vendor due diligence",
  contact_name: "Jo Doe",
  due_date: "2027-01-15",
  round: 1,
  questions: {
    sections: [
      { id: "s1", title: "Company" },
      { id: "s2", title: "Security" },
    ],
    fields: [
      {
        id: "name",
        type: "text",
        label: "Legal name",
        order: 0,
        sectionId: "s1",
        required: true,
        evidence: "none",
      },
      {
        id: "policy",
        type: "text",
        label: "Security policy",
        order: 1,
        sectionId: "s2",
        required: false,
        evidence: "required",
      },
    ],
  },
  answers: {},
  clarifications: null,
  files: [],
  saved_at: null,
  submitted_at: null,
  decided_at: null,
  shared_note: null,
  ...over,
});

const open = (hash = `#${TOKEN}`) => {
  window.location.hash = hash;
  return renderWithProviders(<VendorPortal />);
};

const signIn = async () => {
  api.openPortalInvitation.mockResolvedValue(INVITATION);
  api.requestPortalCode.mockResolvedValue(INVITATION);
  api.verifyPortalCode.mockResolvedValue({
    session_token: "portal-session",
    expires_in_seconds: 7200,
  });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Send me a code" }));
  fireEvent.change(await screen.findByLabelText(/6-digit code/), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  window.location.hash = "";
});

describe("vendor portal", () => {
  it("says the link does not work without a token, and asks the server nothing", async () => {
    open("");
    expect(await screen.findByText("This link does not work")).toBeInTheDocument();
    expect(api.openPortalInvitation).not.toHaveBeenCalled();
  });

  it("says the same for a link the server does not know", async () => {
    api.openPortalInvitation.mockRejectedValue(
      new VendorPortalError(404, "invitation_not_found", ""),
    );
    open();
    expect(await screen.findByText("This link does not work")).toBeInTheDocument();
  });

  it("tells a server that cannot be reached apart from a dead link", async () => {
    api.openPortalInvitation.mockRejectedValue(new VendorPortalError(0, null, ""));
    open();
    expect(await screen.findByText("The portal cannot be reached")).toBeInTheDocument();
  });

  it("shows the masked address, sends a code and opens the questionnaire with it", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    expect(await screen.findByText("AI vendor due diligence")).toBeInTheDocument();
    expect(api.requestPortalCode).toHaveBeenCalledWith(TOKEN);
    expect(api.verifyPortalCode).toHaveBeenCalledWith(TOKEN, "123456");
    expect(api.getPortalAssessment).toHaveBeenCalledWith("portal-session");
    expect(
      screen.getByText(
        "Northwind Bank asks Acme AI to answer this questionnaire. Due January 15, 2027.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Legal name/)).toBeInTheDocument();
  });

  it("names the address the code goes to before it is sent", async () => {
    api.openPortalInvitation.mockResolvedValue(INVITATION);
    open();
    expect(
      await screen.findByText(
        "To open the questionnaire, we send a 6-digit code to j***@acme.test, the address the invitation went to.",
      ),
    ).toBeInTheDocument();
    expect(api.requestPortalCode).not.toHaveBeenCalled();
  });

  it("says a code is wrong and lets the contact try again", async () => {
    api.openPortalInvitation.mockResolvedValue(INVITATION);
    api.requestPortalCode.mockResolvedValue(INVITATION);
    api.verifyPortalCode.mockRejectedValue(
      new VendorPortalError(400, "code_wrong", "x", { remaining: 4 }),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send me a code" }));
    fireEvent.change(await screen.findByLabelText(/6-digit code/), {
      target: { value: "12ab3456" },
    });
    expect(screen.getByLabelText(/6-digit code/)).toHaveValue("123456");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("This code is not correct.")).toBeInTheDocument();
    expect(screen.getByLabelText(/6-digit code/)).toHaveValue("");
    expect(api.getPortalAssessment).not.toHaveBeenCalled();
  });

  it("offers a new code only after a minute", async () => {
    api.openPortalInvitation.mockResolvedValue(INVITATION);
    api.requestPortalCode.mockResolvedValue(INVITATION);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send me a code" }));
    const resend = await screen.findByRole("button", { name: "Send a new code" });
    expect(resend).toBeDisabled();
    expect(screen.getByText("You can ask for a new code in 60 seconds.")).toBeInTheDocument();
  });

  it("goes straight to the questionnaire with a session kept in this tab", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    await screen.findByText("AI vendor due diligence");
    vi.clearAllMocks();
    api.getPortalAssessment.mockResolvedValue(assessment());
    open();
    expect(await screen.findByText("AI vendor due diligence")).toBeInTheDocument();
    expect(api.openPortalInvitation).not.toHaveBeenCalled();
  });

  it("asks for a new code when the kept session has ended", async () => {
    api.getPortalAssessment.mockResolvedValueOnce(assessment());
    await signIn();
    await screen.findByText("AI vendor due diligence");
    api.getPortalAssessment.mockRejectedValue(new VendorPortalError(401, null, "ended"));
    open();
    expect(await screen.findAllByRole("button", { name: "Send me a code" })).not.toHaveLength(0);
    expect(sessionStorage.getItem("vw-vendor-portal-session")).toBeNull();
  });

  it("saves an answer a moment after it is written", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    api.savePortalAnswers.mockResolvedValue({ saved_at: "2026-12-18T10:00:00Z" });
    await signIn();
    const input = await screen.findByLabelText(/Legal name/);
    fireEvent.change(input, { target: { value: "Acme AI GmbH" } });
    expect(api.savePortalAnswers).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(api.savePortalAnswers).toHaveBeenCalledWith("portal-session", {
          name: { value: "Acme AI GmbH" },
        }),
      { timeout: 4000 },
    );
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("lists what is missing on the last step and does not let it be submitted", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    await screen.findByLabelText(/Legal name/);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    expect(
      await screen.findByText("These questions still need something before you can submit:"),
    ).toBeInTheDocument();
    expect(screen.getByText("This question needs an answer.")).toBeInTheDocument();
    expect(screen.getByText("This question needs a supporting file.")).toBeInTheDocument();
    fireEvent.click(
      screen.getByLabelText("I confirm that these answers are complete and correct."),
    );
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    expect(api.submitPortalAssessment).not.toHaveBeenCalled();
  });

  it("submits a complete questionnaire after the confirmation, and shows it read-only", async () => {
    const complete = assessment({
      answers: { name: { value: "Acme AI GmbH" } },
      files: [
        {
          id: 9,
          question_id: "policy",
          round: 1,
          filename: "policy.pdf",
          type: "application/pdf",
          size: 2048,
          created_at: "",
        },
      ],
    });
    api.getPortalAssessment.mockResolvedValueOnce(complete);
    api.submitPortalAssessment.mockResolvedValue({ round: 1, submitted_at: "", answers_hash: "h" });
    await signIn();
    await screen.findByLabelText(/Legal name/);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    expect(
      await screen.findByText("Every required question has an answer and the files it needs."),
    ).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Submit" });
    expect(submit).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText("I confirm that these answers are complete and correct."),
    );
    api.getPortalAssessment.mockResolvedValue({
      ...complete,
      status: "submitted",
      writable: false,
      submitted_at: "2026-12-18T10:00:00Z",
    });
    await act(async () => {
      fireEvent.click(submit);
    });
    await waitFor(() => expect(api.submitPortalAssessment).toHaveBeenCalledWith("portal-session"));
    expect(await screen.findByText("Your answers were submitted")).toBeInTheDocument();
    expect(screen.getByText("Acme AI GmbH")).toBeInTheDocument();
    expect(screen.getByText("policy.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload a file" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("shows the decision and the note shared with the vendor", async () => {
    api.getPortalAssessment.mockResolvedValue(
      assessment({
        status: "approved",
        writable: false,
        answers: { name: { value: "Acme" } },
        submitted_at: "2026-12-18T10:00:00Z",
        decided_at: "2026-12-20T10:00:00Z",
        shared_note: "Thank you, all clear.",
      }),
    );
    await signIn();
    expect(await screen.findByText("Your answers were approved")).toBeInTheDocument();
    expect(screen.getByText("Thank you, all clear.")).toBeInTheDocument();
  });

  it("refuses a file of a type the server does not take, without sending it", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    await screen.findByLabelText(/Legal name/);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const chooser = await screen.findByLabelText("Choose a file to upload");
    fireEvent.change(chooser, { target: { files: [new File(["x"], "tool.exe")] } });
    expect(
      await screen.findByText(
        "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.",
      ),
    ).toBeInTheDocument();
    expect(api.uploadPortalFile).not.toHaveBeenCalled();
  });

  it("uploads a file and lists it under its question", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    api.uploadPortalFile.mockResolvedValue({
      id: 3,
      question_id: "policy",
      round: 1,
      filename: "policy.pdf",
      type: "application/pdf",
      size: 1024,
      created_at: "",
    });
    await signIn();
    await screen.findByLabelText(/Legal name/);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const file = new File(["x"], "policy.pdf", { type: "application/pdf" });
    fireEvent.change(await screen.findByLabelText("Choose a file to upload"), {
      target: { files: [file] },
    });
    expect(await screen.findByText("policy.pdf")).toBeInTheDocument();
    expect(api.uploadPortalFile).toHaveBeenCalledWith("portal-session", "policy", file);
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  });

  it("tells the contact about the AI system only when the organization uses one", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment({ ai_processing: true }));
    await signIn();
    expect(
      await screen.findByText(/may use an AI system to help review your answers/),
    ).toBeInTheDocument();
  });

  it("says nothing about an AI system otherwise", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    await screen.findByRole("heading", { name: "AI vendor due diligence" });
    expect(screen.queryByText(/may use an AI system/)).not.toBeInTheDocument();
  });

  it("shows what the reviewer asks in a clarification round and leads to the marked question", async () => {
    api.getPortalAssessment.mockResolvedValue(
      assessment({
        round: 2,
        answers: { name: { value: "Acme AI Ltd" }, policy: { value: "ISO 27001" } },
        clarifications: {
          message: "One answer needs more detail.",
          questions: [{ questionId: "policy", message: "Which version of the policy?" }],
          requested_at: "2026-12-11T10:00:00.000Z",
        },
        files: [
          {
            id: 3,
            question_id: "policy",
            round: 1,
            filename: "policy.pdf",
            type: "application/pdf",
            size: 1024,
            created_at: "",
          },
        ],
      }),
    );
    await signIn();

    expect(
      await screen.findByText("The reviewer asks you to look at your answers again"),
    ).toBeInTheDocument();
    expect(screen.getByText("One answer needs more detail.")).toBeInTheDocument();
    // The earlier answer is filled in.
    expect(screen.getByLabelText(/Legal name/)).toHaveValue("Acme AI Ltd");

    fireEvent.click(screen.getByRole("button", { name: "Marked question 1" }));
    expect(await screen.findByText("Which version of the policy?")).toBeInTheDocument();
    expect(screen.getByLabelText(/Security policy/)).toHaveValue("ISO 27001");
    // The file of round 1 still counts, and it can no longer be removed.
    expect(screen.getByText("policy.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("shows no reviewer note in the first round", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    await signIn();
    await screen.findByLabelText(/Legal name/);
    expect(
      screen.queryByText("The reviewer asks you to look at your answers again"),
    ).not.toBeInTheDocument();
  });

  it("sends the contact back to the code when the session ends while answering", async () => {
    api.getPortalAssessment.mockResolvedValue(assessment());
    api.uploadPortalFile.mockRejectedValue(new VendorPortalError(401, null, "ended"));
    await signIn();
    await screen.findByLabelText(/Legal name/);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(await screen.findByLabelText("Choose a file to upload"), {
      target: { files: [new File(["x"], "policy.pdf")] },
    });
    expect(
      await screen.findByText("Your session has ended. Ask for a new code to continue."),
    ).toBeInTheDocument();
  });
});
