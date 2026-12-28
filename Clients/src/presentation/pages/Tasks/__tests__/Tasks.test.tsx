import { act, fireEvent, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

// Mock HelperIcon to avoid UserGuideSidebarProvider dependency
vi.mock("../../../components/HelperIcon", () => ({
  default: () => null,
}));

// Mock repository functions
vi.mock("../../../../application/repository/task.repository", () => ({
  getAllTasks: vi.fn().mockResolvedValue({ data: { tasks: [] } }),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  updateTaskStatus: vi.fn(),
  getTaskById: vi.fn(),
  restoreTask: vi.fn(),
  hardDeleteTask: vi.fn(),
  updateTaskPriority: vi.fn(),
}));

vi.mock("../../../../application/repository/taskEntityLink.repository", () => ({
  addTaskEntityLink: vi.fn(),
  removeTaskEntityLink: vi.fn(),
  getTaskEntityLinks: vi.fn().mockResolvedValue([]),
}));

// Mock hooks
vi.mock("../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [] }),
}));

vi.mock("../../../../application/hooks/useFilterBy", () => ({
  useFilterBy: () => ({
    filterData: (data: unknown[]) => data,
    handleFilterChange: vi.fn(),
  }),
}));

vi.mock("../../../../application/hooks/useColumnVisibility", () => ({
  useColumnVisibility: () => ({
    visibleColumns: new Set(["title", "priority", "status", "due_date", "assignees", "actions"]),
    allColumns: [],
    toggleColumn: vi.fn(),
    resetToDefaults: vi.fn(),
  }),
}));

// Mock auth hook (replaces legacy VerifyWiseContext)
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: "Admin", userId: 1 }),
}));

// Mock events
vi.mock("../../../../application/events/aiActionEvents", () => ({
  onAiActionCompleted: () => () => {},
}));

// Mock child components
vi.mock("../../../components/PageTour", () => ({
  default: () => null,
}));

vi.mock("../TasksSteps", () => ({
  default: [],
}));

const editForm = vi.hoisted(() => ({ onSuccess: null as null | ((data: any) => Promise<any>) }));
vi.mock("../../../components/Modals/CreateTask", () => ({
  default: ({ mode, onSuccess }: any) => {
    if (mode === "edit") editForm.onSuccess = onSuccess;
    return null;
  },
}));

vi.mock("../TaskSummaryCards", () => ({
  default: () => <div data-testid="task-summary-cards" />,
}));

vi.mock("../../../components/Table/TasksTable", () => ({
  default: ({ tasks, onEdit }: any) => (
    <div data-testid="tasks-table">
      {tasks.map((task: any) => (
        <button key={task.id} onClick={() => onEdit(task)}>{`Edit ${task.title}`}</button>
      ))}
    </div>
  ),
}));

vi.mock("../../../components/Table/FilterBy", () => ({
  FilterBy: () => <div data-testid="filter-by" />,
}));

vi.mock("../../../components/Table/ExportMenu", () => ({
  ExportMenu: () => <div data-testid="export-menu" />,
}));

vi.mock("../../../components/Table/ColumnSelector", () => ({
  ColumnSelector: () => <div data-testid="column-selector" />,
}));

vi.mock("../DeadlineView", () => ({
  default: () => <div data-testid="deadline-view" />,
}));

vi.mock("../../../components/TabBar", () => ({
  default: ({ tabs }: any) => (
    <div data-testid="tab-bar">
      {tabs.map((t: any) => (
        <span key={t.value}>{t.label}</span>
      ))}
    </div>
  ),
}));

import Tasks from "../index";
import { getAllTasks, updateTask } from "../../../../application/repository/task.repository";

describe("Tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAllTasks).mockResolvedValue({ data: { tasks: [] } } as never);
    localStorage.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders without crashing", () => {
    renderWithProviders(<Tasks />, { route: "/tasks" });
    expect(screen.getByText("Task management")).toBeInTheDocument();
  });

  it("renders tab bar with List view and Deadline view", () => {
    renderWithProviders(<Tasks />, { route: "/tasks" });
    expect(screen.getByText("List view")).toBeInTheDocument();
    expect(screen.getByText("Deadline view")).toBeInTheDocument();
  });

  it("renders Add new task button", () => {
    renderWithProviders(<Tasks />, { route: "/tasks" });
    expect(screen.getByText("Add new task")).toBeInTheDocument();
  });

  it("shows loading state initially", () => {
    renderWithProviders(<Tasks />, { route: "/tasks" });
    expect(screen.getByRole("status", { name: "Loading tasks" })).toBeInTheDocument();
  });

  it("shows a standardized error alert when tasks fail to load", async () => {
    vi.mocked(getAllTasks).mockRejectedValue(new Error("network error"));
    renderWithProviders(<Tasks />, { route: "/tasks" });

    const wrapper = await screen.findByTestId("list-state-wrapper");
    expect(await within(wrapper).findByRole("alert")).toHaveTextContent(
      "Failed to load tasks. Please try again later.",
    );
    expect(within(wrapper).queryByTestId("tasks-table")).not.toBeInTheDocument();
    // The inline alert replaces the global toast for this request only.
    expect(getAllTasks).toHaveBeenCalledWith(
      expect.objectContaining({ suppressGlobalErrorToast: true }),
    );
  });

  it("passes a refused update back to the edit form, so it stays open", async () => {
    vi.mocked(getAllTasks).mockResolvedValue({
      data: { tasks: [{ id: 5, title: "Task 5", creator_id: 9 }] },
    } as never);
    vi.mocked(updateTask).mockRejectedValue(new Error("refused"));
    renderWithProviders(<Tasks />, { route: "/tasks" });
    fireEvent.click(await screen.findByText("Edit Task 5"));

    await act(async () => {
      await expect(editForm.onSuccess!({ title: "New", entity_links: [] })).rejects.toThrow(
        "refused",
      );
    });
  });
});
