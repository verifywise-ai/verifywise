import { vi } from "vitest";

vi.mock("../../StepperModal", () => ({
  default: ({ isOpen, children, title, onNext }: any) =>
    isOpen ? (
      <div data-testid="stepper-modal">
        <h2>{title}</h2>
        {children}
        <button onClick={onNext}>Next</button>
      </div>
    ) : null,
}));
vi.mock("../../../button/customizable-button", () => ({
  CustomizableButton: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}));

import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import AiOrNotScreening from "../index";

describe("AiOrNotScreening", () => {
  it("renders without crashing when open", () => {
    renderWithProviders(
      <AiOrNotScreening isOpen={true} onClose={vi.fn()} onSkip={vi.fn()} onComplete={vi.fn()} />,
    );
    expect(document.body).toBeTruthy();
  });

  it("mentions templates on the intro step only", () => {
    renderWithProviders(
      <AiOrNotScreening isOpen={true} onClose={vi.fn()} onSkip={vi.fn()} onComplete={vi.fn()} />,
    );
    expect(screen.getByText("Next, you can start from a template.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Core definition test (EU AI Act)")).toBeInTheDocument();
    expect(screen.queryByText("Next, you can start from a template.")).toBeNull();
  });
});
