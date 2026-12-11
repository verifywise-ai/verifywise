import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const mockAssignFrameworkToProject = vi.fn();
const mockDeleteEntityById = vi.fn();

vi.mock("../../../../application/repository/entity.repository", () => ({
  assignFrameworkToProject: (...args: any[]) => mockAssignFrameworkToProject(...args),
  deleteEntityById: (...args: any[]) => mockDeleteEntityById(...args),
}));

vi.mock("../../../../application/tools/log.engine", () => ({
  logEngine: vi.fn(),
}));

vi.mock("../../../components/PluginSlot", () => ({
  PluginSlot: () => null,
}));

vi.mock("../../../../domain/constants/pluginSlots", () => ({
  PLUGIN_SLOTS: { FRAMEWORK_SELECTION: "framework-selection" },
}));

let mockOrgSettings:
  { suggest_evidence_on_add: boolean; evidence_match_max_model_calls: number } | undefined;
let mockKeyStatus = { loading: false, data: { hasKeys: true } as { hasKeys: boolean } | null };
const mockNavigate = vi.fn();

vi.mock("../../../../application/hooks/useUseCaseOrgSettings", () => ({
  useUseCaseOrgSettings: () => ({ data: mockOrgSettings }),
}));
vi.mock("../../../../application/hooks/useLLMKeyStatus", () => ({
  useLLMKeyStatus: () => mockKeyStatus,
}));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
}));

import AddFrameworkModal from "./index";
import CustomException from "../../../../infrastructure/exceptions/customException";
import type { Project } from "../../../../domain/types/Project";
import type { Framework } from "../../../../domain/types/Framework";

const frameworks: Framework[] = [
  { id: "1", name: "EU AI Act", description: "EU AI Act description" } as Framework,
  { id: "2", name: "ISO 42001", description: "ISO 42001 description" } as Framework,
];

const project = {
  id: 7,
  framework: [{ project_framework_id: 1, framework_id: 1, name: "EU AI Act" }],
} as unknown as Project;

const EVIDENCE_NOTE =
  "Adding a framework checks this use case's analyzed files for matching evidence. This uses your organization's LLM key, up to 300 model calls.";

describe("AddFrameworkModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgSettings = { suggest_evidence_on_add: false, evidence_match_max_model_calls: 300 };
    mockKeyStatus = { loading: false, data: { hasKeys: true } };
  });

  const renderModal = (target: Project = project) =>
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={target} />,
    );

  it("says adding a framework matches evidence when the setting is on and a key exists", () => {
    mockOrgSettings = { suggest_evidence_on_add: true, evidence_match_max_model_calls: 300 };
    renderModal();
    const note = screen.getByTestId("add-framework-evidence-note");
    expect(note).toHaveTextContent(`${EVIDENCE_NOTE} You can turn this off in Settings.`);
    fireEvent.click(screen.getByTestId("link-add-framework-evidence-setting"));
    expect(mockNavigate).toHaveBeenCalledWith("/settings/organization");
  });

  it("states the bound the server sends, not a number of its own", () => {
    mockOrgSettings = { suggest_evidence_on_add: true, evidence_match_max_model_calls: 120 };
    renderModal();
    expect(screen.getByTestId("add-framework-evidence-note")).toHaveTextContent(
      "up to 120 model calls.",
    );
  });

  it.each([
    ["the setting is off", () => (mockOrgSettings!.suggest_evidence_on_add = false)],
    [
      "the organization has no LLM key",
      () => (mockKeyStatus = { loading: false, data: { hasKeys: false } }),
    ],
    ["the key status is still loading", () => (mockKeyStatus = { loading: true, data: null })],
    ["the settings are not loaded", () => (mockOrgSettings = undefined)],
  ])("says nothing about evidence when %s", (_case, arrange) => {
    mockOrgSettings = { suggest_evidence_on_add: true, evidence_match_max_model_calls: 300 };
    arrange();
    renderModal();
    expect(screen.queryByTestId("add-framework-evidence-note")).not.toBeInTheDocument();
  });

  it("says nothing about evidence on the organizational project", () => {
    mockOrgSettings = { suggest_evidence_on_add: true, evidence_match_max_model_calls: 300 };
    renderModal({ ...project, is_organizational: true } as Project);
    expect(screen.queryByTestId("add-framework-evidence-note")).not.toBeInTheDocument();
  });

  it("shows an 'Added' badge and Remove button for frameworks already on the project", () => {
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    expect(screen.getByText("Added")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  });

  it("shows the reason instead of Remove for a locked framework", () => {
    renderWithProviders(
      <AddFrameworkModal
        open={true}
        onClose={vi.fn()}
        frameworks={frameworks}
        project={project}
        lockedFrameworks={{ 1: "Required while a use case has EU AI Act" }}
      />,
    );

    expect(screen.getByText("Added")).toBeInTheDocument();
    expect(screen.getByText("Required while a use case has EU AI Act")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("shows the server's reason when a removal is refused", async () => {
    mockDeleteEntityById.mockRejectedValue(
      new CustomException("EU AI Act (organization) can't be removed", 400, {}),
    );
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const confirm = await screen.findAllByRole("button", { name: "Remove" });
    fireEvent.click(confirm[confirm.length - 1]);

    expect(
      await screen.findByText("EU AI Act (organization) can't be removed"),
    ).toBeInTheDocument();
  });

  it("says EU AI Act (organization) was added when the server added it", async () => {
    mockAssignFrameworkToProject.mockResolvedValue({
      status: 200,
      data: { data: { organization_framework_added: true } },
    });
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(
      await screen.findByText(
        "EU AI Act (organization) was added for the organization's own obligations. Admins fill it in on the Frameworks page.",
      ),
    ).toBeInTheDocument();
  });

  it("shows an Add button for frameworks not yet on the project", () => {
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });

  it("adds a framework successfully and calls onFrameworksChanged", async () => {
    mockAssignFrameworkToProject.mockResolvedValue({ status: 200 });
    const onFrameworksChanged = vi.fn();
    renderWithProviders(
      <AddFrameworkModal
        open={true}
        onClose={vi.fn()}
        frameworks={frameworks}
        project={project}
        onFrameworksChanged={onFrameworksChanged}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(mockAssignFrameworkToProject).toHaveBeenCalledWith({
        frameworkId: 2,
        projectId: "7",
      });
    });
    await waitFor(() => {
      expect(screen.getByText("Framework added successfully")).toBeInTheDocument();
    });
    expect(onFrameworksChanged).toHaveBeenCalledWith("add");
  });

  it("shows an error toast when adding fails with a non-2xx response", async () => {
    mockAssignFrameworkToProject.mockResolvedValue({ status: 500 });
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(
      await screen.findByText("Failed to add framework. Please try again."),
    ).toBeInTheDocument();
  });

  it("shows an error toast when adding throws", async () => {
    mockAssignFrameworkToProject.mockRejectedValue(new Error("network error"));
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(
      await screen.findByText("An unexpected error occurred. Please try again."),
    ).toBeInTheDocument();
  });

  it("opens a confirmation modal and removes a framework on confirm", async () => {
    mockDeleteEntityById.mockResolvedValue({ status: 200 });
    const onFrameworksChanged = vi.fn();
    renderWithProviders(
      <AddFrameworkModal
        open={true}
        onClose={vi.fn()}
        frameworks={frameworks}
        project={project}
        onFrameworksChanged={onFrameworksChanged}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(
      screen.getByText("Are you sure you want to remove EU AI Act from the project?"),
    ).toBeInTheDocument();

    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    fireEvent.click(removeButtons[removeButtons.length - 1]);

    await waitFor(() => {
      expect(mockDeleteEntityById).toHaveBeenCalledWith({
        routeUrl: "/frameworks/fromProject?frameworkId=1&projectId=7",
      });
    });
    await waitFor(() => {
      expect(onFrameworksChanged).toHaveBeenCalledWith("remove", 1);
    });
  });

  it("cancels the removal confirmation without calling deleteEntityById", () => {
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(mockDeleteEntityById).not.toHaveBeenCalled();
    expect(
      screen.queryByText("Are you sure you want to remove EU AI Act from the project?"),
    ).not.toBeInTheDocument();
  });

  it("shows an error toast when framework removal fails", async () => {
    mockDeleteEntityById.mockResolvedValue({ status: 500 });
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    fireEvent.click(removeButtons[removeButtons.length - 1]);

    expect(
      await screen.findByText("Failed to remove framework. Please try again."),
    ).toBeInTheDocument();
  });

  it("filters framework cards by name and description", () => {
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );
    const search = screen.getByRole("textbox", { name: "Search frameworks" });

    fireEvent.change(search, { target: { value: "  iso " } });
    expect(screen.getByText("ISO 42001")).toBeInTheDocument();
    expect(screen.queryByText("EU AI Act")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "act DESCRIPTION" } });
    expect(screen.getByText("EU AI Act")).toBeInTheDocument();
    expect(screen.queryByText("ISO 42001")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "hipaa" } });
    expect(screen.getByText("No frameworks match your search.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
  });

  it("doesn't say nothing matches before anything is typed", () => {
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={[]} project={project} />,
    );

    expect(screen.queryByText("No frameworks match your search.")).not.toBeInTheDocument();
  });

  it("clears the search when the modal is reopened", () => {
    const { rerender } = renderWithProviders(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Search frameworks" }), {
      target: { value: "iso" },
    });

    rerender(
      <AddFrameworkModal
        open={false}
        onClose={vi.fn()}
        frameworks={frameworks}
        project={project}
      />,
    );
    rerender(
      <AddFrameworkModal open={true} onClose={vi.fn()} frameworks={frameworks} project={project} />,
    );

    expect(screen.getByRole("textbox", { name: "Search frameworks" })).toHaveValue("");
    expect(screen.getByText("EU AI Act")).toBeInTheDocument();
  });

  it("describes the dialog for the organization on the organizational project", () => {
    renderWithProviders(
      <AddFrameworkModal
        open={true}
        onClose={vi.fn()}
        frameworks={frameworks}
        project={{ ...project, is_organizational: true } as Project}
      />,
    );

    expect(
      screen.getByText(
        "Add or remove the AI frameworks and regulations your organization follows.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/integrated into your use case/)).not.toBeInTheDocument();
  });

  it("calls onClose when Done is clicked", () => {
    const onClose = vi.fn();
    renderWithProviders(
      <AddFrameworkModal open={true} onClose={onClose} frameworks={frameworks} project={project} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });
});
