import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { FieldEditor } from "../FieldEditor";
import { FieldPalette } from "../FieldPalette";
import { FormCanvas } from "../FormCanvas";
import { IntakeEntityType } from "../../../../domain/intake/enums";
import type { FormField } from "../types";

const TEXT: FormField = { id: "q1", type: "text", label: "Company name", order: 0 };
const NUMBER: FormField = { id: "q2", type: "number", label: "Employees", order: 1 };

const canvasProps = {
  selectedFieldId: null,
  onSelectField: vi.fn(),
  onDeleteField: vi.fn(),
  onDuplicateField: vi.fn(),
  onMoveUp: vi.fn(),
  onMoveDown: vi.fn(),
  formDescription: "",
};

// The vendor questionnaire builder (vendor assessments extension) uses the intake builder's
// components with mode="vendor". The intake builder itself must not change.
describe("builder components in vendor mode", () => {
  it("leaves the intake-only settings out of the field editor", () => {
    renderWithProviders(
      <FieldEditor
        mode="vendor"
        field={TEXT}
        allFields={[TEXT]}
        onChange={vi.fn()}
        onClose={vi.fn()}
        extraSections={<div>Vendor settings</div>}
      />,
    );
    expect(screen.getByLabelText("Label")).toBeInTheDocument();
    expect(screen.getByText("Required field")).toBeInTheDocument();
    expect(screen.getByText("Vendor settings")).toBeInTheDocument();
    expect(screen.queryByText("Guidance text")).not.toBeInTheDocument();
    expect(screen.queryByText("Entity mapping")).not.toBeInTheDocument();
    expect(screen.queryByText("Show this field only if…")).not.toBeInTheDocument();
    expect(screen.queryByText("Risk scoring")).not.toBeInTheDocument();
    expect(screen.queryByText("Min length")).not.toBeInTheDocument();
  });

  it("leaves the value limits out for a number question", () => {
    renderWithProviders(
      <FieldEditor
        mode="vendor"
        field={NUMBER}
        allFields={[NUMBER]}
        onChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByText("Min value")).not.toBeInTheDocument();
  });

  it("keeps every setting in the intake field editor, which shows no vendor settings", () => {
    renderWithProviders(
      <FieldEditor
        field={TEXT}
        allFields={[TEXT]}
        entityType={IntakeEntityType.USE_CASE}
        onChange={vi.fn()}
        onClose={vi.fn()}
        extraSections={<div>Vendor settings</div>}
      />,
    );
    expect(screen.getByText("Guidance text")).toBeInTheDocument();
    expect(screen.getByText("Entity mapping")).toBeInTheDocument();
    expect(screen.getByText("Show this field only if…")).toBeInTheDocument();
    expect(screen.getByText("Min length")).toBeInTheDocument();
    expect(screen.queryByText("Vendor settings")).not.toBeInTheDocument();
  });

  it("offers only the field types of a vendor questionnaire", () => {
    renderWithProviders(<FieldPalette mode="vendor" onAddField={vi.fn()} />);
    expect(screen.getByText("Short text")).toBeInTheDocument();
    expect(screen.getByText("Dropdown")).toBeInTheDocument();
    expect(screen.queryByText("Email")).not.toBeInTheDocument();
    expect(screen.queryByText("URL")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Advanced/ })).not.toBeInTheDocument();
  });

  it("keeps every field type in the intake palette", () => {
    renderWithProviders(<FieldPalette onAddField={vi.fn()} />);
    expect(screen.getByText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Advanced/ })).toBeInTheDocument();
  });

  it("speaks of sections and questions on the vendor canvas", () => {
    renderWithProviders(<FormCanvas {...canvasProps} mode="vendor" fields={[]} formName="" />);
    expect(screen.getByText("Untitled section")).toBeInTheDocument();
    expect(screen.getByText("Add the first question of this section")).toBeInTheDocument();
  });

  it("speaks of the form on the intake canvas", () => {
    renderWithProviders(<FormCanvas {...canvasProps} fields={[]} formName="" />);
    expect(screen.getByText("Untitled form")).toBeInTheDocument();
    expect(screen.getByText("Start building your form")).toBeInTheDocument();
  });

  it("shows the badges a builder adds to a field card", () => {
    renderWithProviders(
      <FormCanvas
        {...canvasProps}
        mode="vendor"
        fields={[TEXT]}
        formName="Security"
        renderFieldBadges={(field) => <span>{`badge for ${field.id}`}</span>}
      />,
    );
    expect(screen.getByText("badge for q1")).toBeInTheDocument();
  });
});
