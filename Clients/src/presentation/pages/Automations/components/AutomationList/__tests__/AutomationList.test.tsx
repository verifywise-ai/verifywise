import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../../test/renderWithProviders";
import AutomationList from "../index";
import type { Automation } from "../../../../../../domain/types/Automation";

vi.mock("../../AutomationHistory", () => ({ default: () => null }));

const automation = {
  id: "7",
  name: "Notify owners",
  description: "",
  isActive: true,
  trigger: null,
  actions: [],
  status: "active",
  createdAt: new Date(),
  updatedAt: new Date(),
} as unknown as Automation;

const renderList = (readOnly: boolean) =>
  renderWithProviders(
    <AutomationList
      automations={[automation]}
      selectedAutomationId={null}
      searchQuery=""
      isLoading={false}
      onSelectAutomation={vi.fn()}
      onCreateAutomation={vi.fn()}
      onDeleteAutomation={vi.fn()}
      onDiscardAutomation={vi.fn()}
      onToggleAutomation={vi.fn()}
      onSearchChange={vi.fn()}
      readOnly={readOnly}
    />,
  );

describe("AutomationList", () => {
  it("offers create, switch and delete to a user who can edit", () => {
    renderList(false);
    expect(screen.getByText("Create new automation")).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeEnabled();
    expect(screen.getByLabelText("Delete automation")).toBeInTheDocument();
  });

  it("hides create and delete and locks the switch when read-only", () => {
    renderList(true);
    expect(screen.queryByText("Create new automation")).not.toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeDisabled();
    expect(screen.queryByLabelText("Delete automation")).not.toBeInTheDocument();
  });
});
