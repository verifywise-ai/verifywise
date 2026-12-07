import { fireEvent, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const mockStatus = vi.fn();
const mockAnalyze = vi.fn();
let granted = new Set<string>();

vi.mock("../../../../application/repository/frameworkEvidenceSuggestions.repository", () => ({
  getEvidenceSuggestionStatus: (...args: unknown[]) => mockStatus(...args),
  analyzeAndMatchEvidence: (...args: unknown[]) => mockAnalyze(...args),
  getEvidenceSuggestions: vi.fn(async () => []),
  acceptEvidenceSuggestion: vi.fn(),
  dismissEvidenceSuggestion: vi.fn(),
}));
vi.mock("../../../../application/hooks/useCan", () => ({
  useCanCheck: () => (key: string) => granted.has(key),
  useCan: (key: string) => granted.has(key),
  usePermissionsSettled: () => true,
}));

import EvidenceSuggestionBanner from "../EvidenceSuggestionBanner";

const RUNNING =
  "Checking this use case's analyzed files for evidence that matches this framework's requirements.";
const NO_KEY = "Add an LLM key in Settings to get evidence suggestions.";

const status = (overrides: Record<string, unknown> = {}) => ({
  supported: true,
  state: "done",
  no_llm_key: false,
  counts: { suggested: 0, accepted: 0, dismissed: 0 },
  unanalyzed_files: 0,
  last_run: null,
  ...overrides,
});

describe("EvidenceSuggestionBanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    granted = new Set(["framework.edit", "fileManager.contribute"]);
  });

  it("says the run is checking the use case's analyzed files", async () => {
    mockStatus.mockResolvedValue(status({ state: "running", unanalyzed_files: 3 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(await screen.findByText(RUNNING)).toBeInTheDocument();
    expect(mockStatus).toHaveBeenCalledWith(7, 1);
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
  });

  it("asks for an LLM key when the organization has none", async () => {
    mockStatus.mockResolvedValue(
      status({ state: "no_llm_key", no_llm_key: true, unanalyzed_files: 2 }),
    );
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(await screen.findByText(NO_KEY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
  });

  it("counts unanalyzed files, singular and plural", async () => {
    mockStatus.mockResolvedValue(status({ unanalyzed_files: 1 }));
    const { unmount } = renderWithProviders(
      <EvidenceSuggestionBanner projectId={7} frameworkId={1} />,
    );
    expect(
      await screen.findByText("1 file isn't analyzed yet, so it wasn't checked."),
    ).toBeInTheDocument();
    unmount();

    mockStatus.mockResolvedValue(status({ unanalyzed_files: 4 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(
      await screen.findByText("4 files aren't analyzed yet, so they weren't checked."),
    ).toBeInTheDocument();
  });

  it("queues analyze and match from the button", async () => {
    mockStatus.mockResolvedValue(status({ unanalyzed_files: 2 }));
    mockAnalyze.mockResolvedValue(status({ state: "running", unanalyzed_files: 2 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={5} />);

    fireEvent.click(await screen.findByRole("button", { name: "Analyze and match" }));

    await waitFor(() => expect(mockAnalyze).toHaveBeenCalledWith(7, 5));
    expect(await screen.findByText(RUNNING)).toBeInTheDocument();
  });

  it("hides the button without framework.edit or fileManager.contribute", async () => {
    granted = new Set(["fileManager.contribute"]);
    mockStatus.mockResolvedValue(status({ unanalyzed_files: 2 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(
      await screen.findByText("2 files aren't analyzed yet, so they weren't checked."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
  });

  it.each([
    ["before the first run", status({ state: "not_run", no_llm_key: true, unanalyzed_files: 3 })],
    ["for a framework that gets no suggestions", status({ supported: false, state: "not_run" })],
    ["when there is nothing to say", status()],
  ])("renders nothing %s", async (_label, value) => {
    mockStatus.mockResolvedValue(value);
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    // Let the query settle before asserting the absence.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("evidence-suggestion-banner")).not.toBeInTheDocument();
  });
});
