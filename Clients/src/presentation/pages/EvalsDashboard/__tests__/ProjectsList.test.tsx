// NOTE: deepEval.mocks MUST be the first import - it exports vi.hoisted
// handles, so Vitest requires it to be imported before any other module.
import { deepEvalMocks, resetDeepEvalMocks } from "./deepEval.mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import ProjectsList from "../ProjectsList";
import type { DeepEvalProject } from "../types";

const pageState = vi.hoisted(() => ({
  canManage: true,
  arenaEnabled: false as boolean | undefined,
}));

vi.mock("../../../../application/hooks/useCan", () => ({
  useCanCheck: () => () => pageState.canManage,
  useCan: () => pageState.canManage,
  usePermissionsSettled: () => true,
}));

vi.mock("../../../../application/hooks/useArenaSetting", () => ({
  useArenaSetting: () => ({ data: { enabled: pageState.arenaEnabled, configured: true } }),
}));

const projects: DeepEvalProject[] = [
  {
    id: "proj-1",
    name: "Support Chatbot",
    description: "Evaluates the support bot",
    createdAt: "2025-06-01",
    updatedAt: "2025-06-01",
    createdBy: "user-1",
    useCase: "chatbot",
  },
  {
    id: "proj-2",
    name: "Doc RAG",
    description: "",
    createdAt: "2025-06-02",
    updatedAt: "2025-06-02",
    createdBy: "user-1",
    useCase: "rag",
  },
];

const renderPage = () => renderWithProviders(<ProjectsList />);

beforeEach(() => {
  resetDeepEvalMocks();
  localStorage.clear();
  pageState.canManage = true;
  pageState.arenaEnabled = false;
  deepEvalMocks.getAllProjects.mockResolvedValue({ projects });
  // Two experiments for proj-1; proj-2 falls through to the stats fallback.
  deepEvalMocks.getAllExperiments.mockImplementation(({ project_id }: { project_id: string }) =>
    project_id === "proj-1"
      ? Promise.resolve({ experiments: [{ id: "e1" }, { id: "e2" }] })
      : Promise.reject(new Error("no experiments endpoint")),
  );
  deepEvalMocks.getProjectStats.mockResolvedValue({
    stats: { totalExperiments: 5 },
  });
});

describe("ProjectsList", () => {
  it("renders one row per project with use-case labels and run counts", async () => {
    renderPage();
    expect(await screen.findByText("Support Chatbot")).toBeInTheDocument();
    expect(screen.getByText("Doc RAG")).toBeInTheDocument();
    // Use case chip rendered inside the row (not only in the filter dropdown).
    const row1 = screen.getByText("Support Chatbot").closest("tr")!;
    expect(within(row1).getByText("Chatbot")).toBeInTheDocument();
    expect(screen.getByText("RAG")).toBeInTheDocument();
    // Runs: proj-1 counted from the experiments list (2), proj-2 from stats (5).
    expect(within(row1).getByText("2")).toBeInTheDocument();
    const row2 = screen.getByText("Doc RAG").closest("tr")!;
    expect(within(row2).getByText("5")).toBeInTheDocument();
    // Empty description renders a dash.
    expect(within(row2).getByText("-")).toBeInTheDocument();
    expect(deepEvalMocks.getProjectStats).toHaveBeenCalledWith("proj-2");
  });

  it("shows the empty state when there are no projects", async () => {
    deepEvalMocks.getAllProjects.mockResolvedValue({ projects: [] });
    renderPage();
    expect(
      await screen.findByText(
        "No evaluation projects yet. Create a project to start benchmarking your LLM applications.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the filter-empty message when a search matches nothing", async () => {
    renderPage();
    await screen.findByText("Support Chatbot");
    fireEvent.change(screen.getByLabelText("Search projects"), { target: { value: "zzz" } });
    expect(
      await screen.findByText("No projects match your search or filter criteria."),
    ).toBeInTheDocument();
  });

  it("creates a project with the chosen use case", async () => {
    deepEvalMocks.createProject.mockResolvedValue({ id: "proj-3" });
    renderPage();
    await screen.findByText("Support Chatbot");
    fireEvent.click(screen.getByRole("button", { name: /Create project/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("e.g., Coding Tasks Evaluation"), {
      target: { value: "Agent Eval" },
    });
    fireEvent.click(within(dialog).getByText("Agent"));
    fireEvent.click(within(dialog).getByRole("button", { name: /Create project/ }));
    await waitFor(() =>
      expect(deepEvalMocks.createProject).toHaveBeenCalledWith({
        name: "Agent Eval",
        description: "",
        useCase: "agent",
        defaultDataset: "agent",
      }),
    );
    expect(
      await screen.findByText('Project "Agent Eval" created successfully!'),
    ).toBeInTheDocument();
  });

  it("disables the create button without the evals.edit permission", async () => {
    pageState.canManage = false;
    renderPage();
    await screen.findByText("Support Chatbot");
    expect(screen.getByRole("button", { name: /Create project/ })).toBeDisabled();
  });

  it("edits a project from the row menu", async () => {
    renderPage();
    await screen.findByText("Support Chatbot");
    const row = screen.getByText("Support Chatbot").closest("tr")!;
    fireEvent.click(within(row).getByRole("button"));
    fireEvent.click(await screen.findByText("Edit"));
    const dialog = await screen.findByRole("dialog");
    const nameInput = within(dialog).getByPlaceholderText("e.g., Coding Tasks Evaluation");
    fireEvent.change(nameInput, { target: { value: "Support Chatbot v2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(deepEvalMocks.updateProject).toHaveBeenCalledWith("proj-1", {
        name: "Support Chatbot v2",
        description: "Evaluates the support bot",
      }),
    );
  });

  it("shows an error alert when the create fails", async () => {
    deepEvalMocks.createProject.mockRejectedValue(new Error("name taken"));
    renderPage();
    await screen.findByText("Support Chatbot");
    fireEvent.click(screen.getByRole("button", { name: /Create project/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("e.g., Coding Tasks Evaluation"), {
      target: { value: "Agent Eval" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Create project/ }));
    expect(await screen.findByText("name taken")).toBeInTheDocument();
    expect(deepEvalMocks.updateProject).not.toHaveBeenCalled();
  });

  it("shows an error alert when the update fails", async () => {
    deepEvalMocks.updateProject.mockRejectedValue(new Error("server error"));
    renderPage();
    await screen.findByText("Support Chatbot");
    const row = screen.getByText("Support Chatbot").closest("tr")!;
    fireEvent.click(within(row).getByRole("button"));
    fireEvent.click(await screen.findByText("Edit"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("e.g., Coding Tasks Evaluation"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Save changes/ }));
    expect(await screen.findByText("server error")).toBeInTheDocument();
  });

  it("deletes a project after confirmation", async () => {
    renderPage();
    await screen.findByText("Support Chatbot");
    const row = screen.getByText("Doc RAG").closest("tr")!;
    fireEvent.click(within(row).getByRole("button"));
    fireEvent.click(await screen.findByText("Delete"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deepEvalMocks.deleteProject).toHaveBeenCalledWith("proj-2"));
    await waitFor(() => expect(screen.queryByText("Doc RAG")).not.toBeInTheDocument());
    expect(await screen.findByText("Project deleted")).toBeInTheDocument();
  });

  it("falls back to the empty state when project loading fails", async () => {
    deepEvalMocks.getAllProjects.mockRejectedValue(new Error("boom"));
    renderPage();
    await waitFor(() => expect(deepEvalMocks.getAllProjects).toHaveBeenCalled());
    // The page falls back to an empty list without crashing.
    expect(
      await screen.findByText(
        "No evaluation projects yet. Create a project to start benchmarking your LLM applications.",
      ),
    ).toBeInTheDocument();
  });
});
