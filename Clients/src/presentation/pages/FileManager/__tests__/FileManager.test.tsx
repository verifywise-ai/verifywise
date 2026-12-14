import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

// Mock hooks
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({
    userToken: { name: "Test User" },
    userId: 1,
    userRoleName: "Admin",
  }),
}));

vi.mock("../../../../application/hooks/useCan", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCan: () => true,
}));

vi.mock("../../../../application/hooks/useMultipleOnScreen", () => ({
  default: () => ({
    refs: [{ current: null }],
    allVisible: false,
  }),
}));

vi.mock("../../../../application/hooks/useUserFilesMetaData", () => ({
  useUserFilesMetaData: () => ({
    filesData: [],
    loading: false,
    error: null,
  }),
}));

vi.mock("../../../../application/hooks/useFilterBy", () => ({
  useFilterBy: () => ({
    filterData: (data: unknown[]) => data,
    handleFilterChange: vi.fn(),
  }),
}));

const handleDeleteFolder = vi.hoisted(() => vi.fn());
vi.mock("../../../../application/hooks/useVirtualFolders", () => ({
  useVirtualFolders: () => ({
    folderTree: [],
    selectedFolder: "all",
    breadcrumb: [],
    loading: false,
    loadingBreadcrumb: false,
    setSelectedFolder: vi.fn(),
    refreshFolders: vi.fn(),
    handleCreateFolder: vi.fn(),
    handleUpdateFolder: vi.fn(),
    handleDeleteFolder,
  }),
}));

const handleUpdateFileFolders = vi.hoisted(() => vi.fn());
const getFileCurrentFolders = vi.hoisted(() => vi.fn());
vi.mock("../../../../application/hooks/useFolderFiles", () => ({
  useFolderFiles: () => ({
    files: [],
    loading: false,
    refreshFiles: vi.fn(),
    getFileCurrentFolders,
    handleUpdateFileFolders,
  }),
}));

vi.mock("../../../../application/hooks/useFileColumnVisibility", () => ({
  useFileColumnVisibility: () => ({
    visibleColumns: new Set<string>(),
    availableColumns: [],
    toggleColumn: vi.fn(),
    resetToDefaults: vi.fn(),
    getTableColumns: () => [],
    visibleColumnKeys: new Set<string>(),
  }),
}));

// Mock repositories
const getFilesWithMetadata = vi.hoisted(() => vi.fn());
vi.mock("../../../../application/repository/file.repository", () => ({
  getUserFilesMetaData: vi.fn().mockResolvedValue([]),
  getFilesWithMetadata,
  getFileMetadata: vi.fn().mockResolvedValue({}),
  updateFileMetadata: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../../../application/repository/virtualFolder.repository", () => ({
  assignFilesToFolder: vi.fn().mockResolvedValue({}),
}));

// Mock utils
vi.mock("../../../../application/utils/fileTransform.utils", () => ({
  transformFilesData: (data: unknown[]) => data,
}));

vi.mock("../../../../application/utils/secureLogger.utils", () => ({
  secureLogError: vi.fn(),
}));

// Mock events
vi.mock("../../../../application/events/fileEvents", () => ({
  onFileApprovalChanged: () => () => {},
}));

// Mock child components
vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ children, title }: any) => (
    <div data-testid="page-header-extended">
      <span>{title}</span>
      {children}
    </div>
  ),
}));

vi.mock("../../../components/PageTour", () => ({
  default: () => null,
}));

vi.mock("../../../components/Skeletons", () => ({
  default: (props: any) => <div data-testid="skeleton" {...props} />,
}));

vi.mock("../../../components/Table/FileTable/FileTable", () => ({
  default: ({
    files,
    onAssignToFolder,
  }: {
    files: { id: string; fileName: string }[];
    onAssignToFolder?: (id: number) => void;
  }) => (
    <div data-testid="file-table">
      {files.map((file) => (
        <button key={file.id} onClick={() => onAssignToFolder?.(Number(file.id))}>
          {file.fileName}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../../../components/Modals/FileManagerUpload", () => ({
  default: () => <div data-testid="file-upload-modal" />,
}));

vi.mock("../../../components/Alert", () => ({
  default: ({ body }: { body: string }) => <div data-testid="alert">{body}</div>,
}));

vi.mock("../../../components/Dialogs/ConfirmationModal", () => ({
  default: ({ onProceed }: { onProceed: () => void }) => (
    <button data-testid="confirmation-modal" onClick={onProceed} />
  ),
}));

vi.mock("../../../components/Search", () => ({
  SearchBox: () => <div data-testid="search-box" />,
}));

vi.mock("../../../components/Table/FilterBy", () => ({
  FilterBy: () => <div data-testid="filter-by" />,
  FilterColumn: {},
}));

vi.mock("../../../components/button/customizable-button", () => ({
  CustomizableButton: () => <div data-testid="customizable-button" />,
}));

vi.mock("../components/FolderTree", () => ({
  default: ({ onDeleteFolder }: { onDeleteFolder: (folder: object) => void }) => (
    <button
      data-testid="folder-tree"
      onClick={() => onDeleteFolder({ id: 7, name: "Evidence", children: [] })}
    />
  ),
}));

vi.mock("../components/FolderBreadcrumb", () => ({
  default: () => <div data-testid="folder-breadcrumb" />,
}));

vi.mock("../components/CreateFolderModal", () => ({
  default: () => <div data-testid="create-folder-modal" />,
}));

vi.mock("../components/AssignToFolderModal", () => ({
  default: ({ isOpen, onSubmit }: { isOpen: boolean; onSubmit: (ids: number[]) => void }) =>
    isOpen ? <button data-testid="assign-to-folder-modal" onClick={() => onSubmit([7])} /> : null,
}));

vi.mock("../components/ColumnSelector", () => ({
  ColumnSelector: () => <div data-testid="column-selector" />,
}));

vi.mock("../components/FilePreviewPanel", () => ({
  FilePreviewPanel: () => <div data-testid="file-preview-panel" />,
}));

vi.mock("../components/FileMetadataEditor", () => ({
  FileMetadataEditor: () => <div data-testid="file-metadata-editor" />,
}));

vi.mock("../components/FileVersionHistoryDrawer", () => ({
  FileVersionHistoryDrawer: () => <div data-testid="file-version-history-drawer" />,
}));

import FileManager from "../index";

describe("FileManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getFilesWithMetadata.mockResolvedValue({ files: [] });
    getFileCurrentFolders.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders without crashing", () => {
    const { container } = renderWithProviders(<FileManager />);
    expect(container).toBeTruthy();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("says a folder was deleted only when it was (%s)", async (deleted, messages) => {
    handleDeleteFolder.mockResolvedValue(deleted);
    renderWithProviders(<FileManager />);
    fireEvent.click(screen.getByTestId("folder-tree"));
    fireEvent.click(await screen.findByTestId("confirmation-modal"));
    await waitFor(() => expect(screen.queryByTestId("confirmation-modal")).toBeNull());
    expect(handleDeleteFolder).toHaveBeenCalledWith(7);
    expect(screen.queryAllByText(/deleted successfully/)).toHaveLength(messages);
  });

  it("does not open the folder dialog when the file's folders cannot be loaded", async () => {
    getFilesWithMetadata.mockResolvedValue({ files: [{ id: "5", fileName: "Report.pdf" }] });
    getFileCurrentFolders.mockRejectedValue(new Error("offline"));
    renderWithProviders(<FileManager />);
    fireEvent.click(await screen.findByText("Report.pdf"));
    expect((await screen.findByTestId("alert")).textContent).toBe(
      "Failed to load the folders of this file",
    );
    expect(screen.queryByTestId("assign-to-folder-modal")).toBeNull();
  });

  it.each([
    [[{ id: 7 }], "File folder assignments updated", 0],
    [null, "Failed to update folder assignments", 1],
  ])(
    "says a file's folders changed only when they did (%j)",
    async (saved, message, openModals) => {
      getFilesWithMetadata.mockResolvedValue({ files: [{ id: "5", fileName: "Report.pdf" }] });
      handleUpdateFileFolders.mockResolvedValue(saved);
      renderWithProviders(<FileManager />);
      fireEvent.click(await screen.findByText("Report.pdf"));
      fireEvent.click(await screen.findByTestId("assign-to-folder-modal"));
      expect((await screen.findByTestId("alert")).textContent).toBe(message);
      expect(handleUpdateFileFolders).toHaveBeenCalledWith(5, [7]);
      expect(screen.queryAllByTestId("assign-to-folder-modal")).toHaveLength(openModals);
    },
  );
});
