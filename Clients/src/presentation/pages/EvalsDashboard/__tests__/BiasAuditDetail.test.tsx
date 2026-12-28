import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import BiasAuditDetail from "../BiasAuditDetail";

const api = vi.hoisted(() => ({
  getBiasAuditResults: vi.fn(),
  updateBiasAuditName: vi.fn(),
}));

vi.mock("../../../../application/repository/deepEval.repository", () => ({
  getBiasAuditResults: api.getBiasAuditResults,
  updateBiasAuditName: api.updateBiasAuditName,
  getBiasAuditStatus: vi.fn(),
  deleteBiasAudit: vi.fn(),
  downloadBiasAuditReport: vi.fn(),
}));

it("says so when the audit cannot be renamed", async () => {
  api.getBiasAuditResults.mockResolvedValue({
    status: "completed",
    presetName: "NYC LL144",
    config: {},
  });
  api.updateBiasAuditName.mockRejectedValue(new Error("boom"));

  renderWithProviders(<BiasAuditDetail auditId="a1" onBack={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit audit name" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "New name" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByText("Failed to rename the audit")).toBeInTheDocument();
});
