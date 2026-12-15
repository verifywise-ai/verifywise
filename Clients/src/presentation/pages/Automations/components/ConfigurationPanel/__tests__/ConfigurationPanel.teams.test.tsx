import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../../test/renderWithProviders";
import ConfigurationPanel from "../index";
import { mockActionTemplates, mockTriggerTemplates } from "../../../data/mockData";

vi.mock("../../../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [], loading: false }),
}));

const trigger = { id: "t1", type: "risk_updated", name: "Risk", configuration: {} } as any;

function renderTeamsAction(configuration: Record<string, unknown>) {
  const action = {
    id: "a1",
    type: "send_teams_message",
    name: "Send Teams message",
    configuration: { subject: "S", body: "B", ...configuration },
  } as any;
  return renderWithProviders(
    <ConfigurationPanel
      selectedItem={action}
      selectedItemType="action"
      trigger={trigger}
      triggerTemplates={mockTriggerTemplates}
      actionTemplates={mockActionTemplates}
      onConfigurationChange={() => {}}
    />,
  );
}

describe("ConfigurationPanel: Teams webhook URL", () => {
  it("asks for the URL when none is saved", () => {
    renderTeamsAction({ webhook_url: "" });
    expect(screen.getByText(/In Teams, open the channel, choose Workflows/)).toBeInTheDocument();
  });

  it("says a URL is saved, shows only its host, and lets it be kept", () => {
    renderTeamsAction({
      webhook_url: "",
      webhook_url_set: true,
      webhook_url_hint: "https://prod-1.westus.logic.azure.com/…",
    });
    expect(
      screen.getByText(
        "A URL is saved. Leave this empty to keep it, or paste a new one to replace it.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Saved: https://prod-1.westus.logic.azure.com/…"),
    ).toBeInTheDocument();
  });

  it("flags a URL that is not from the Workflows app", () => {
    renderTeamsAction({ webhook_url: "https://example.com/hook" });
    expect(screen.getByText("Use the URL from the Teams Workflows app")).toBeInTheDocument();
  });
});
