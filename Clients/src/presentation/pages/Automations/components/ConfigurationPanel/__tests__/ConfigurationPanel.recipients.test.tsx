import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../../test/renderWithProviders";
import ConfigurationPanel from "../index";
import { mockActionTemplates, mockTriggerTemplates } from "../../../data/mockData";

vi.mock("../../../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [], loading: false }),
}));

it("shows a recipient who is not a member", () => {
  renderWithProviders(
    <ConfigurationPanel
      selectedItem={
        {
          id: "a1",
          type: "send_email",
          name: "Send Email",
          configuration: { to: ["auditor@partner.example"], subject: "S", body: "B" },
        } as any
      }
      selectedItemType="action"
      trigger={{ id: "t1", type: "risk_updated", name: "Risk", configuration: {} } as any}
      triggerTemplates={mockTriggerTemplates}
      actionTemplates={mockActionTemplates}
      onConfigurationChange={() => {}}
    />,
  );

  expect(screen.getByText("auditor@partner.example")).toBeInTheDocument();
});
