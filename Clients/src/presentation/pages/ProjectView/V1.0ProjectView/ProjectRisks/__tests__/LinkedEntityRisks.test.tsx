import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../../test/renderWithProviders";
import type { UseCaseLinkedEntityRisk } from "../../../../../../domain/types/useCaseLinkedEntityRisk";

const mockGetRisks = vi.fn();
vi.mock("../../../../../../application/repository/project.repository", () => ({
  getUseCaseLinkedEntityRisks: (...args: unknown[]) => mockGetRisks(...args),
}));
vi.mock("../../../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [{ id: 5, name: "Ada", surname: "Chen" }] }),
}));
const mockNavigate = vi.fn();
vi.mock("react-router", async () => ({
  ...(await vi.importActual<typeof import("react-router")>("react-router")),
  useNavigate: () => mockNavigate,
}));

import LinkedEntityRisks from "../LinkedEntityRisks";

const MODEL_RISK: UseCaseLinkedEntityRisk = {
  origin_type: "model",
  origin_id: 4,
  origin_name: "Credit scorer",
  risk_id: 3,
  risk_name: "Training data drift",
  risk_level: "High",
  owner_id: 5,
  linked_risks: [{ id: 21, risk_name: "Unfair credit decisions" }],
};
// Same risk id as the model risk: the two tables have separate sequences.
const VENDOR_RISK: UseCaseLinkedEntityRisk = {
  origin_type: "vendor",
  origin_id: 8,
  origin_name: "Acme AI",
  risk_id: 3,
  risk_name: "Sub-processor outside the EU",
  risk_level: null,
  owner_id: 99,
  linked_risks: [],
};

const respond = (risks: UseCaseLinkedEntityRisk[]) =>
  mockGetRisks.mockResolvedValue({ count: risks.length, risks });

describe("LinkedEntityRisks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads the risks of the use case it is given", async () => {
    respond([]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);
    await waitFor(() => expect(mockGetRisks).toHaveBeenCalled());
    expect(mockGetRisks.mock.calls[0][0]).toMatchObject({ id: 12 });
  });

  it("lists each risk with its origin, level and owner", async () => {
    respond([MODEL_RISK, VENDOR_RISK]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);

    const modelRow = (await screen.findByText("Training data drift")).closest("tr")!;
    expect(within(modelRow).getByText(/From model:/)).toBeInTheDocument();
    expect(within(modelRow).getByText("Credit scorer")).toBeInTheDocument();
    expect(within(modelRow).getByText("High")).toBeInTheDocument();
    expect(within(modelRow).getByText("Ada Chen")).toBeInTheDocument();

    const vendorRow = screen.getByText("Sub-processor outside the EU").closest("tr")!;
    expect(within(vendorRow).getByText(/From vendor:/)).toBeInTheDocument();
    expect(within(vendorRow).getByText("Acme AI")).toBeInTheDocument();
    // No level and an owner who is not in the users list both show a dash.
    expect(within(vendorRow).getAllByText("-")).toHaveLength(2);
  });

  it("shows a vendor risk's level the way a model risk's reads", async () => {
    respond([{ ...VENDOR_RISK, risk_level: "Very high risk" }]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);
    const row = (await screen.findByText("Sub-processor outside the EU")).closest("tr")!;
    expect(within(row).getByText("Very high")).toBeInTheDocument();
    expect(within(row).queryByText("Very high risk")).not.toBeInTheDocument();
  });

  it("drops the word risk from every vendor level except No risk", async () => {
    const stored = [
      "Very high risk",
      "High risk",
      "Medium risk",
      "Low risk",
      "Very low risk",
      "No risk",
    ];
    respond(
      stored.map((level, i) => ({
        ...VENDOR_RISK,
        risk_id: i + 1,
        risk_name: `Risk ${i}`,
        risk_level: level,
      })),
    );
    renderWithProviders(<LinkedEntityRisks projectId={12} />);
    const shown = ["Very high", "High", "Medium", "Low", "Very low", "No risk"];
    for (const [i, level] of shown.entries()) {
      const row = (await screen.findByText(`Risk ${i}`)).closest("tr")!;
      expect(within(row).getByText(level)).toBeInTheDocument();
    }
  });

  it("names the use case risk that already has the risk as its parent", async () => {
    respond([MODEL_RISK, VENDOR_RISK]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);

    const modelRow = (await screen.findByText("Training data drift")).closest("tr")!;
    expect(within(modelRow).getByText(/Linked to:/)).toBeInTheDocument();
    expect(within(modelRow).getByText("Unfair credit decisions")).toBeInTheDocument();
    const vendorRow = screen.getByText("Sub-processor outside the EU").closest("tr")!;
    expect(within(vendorRow).queryByText(/Linked to:/)).not.toBeInTheDocument();
  });

  it("opens the model, the vendor and the linked risk", async () => {
    respond([MODEL_RISK, VENDOR_RISK]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);

    await userEvent.click(await screen.findByText("Credit scorer"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/model-inventory?modelId=4");
    await userEvent.click(screen.getByText("Acme AI"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/vendors?vendorId=8");
    await userEvent.click(screen.getByText("Unfair credit decisions"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/risk-management?riskId=21");
  });

  it("sends no request and shows no empty message without a use case id", () => {
    renderWithProviders(<LinkedEntityRisks projectId={0} />);
    expect(mockGetRisks).not.toHaveBeenCalled();
    expect(
      screen.queryByText("No risks on the models and vendors linked to this use case."),
    ).not.toBeInTheDocument();
  });

  it("says so when the linked models and vendors have no risks", async () => {
    respond([]);
    renderWithProviders(<LinkedEntityRisks projectId={12} />);
    expect(
      await screen.findByText("No risks on the models and vendors linked to this use case."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows an error, not the empty message, when the read fails", async () => {
    mockGetRisks.mockRejectedValue(new Error("down"));
    renderWithProviders(<LinkedEntityRisks projectId={12} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The risks of linked models and vendors couldn't be loaded.",
    );
    expect(
      screen.queryByText("No risks on the models and vendors linked to this use case."),
    ).not.toBeInTheDocument();
  });

  // Last: it switches the page language, which later tests would inherit.
  it("shows a user's risk name as typed and translates only the untitled fallback", async () => {
    respond([
      { ...MODEL_RISK, risk_name: "Owner" },
      { ...VENDOR_RISK, risk_name: "Untitled vendor risk" },
    ]);
    const { setLanguage } = await import("../../../../../../i18n/domTranslator");
    const { ensureI18nModulesForPath } = await import("../../../../../../i18n/domTranslator");
    setLanguage("de");
    await ensureI18nModulesForPath("/project-view");
    try {
      renderWithProviders(<LinkedEntityRisks projectId={12} />);
      // "Owner" is a dictionary key ("Verantwortlicher"); as a risk name it is left alone.
      expect(await screen.findByTitle("Owner")).toHaveTextContent("Owner");
      expect(screen.getByTitle("Untitled vendor risk")).not.toHaveTextContent(
        "Untitled vendor risk",
      );
    } finally {
      setLanguage("en");
    }
  });
});
