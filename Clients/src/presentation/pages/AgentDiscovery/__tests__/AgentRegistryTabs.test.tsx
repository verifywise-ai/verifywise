import { fireEvent, screen } from "@testing-library/react";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { AgentRegistryTabs } from "../AgentRegistryTabs";

const Address = () => <div data-testid="address">{useLocation().pathname}</div>;

describe("AgentRegistryTabs", () => {
  it.each([
    ["agents", "Agents", "Skills", "/agent-discovery/skills"],
    ["skills", "Skills", "Agents", "/agent-discovery"],
  ] as const)("on %s, marks the tab and opens the other one", (active, current, other, path) => {
    renderWithProviders(
      <>
        <AgentRegistryTabs active={active} />
        <Address />
      </>,
    );
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Agents", "Skills"]);
    expect(screen.getByRole("tab", { name: current })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: other }));
    expect(screen.getByTestId("address")).toHaveTextContent(new RegExp(`^${path}$`));
  });
});
