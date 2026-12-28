import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { updateAutomation } from "../../../../application/repository/automations.repository";

const TRIGGER = { id: 9, key: "vendor_review_date_approaching", label: "Review" };
const EMAIL = { id: 1, key: "send_email", label: "Send Email" };

vi.mock("../../../../application/repository/automations.repository", () => ({
  getAllAutomations: vi.fn(async () => [
    { id: 4, trigger_id: 9, name: "Reviews", is_active: true, created_at: "2026-01-01" },
  ]),
  getAutomation: vi.fn(async () => ({
    params: { daysBefore: 7 },
    actions: [
      {
        id: 2,
        action_type_id: 1,
        params: { to: ["member@example.com", "auditor@partner.example"] },
        order: 1,
      },
    ],
  })),
  createAutomation: vi.fn(),
  updateAutomation: vi.fn(async () => ({})),
  deleteAutomation: vi.fn(),
  getTriggers: vi.fn(async () => [TRIGGER]),
  getActionsByTriggerId: vi.fn(async () => [EMAIL]),
}));

vi.mock("../../../../application/repository/user.repository", () => ({
  getAllUsers: vi.fn(async () => ({ data: [{ id: 3, email: "member@example.com" }] })),
}));

vi.mock("../../../../application/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("../../../../application/hooks/useCan", () => ({ useCan: () => true }));

vi.mock("../components/AutomationList", () => ({
  default: ({ onSelectAutomation }: { onSelectAutomation: (id: string) => void }) => (
    <button onClick={() => onSelectAutomation("4")}>open</button>
  ),
}));

vi.mock("../components/AutomationBuilder", () => ({
  default: ({ onSave }: { onSave: () => void }) => <button onClick={onSave}>save</button>,
}));

vi.mock("../components/ConfigurationPanel", () => ({ default: () => null }));

import AutomationsPage from "../index";

it("keeps a recipient who is not a member when the automation is saved again", async () => {
  const user = userEvent.setup();
  renderWithProviders(<AutomationsPage />);

  await user.click(await screen.findByRole("button", { name: "open" }));
  await user.click(await screen.findByRole("button", { name: "save" }));

  await waitFor(() => expect(updateAutomation).toHaveBeenCalled());
  const [, saved] = vi.mocked(updateAutomation).mock.calls[0];
  expect(saved.actions?.[0].params?.to).toEqual(["member@example.com", "auditor@partner.example"]);
});
