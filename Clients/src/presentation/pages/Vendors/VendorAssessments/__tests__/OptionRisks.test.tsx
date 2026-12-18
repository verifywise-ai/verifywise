import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type {
  VendorQuestion,
  VendorQuestionOption,
} from "../../../../../domain/interfaces/i.vendorAssessment";
import OptionRisks, { NEW_OPTION_RISK } from "../OptionRisks";
import { draftProblems } from "../questionnaireDraft";

const OPTIONS: VendorQuestionOption[] = [
  { value: "yes", label: "Yes" },
  {
    value: "no",
    label: "No",
    risk: {
      description: "No audit report",
      impact: "Controls are unverified",
      actionPlan: "Ask for a report",
      likelihood: "Likely",
      severity: "Major",
    },
  },
];

describe("the risks of answer options in the builder", () => {
  it("gives an answer a risk to fill in when it is ticked", () => {
    const onChange = vi.fn();
    renderWithProviders(<OptionRisks options={OPTIONS} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Yes" }));
    expect(onChange).toHaveBeenCalledWith([
      { value: "yes", label: "Yes", risk: NEW_OPTION_RISK },
      OPTIONS[1],
    ]);
  });

  it("takes the risk away when the answer is unticked", () => {
    const onChange = vi.fn();
    renderWithProviders(<OptionRisks options={OPTIONS} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "No" }));
    expect(onChange).toHaveBeenCalledWith([OPTIONS[0], { value: "no", label: "No" }]);
  });

  it("shows the fields of an answer that carries a risk only, and saves what is typed", () => {
    const onChange = vi.fn();
    renderWithProviders(<OptionRisks options={OPTIONS} onChange={onChange} />);
    expect(screen.getAllByLabelText(/Risk description/)).toHaveLength(1);
    fireEvent.change(screen.getByDisplayValue("No audit report"), {
      target: { value: "No independent audit" },
    });
    expect(onChange).toHaveBeenCalledWith([
      OPTIONS[0],
      { ...OPTIONS[1], risk: { ...OPTIONS[1].risk, description: "No independent audit" } },
    ]);
  });

  it("does not let a questionnaire be saved with a risk that is not filled in", () => {
    const question = (options: VendorQuestionOption[]) =>
      ({
        id: "q1",
        type: "select",
        label: "Audited?",
        order: 0,
        evidence: "none",
        options,
      }) as VendorQuestion;
    const problem =
      "Give every suggested risk a description, an impact and an action plan, or untick the answer.";
    expect(draftProblems("Name", [], [question(OPTIONS)])).toEqual([]);
    expect(
      draftProblems("Name", [], [question([{ value: "a", label: "A", risk: NEW_OPTION_RISK }])]),
    ).toEqual([problem]);
  });
});
