import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import ValidationTab from "./ValidationTab";
import {
  MrmTier,
  MrmValidationStage,
  MrmValidationTrigger,
} from "../../../../domain/enums/mrm.enum";
import { IMrmFleetRow, IMrmValidation } from "../../../../domain/interfaces/i.mrm";
import { MrmUser } from "./types";

// Built-in Admin: holds model.edit and mrm.signoff. Tests narrow the set.
let mockGranted = new Set<string>(["model.edit", "mrm.signoff"]);
vi.mock("../../../../application/hooks/useCan", () => {
  const useCan = (key: string) => mockGranted.has(key);
  return { useCan, useCanCheck: () => useCan, usePermissionsSettled: () => true };
});

const mockUseValidations = vi.fn();
const mockUseFleetTiering = vi.fn();
const mockUseCreateValidation = vi.fn();
const mockCreateMutateAsync = vi.fn();
const mockUseUpdateValidation = vi.fn();
const mockUseSignoffValidation = vi.fn();

vi.mock("../../../../application/hooks/useMrm", () => ({
  useValidations: () => mockUseValidations(),
  useFleetTiering: () => mockUseFleetTiering(),
  useCreateValidation: () => mockUseCreateValidation(),
  useUpdateValidation: () => mockUseUpdateValidation(),
  useSignoffValidation: () => mockUseSignoffValidation(),
}));

const fleet: IMrmFleetRow[] = [
  {
    id: 1,
    provider: "OpenAI",
    model: "GPT-4",
    version: "1.0",
    status: "Approved",
    external_key: "gpt4",
    mrm_tier: MrmTier.TIER_1,
    mrm_materiality_drivers: null,
    mrm_tiered_at: null,
    mrm_tiered_by: null,
  },
];

const users: MrmUser[] = [{ id: 1, name: "Jane", surname: "Doe" }];

const validation: IMrmValidation = {
  id: 10,
  organization_id: 1,
  model_inventory_id: 1,
  stage: MrmValidationStage.IN_VALIDATION,
  trigger: MrmValidationTrigger.PERIODIC,
  validator_id: 1,
  outcome: null,
  report_version: null,
  report: {},
  signed_off_at: null,
  signed_off_by: null,
  next_due: "2027-01-01T00:00:00Z",
};

describe("ValidationTab", () => {
  const onError = vi.fn();
  const onSuccess = vi.fn();

  beforeEach(() => {
    mockGranted = new Set(["model.edit", "mrm.signoff"]);
    vi.clearAllMocks();
    mockUseFleetTiering.mockReturnValue({ data: fleet });
    mockUseCreateValidation.mockReturnValue({
      mutateAsync: mockCreateMutateAsync,
      isPending: false,
    });
    mockUseUpdateValidation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mockUseSignoffValidation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  });

  it("shows a skeleton while loading", () => {
    mockUseValidations.mockReturnValue({ data: undefined, isLoading: true });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);
    expect(
      screen.getByText(/A validation is an independent review of one model/),
    ).toBeInTheDocument();
  });

  it("shows an empty state when there are no validations", () => {
    mockUseValidations.mockReturnValue({ data: [], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);
    expect(screen.getByText(/No validations yet/)).toBeInTheDocument();
  });

  it("renders the pipeline counts and the validations table", () => {
    mockUseValidations.mockReturnValue({ data: [validation], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    expect(screen.getByText("OpenAI · GPT-4 (v1.0)")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
  });

  it("shows the next due date only on open and latest validated rows", () => {
    const older: IMrmValidation = {
      ...validation,
      id: 11,
      stage: MrmValidationStage.VALIDATED,
      signed_off_at: "2025-01-10T00:00:00Z",
      next_due: "2025-12-31T00:00:00Z",
    };
    const latest: IMrmValidation = {
      ...validation,
      id: 12,
      stage: MrmValidationStage.VALIDATED,
      signed_off_at: "2026-01-10T00:00:00Z",
      next_due: "2026-11-30T00:00:00Z",
    };
    const open: IMrmValidation = { ...validation, id: 13, next_due: "2027-01-01T00:00:00Z" };
    mockUseValidations.mockReturnValue({ data: [older, latest, open], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    const rows = screen.getAllByRole("row").slice(1);
    const nextDueCell = (row: HTMLElement) =>
      row.querySelectorAll("td")[row.querySelectorAll("td").length - 1];
    expect(rows).toHaveLength(3);
    expect(nextDueCell(rows[0]).textContent).toBe("—");
    expect(nextDueCell(rows[1]).textContent).not.toBe("—");
    expect(nextDueCell(rows[2]).textContent).not.toBe("—");
  });

  it("opens the validation report drawer on row click", async () => {
    mockUseValidations.mockReturnValue({ data: [validation], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    fireEvent.click(screen.getByText("OpenAI · GPT-4 (v1.0)"));

    await waitFor(() => {
      expect(screen.getByText("Validation report")).toBeInTheDocument();
    });
  });

  it("validates a missing model before starting a validation", async () => {
    mockUseValidations.mockReturnValue({ data: [], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    fireEvent.click(screen.getByTestId("mrm-start-validation-btn"));
    await waitFor(() => {
      expect(screen.getAllByText("Start validation").length).toBeGreaterThan(1);
    });

    fireEvent.click(screen.getByText("Start"));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith("Select a model to start a validation.");
    });
  });

  it("starts a validation for the selected model", async () => {
    mockUseValidations.mockReturnValue({ data: [], isLoading: false });
    mockCreateMutateAsync.mockResolvedValue({});
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    fireEvent.click(screen.getByTestId("mrm-start-validation-btn"));
    const modelSelect = await screen.findByRole("combobox");
    fireEvent.mouseDown(modelSelect);
    fireEvent.click(await screen.findByRole("option", { name: "OpenAI · GPT-4 (v1.0)" }));

    fireEvent.click(screen.getByText("Start"));

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledWith({ modelId: 1, payload: {} });
      expect(onSuccess).toHaveBeenCalledWith("Validation started");
    });
  });

  it("excludes models with an active validation from the start-validation options", async () => {
    mockUseValidations.mockReturnValue({ data: [validation], isLoading: false });
    renderWithProviders(<ValidationTab users={users} onError={onError} onSuccess={onSuccess} />);

    fireEvent.click(screen.getByTestId("mrm-start-validation-btn"));
    const modelSelect = await screen.findByRole("combobox");
    fireEvent.mouseDown(modelSelect);

    expect(screen.queryByRole("option", { name: "OpenAI · GPT-4 (v1.0)" })).not.toBeInTheDocument();
  });
});
