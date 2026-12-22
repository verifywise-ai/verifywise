import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { de, es, fr } from "../../../../i18n/modules/vendorPortal";
import { de as commonDe, es as commonEs, fr as commonFr } from "../../../../i18n/modules/common";
import { VendorPortalError } from "../../../../infrastructure/api/vendorPortalClient";
import QuestionnaireForm from "../QuestionnaireForm";
import { signInErrorText } from "../SignIn";

// The portal route loads the common dictionary and the portal's own, nothing else: a string
// that is only in a staff dictionary would stay English for a vendor contact.
const PORTAL = {
  de: { ...commonDe, ...de },
  fr: { ...commonFr, ...fr },
  es: { ...commonEs, ...es },
};

const SENTENCES = [
  "Vendor portal",
  "This link does not work",
  "The portal cannot be reached",
  "Check your connection and reload the page.",
  "Your session has ended. Ask for a new code to continue.",
  "Your answers were submitted",
  "Your answers were approved",
  "Your answers were not accepted",
  "Confirm it is you",
  "Enter your code",
  "Send me a code",
  "Send a new code",
  "This code is not correct.",
  "Too many wrong codes. Ask for a new code.",
  "This code no longer works. Ask for a new code.",
  "Too many codes were sent. Try again in an hour.",
  "The email could not be sent. Try again in a few minutes.",
  "Something went wrong. Try again.",
  "This file type is not accepted. Upload a PDF, PNG, JPG, DOCX, XLSX, TXT or CSV file.",
  "This file is larger than 10 MB.",
  "The files of this questionnaire together are over the limit of 100 MB.",
  "The file could not be uploaded. Try again.",
  "A question takes at most 10 files.",
  "Supporting files (required)",
  "Supporting files (optional)",
  "Upload a file",
  "Download",
  "Remove",
  "This question needs an answer.",
  "This question needs a supporting file.",
  "This answer is not valid.",
  "Saving...",
  "Saved",
  "Not saved. Your next change is saved again.",
  "Review and submit",
  "Questions",
  "{answered} of {total} questions answered",
  "After you submit, the answers and files can no longer be changed unless you are asked to clarify something.",
  "I confirm that these answers are complete and correct.",
  "Your answers could not be saved, so nothing was submitted. Try again.",
  "Some questions still need an answer or a file. They are listed above.",
  "The questionnaire could not be submitted. Try again.",
  "Submit",
  "Back",
  "Next",
  "Review",
  "Add a note",
  "Not answered",
  "Yes",
  "No",
  "This field is required",
  "Select an option",
];

describe("vendor portal text", () => {
  it.each(["de", "fr", "es"] as const)("is in the dictionaries the portal loads for %s", (lang) => {
    expect(SENTENCES.filter((sentence) => !PORTAL[lang][sentence])).toEqual([]);
  });

  it("names a sign-in refusal by its code, in the portal's own words", () => {
    expect(signInErrorText(new VendorPortalError(400, "code_locked", "server text"))).toBe(
      "Too many wrong codes. Ask for a new code.",
    );
    expect(signInErrorText(new VendorPortalError(418, "new_code", "Server says so"))).toBe(
      "Server says so",
    );
    expect(signInErrorText(new VendorPortalError(0, null, ""))).toBe(
      "Something went wrong. Try again.",
    );
    expect(signInErrorText(new Error("boom"))).toBe("Something went wrong. Try again.");
  });
});

describe("questionnaire preview", () => {
  it("shows the questions and saves, uploads and submits nothing", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderWithProviders(
      <QuestionnaireForm
        preview
        round={1}
        answers={{}}
        files={[]}
        questions={{
          sections: [],
          fields: [
            {
              id: "policy",
              type: "text",
              label: "Security policy",
              order: 0,
              required: true,
              evidence: "required",
              evidenceHint: "Your latest policy",
            },
          ],
        }}
      />,
    );
    expect(screen.getByLabelText(/Security policy/)).toBeInTheDocument();
    expect(screen.getByText("Preview: nothing is saved")).toBeInTheDocument();
    expect(screen.getByText("Your latest policy")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload a file" })).toBeDisabled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
