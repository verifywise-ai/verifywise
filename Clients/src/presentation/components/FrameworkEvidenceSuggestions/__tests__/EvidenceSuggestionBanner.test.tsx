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
const mockNavigate = vi.fn();
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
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
  unmatched_files: 0,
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

  it("asks for an LLM key, linking to the LLM key settings, without a button", async () => {
    mockStatus.mockResolvedValue(
      status({ state: "no_llm_key", no_llm_key: true, unanalyzed_files: 3 }),
    );
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    fireEvent.click(await screen.findByRole("button", { name: NO_KEY }));
    expect(mockNavigate).toHaveBeenCalledWith("/settings/apikeys");
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
  });

  it("offers a run once a key exists after a run that had none", async () => {
    mockStatus.mockResolvedValue(
      status({ state: "no_llm_key", no_llm_key: false, unmatched_files: 2 }),
    );
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(await screen.findByRole("button", { name: "Analyze and match" })).toBeInTheDocument();
    expect(screen.queryByText(NO_KEY)).not.toBeInTheDocument();
    expect(
      screen.getByText("2 analyzed files still need to be checked against this framework."),
    ).toBeInTheDocument();
  });

  it("says a failed run could not check the files and offers to try again", async () => {
    mockStatus.mockResolvedValue(status({ state: "failed" }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(await screen.findByText("Could not check the files. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analyze and match" })).toBeInTheDocument();
  });

  it("offers a first run for a framework added before suggestions existed", async () => {
    // Before any run, every analyzed file is still unmatched.
    mockStatus.mockResolvedValue(status({ state: "not_run", unmatched_files: 5 }));
    mockAnalyze.mockResolvedValue(status({ state: "running" }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    fireEvent.click(await screen.findByRole("button", { name: "Analyze and match" }));
    await waitFor(() => expect(mockAnalyze).toHaveBeenCalledWith(7, 1));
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
    ["for a framework that gets no suggestions", status({ supported: false, state: "not_run" })],
    ["after a run when there is nothing left to do", status()],
    // Both counts at zero before any run: no file a run could check.
    ["before any run when there is no file to check", status({ state: "not_run" })],
    [
      "after a keyless run, once a key exists, with no file to check",
      status({ state: "no_llm_key", no_llm_key: false }),
    ],
  ])("renders nothing %s", async (_label, value) => {
    mockStatus.mockResolvedValue(value);
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    // Let the query settle before asserting the absence.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("evidence-suggestion-banner")).not.toBeInTheDocument();
  });

  it("counts analyzed files not yet matched, singular and plural, next to the button", async () => {
    mockStatus.mockResolvedValue(status({ unmatched_files: 1 }));
    const { unmount } = renderWithProviders(
      <EvidenceSuggestionBanner projectId={7} frameworkId={1} />,
    );
    expect(
      await screen.findByText("1 analyzed file still needs to be checked against this framework."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analyze and match" })).toBeInTheDocument();
    unmount();

    mockStatus.mockResolvedValue(status({ unmatched_files: 3 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(
      await screen.findByText("3 analyzed files still need to be checked against this framework."),
    ).toBeInTheDocument();
  });

  it("never shows the button without a sentence", async () => {
    const states = [
      status({ state: "not_run", unanalyzed_files: 2 }),
      status({ state: "not_run", unmatched_files: 2 }),
      status({ state: "no_llm_key", no_llm_key: false, unmatched_files: 1 }),
      status({ state: "failed" }),
      status({ state: "done", unmatched_files: 4 }),
    ];
    for (const value of states) {
      mockStatus.mockResolvedValue(value);
      const { unmount } = renderWithProviders(
        <EvidenceSuggestionBanner projectId={7} frameworkId={1} />,
      );
      await screen.findByRole("button", { name: "Analyze and match" });
      const banner = screen.getByTestId("evidence-suggestion-banner");
      const text = banner.textContent?.replace("Analyze and match", "").trim();
      expect(text).not.toBe("");
      unmount();
    }
  });

  it("shows nothing for unmatched files while a run is going on or with no key", async () => {
    mockStatus.mockResolvedValue(status({ state: "running", unmatched_files: 3 }));
    const { unmount } = renderWithProviders(
      <EvidenceSuggestionBanner projectId={7} frameworkId={1} />,
    );
    expect(await screen.findByText(RUNNING)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
    unmount();

    mockStatus.mockResolvedValue(status({ no_llm_key: true, unmatched_files: 3 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    expect(await screen.findByRole("button", { name: NO_KEY })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Analyze and match" })).not.toBeInTheDocument();
  });

  it.each([
    ["without framework.edit", new Set(["fileManager.contribute"])],
    ["without fileManager.contribute", new Set(["framework.edit"])],
    ["with neither", new Set<string>()],
  ])("renders nothing for analyzed files waiting to be matched %s", async (_label, keys) => {
    granted = keys;
    // Before the first run, and after a done run: files wait, nothing to act on.
    for (const state of ["not_run", "done"]) {
      mockStatus.mockResolvedValue(status({ state, unmatched_files: 3 }));
      const { unmount } = renderWithProviders(
        <EvidenceSuggestionBanner projectId={7} frameworkId={1} />,
      );
      await waitFor(() => expect(mockStatus).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(screen.queryByTestId("evidence-suggestion-banner")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("renders nothing before the first run to users who cannot start one", async () => {
    granted = new Set();
    mockStatus.mockResolvedValue(status({ state: "not_run", unmatched_files: 2 }));
    renderWithProviders(<EvidenceSuggestionBanner projectId={7} frameworkId={1} />);
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("evidence-suggestion-banner")).not.toBeInTheDocument();
  });
});
