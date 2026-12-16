import React from "react";
import { screen, fireEvent, waitFor, act } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const mockNavigate = vi.fn();
let mockParams: { id?: string } = {};
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: "Admin" }),
}));

vi.mock("react-router", async () => {
  const actual: any = await vi.importActual("react-router");
  return { ...actual, useNavigate: () => mockNavigate, useParams: () => mockParams };
});

// Keep real Extension/NodeViewWrapper/ReactNodeViewRenderer (needed by
// searchHighlightExtension.ts and AuthImage.tsx), only neuter the parts that
// need a real DOM-mounted ProseMirror instance.
vi.mock("@tiptap/react", async () => {
  const actual: any = await vi.importActual("@tiptap/react");
  return {
    ...actual,
    useEditor: vi.fn(() => null),
    EditorContent: ({ editor }: any) => (
      <div data-testid="editor-content">{editor ? "loaded" : "empty"}</div>
    ),
  };
});

let mockUsers: any[] = [];
vi.mock("../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: mockUsers, loading: false, error: null, refreshUsers: vi.fn() }),
}));

vi.mock("../../../../application/hooks/usePolicyChangeHistory", () => ({
  usePolicyChangeHistory: () => ({}),
}));

// Template resolution goes through the API now (#5261); keep it inert here and
// let the static-JSON fallback drive the templateId test below.
vi.mock("../../../../application/hooks/usePolicyTemplates", () => ({
  usePolicyTemplate: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("../../../components/CustomFieldsSection/RequiredCustomFieldsGate", () => ({
  useRequiredCustomFieldsGate: () => ({
    blocked: false,
    reason: null,
    missingLabels: [],
    onPendingChange: vi.fn(),
  }),
}));

vi.mock("../../../components/CustomFieldsSection", () => ({
  default: React.forwardRef((_props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      hasPendingValues: () => false,
      flush: vi.fn(),
    }));
    return <div data-testid="custom-fields-section" />;
  }),
}));

const mockSetFormData = vi.fn();
vi.mock("../../../components/Policies/PolicyForm", () => ({
  default: ({ formData, setFormData }: any) => (
    <div data-testid="policy-form">
      <span data-testid="form-title">{formData.title}</span>
      <span data-testid="form-status">{formData.status}</span>
      <button
        data-testid="fill-valid-form"
        onClick={() => {
          mockSetFormData((prev: any) => ({
            ...prev,
            title: "AI Ethics Policy",
            tags: ["AI ethics"],
            nextReviewDate: "2026-01-01",
          }));
          setFormData((prev: any) => ({
            ...prev,
            title: "AI Ethics Policy",
            tags: ["AI ethics"],
            nextReviewDate: "2026-01-01",
          }));
        }}
      >
        fill valid form
      </button>
      <button
        data-testid="set-tags"
        onClick={() => setFormData((prev: any) => ({ ...prev, tags: ["Security"] }))}
      >
        set tags
      </button>
    </div>
  ),
}));

// The toolbar and table menu need a real ProseMirror view; the lock tests use a fake editor.
// The clauses card has its own tests; here only where it is shown matters.
vi.mock("../PolicyEditor/PolicyClausesSection", () => ({
  PolicyClausesSection: ({ locked }: { locked: boolean }) => (
    <div data-testid="policy-clauses-section" data-locked={String(locked)} />
  ),
}));
vi.mock("../PolicyEditor/PolicyToolbar", () => ({
  PolicyToolbar: () => <div data-testid="policy-toolbar" />,
}));
vi.mock("../PolicyEditor/PolicyTableBubbleMenu", () => ({
  PolicyTableBubbleMenu: () => null,
}));

vi.mock("../../../components/Modals/InsertLinkModal/InsertLinkModal", () => ({
  default: ({ open }: any) => (open ? <div data-testid="insert-link-modal" /> : null),
}));

vi.mock("../../../components/Dialogs/ConfirmationModal", () => ({
  default: ({ isOpen }: any) => (isOpen ? <div data-testid="confirmation-modal" /> : null),
}));

vi.mock("../../../components/breadcrumbs/PageBreadcrumbs", () => ({
  PageBreadcrumbs: () => <div data-testid="page-breadcrumbs" />,
}));

vi.mock("../../../components/Common/HistorySidebar", () => ({
  HistorySidebar: ({ isOpen }: any) => (isOpen ? <div data-testid="history-sidebar" /> : null),
}));

const mockGetPolicyById = vi.fn();
const mockGetAllTags = vi.fn();
const mockImportDocxToHtml = vi.fn();
const mockCreatePolicy = vi.fn();
const mockUpdatePolicy = vi.fn();
const noApproval = {
  usable_workflows: [],
  pending_request: null,
  review_status: null,
  review_comment: null,
  reviewed_by: null,
  reviewed_by_name: null,
  reviewed_at: null,
  can_submit: false,
  can_approve_directly: false,
  can_withdraw: false,
};
const pendingApproval = {
  ...noApproval,
  usable_workflows: [{ id: 3, workflow_title: "Legal review", step_count: 1 }],
  pending_request: {
    id: 11,
    workflow_id: 3,
    workflow_title: "Legal review",
    current_step: 1,
    total_steps: 1,
    requested_by: 1,
    requested_by_name: "Ada Admin",
    created_at: "2026-11-14T10:00:00.000Z",
  },
  can_withdraw: true,
};
const mockGetPolicyApproval = vi.fn();
vi.mock("../../../../application/repository/policy.repository", () => ({
  getPolicyById: (...args: any[]) => mockGetPolicyById(...args),
  getAllTags: (...args: any[]) => mockGetAllTags(...args),
  importDocxToHtml: (...args: any[]) => mockImportDocxToHtml(...args),
  createPolicy: (...args: any[]) => mockCreatePolicy(...args),
  updatePolicy: (...args: any[]) => mockUpdatePolicy(...args),
  getPolicyApproval: (...args: any[]) => mockGetPolicyApproval(...args),
}));

const mockUploadFileToManager = vi.fn();
vi.mock("../../../../application/repository/file.repository", () => ({
  uploadFileToManager: (...args: any[]) => mockUploadFileToManager(...args),
}));

import { useEditor } from "@tiptap/react";
import PolicyEditorPage from "../PolicyEditorPage";
import { dispatchPolicyApprovalChanged } from "../../../../application/events/policyEvents";

describe("PolicyEditorPage", () => {
  beforeAll(() => {
    // jsdom does not implement scrollIntoView; the save-validation path calls it.
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockParams = {};
    mockUsers = [];
    mockGetAllTags.mockResolvedValue(["AI ethics", "Privacy"]);
    mockCreatePolicy.mockResolvedValue({ id: 42, title: "AI Ethics Policy" });
    mockGetPolicyApproval.mockResolvedValue(noApproval);
    vi.mocked(useEditor).mockReturnValue(null as any);
  });

  it("shows a loading skeleton while tags are being fetched", () => {
    mockGetAllTags.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    expect(screen.queryByTestId("policy-form")).not.toBeInTheDocument();
  });

  it("renders the new-policy header, form and editor once loaded", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByText("New policy")).toBeInTheDocument();
    });
    expect(screen.getByTestId("policy-form")).toBeInTheDocument();
    expect(screen.getByTestId("editor-content")).toBeInTheDocument();
    expect(screen.getByTestId("custom-fields-section")).toBeInTheDocument();
    expect(screen.getByTestId("page-breadcrumbs")).toBeInTheDocument();
  });

  it("starts a new policy as a draft", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByTestId("form-status")).toHaveTextContent("Draft");
    });
  });

  it("does not show history/export/import actions for a brand new policy", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByText("New policy")).toBeInTheDocument();
    });
    expect(screen.queryByLabelText("Activity history")).not.toBeInTheDocument();
    expect(screen.queryByText("Export")).not.toBeInTheDocument();
  });

  it("shows a load error state when fetching tags fails", async () => {
    mockGetAllTags.mockRejectedValue(new Error("network error"));
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByText("Failed to load tags.")).toBeInTheDocument();
    });
    expect(screen.getByText("Back to policies")).toBeInTheDocument();
  });

  it("navigates back to the policies list from the error state", async () => {
    mockGetAllTags.mockRejectedValue(new Error("network error"));
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByText("Back to policies")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Back to policies"));
    expect(mockNavigate).toHaveBeenCalledWith("/policies");
  });

  it("shows a validation snackbar when saving with required fields missing", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByTestId("policy-form")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => {
      expect(
        screen.getByText("Please fill in all required fields before saving."),
      ).toBeInTheDocument();
    });
    expect(mockCreatePolicy).not.toHaveBeenCalled();
  });

  it("creates the policy and navigates to its edit URL when saved with valid data", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByTestId("policy-form")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("fill-valid-form"));
    await waitFor(() =>
      expect(screen.getByTestId("form-title").textContent).toBe("AI Ethics Policy"),
    );

    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => {
      expect(mockCreatePolicy).toHaveBeenCalled();
    });
    // The review date goes out as the picked calendar day, not a timestamp (P-M1).
    expect(mockCreatePolicy.mock.calls[0][0]).toEqual(
      expect.objectContaining({ next_review_date: "2026-01-01" }),
    );
    // A new policy always sends its title and content.
    expect(mockCreatePolicy.mock.calls[0][0]).toEqual(
      expect.objectContaining({ title: "AI Ethics Policy", content_html: "" }),
    );
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/policies/42/edit", { replace: true });
    });
  });

  it("shows the server's message when a failed save has no field to show it under", async () => {
    mockCreatePolicy.mockRejectedValueOnce({
      message: "Failed to create policy",
      originalError: {
        message: "The policy owner must be a member of this organization",
        response: { data: { errors: [{ field: "body", message: "x" }] } },
      },
    });
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => expect(screen.getByTestId("policy-form")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("fill-valid-form"));
    await waitFor(() =>
      expect(screen.getByTestId("form-title").textContent).toBe("AI Ethics Policy"),
    );
    fireEvent.click(screen.getByText("Save"));

    expect(
      await screen.findByText("The policy owner must be a member of this organization"),
    ).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalledWith("/policies/42/edit", { replace: true });
  });

  it("navigates back to policies when the back button is clicked", async () => {
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new" });
    await waitFor(() => {
      expect(screen.getByText("New policy")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /back to policies/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/policies");
  });

  it("loads a template's content from the templateId query param", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      json: () =>
        Promise.resolve([
          {
            id: 5,
            title: "Data Governance Template",
            tags: ["Data governance"],
            content: "<p>t</p>",
          },
        ]),
    }) as any;

    renderWithProviders(<PolicyEditorPage />, { route: "/policies/new?templateId=5" });

    await waitFor(() => {
      expect(screen.getByText("New policy from template")).toBeInTheDocument();
    });
  });

  it("keeps unsaved edits when an approval decision changes the status", async () => {
    mockParams = { id: "7" };
    const saved = {
      id: 7,
      title: "Saved title",
      status: "Under Review",
      tags: ["Privacy"],
      content_html: "<p>c</p>",
      policy_owner_id: null,
      assigned_reviewer_ids: [],
    };
    mockGetPolicyById.mockResolvedValueOnce(saved);
    renderWithProviders(<PolicyEditorPage />, { route: "/policies/7/edit" });
    await waitFor(() => expect(screen.getByTestId("form-title")).toHaveTextContent("Saved title"));

    // An unsaved edit, then the approval requests modal approves the request.
    fireEvent.click(screen.getByTestId("fill-valid-form"));
    await waitFor(() =>
      expect(screen.getByTestId("form-title")).toHaveTextContent("AI Ethics Policy"),
    );
    mockGetPolicyById.mockResolvedValueOnce({ ...saved, status: "Approved" });
    act(() => dispatchPolicyApprovalChanged({ policyId: 7, status: "approved" }));

    await waitFor(() => expect(screen.getByTestId("form-status")).toHaveTextContent("Approved"));
    expect(mockGetPolicyById).toHaveBeenLastCalledWith("7");
    expect(screen.getByTestId("form-title")).toHaveTextContent("AI Ethics Policy");
  });
  describe("title and content while an approval request is pending", () => {
    const saved = {
      id: 7,
      title: "Saved title",
      status: "Under Review",
      tags: ["Privacy"],
      content_html: "<p>c</p>",
      next_review_date: "2027-01-01",
      policy_owner_id: null,
      assigned_reviewer_ids: [],
    };
    const lockedNote = "Waiting for approval. Withdraw the request to edit the title or content.";

    // Enough of a TipTap editor for the page, its hooks and the save.
    const fakeEditor = () => ({
      setEditable: vi.fn(),
      isEditable: true,
      isEmpty: false,
      getHTML: () => "<p>c</p>",
      state: { tr: { setMeta: () => ({}) }, doc: { descendants: () => {} } },
      view: { dispatch: vi.fn() },
    });

    const renderSaved = async () => {
      mockParams = { id: "7" };
      mockGetPolicyById.mockResolvedValue(saved);
      const editor = fakeEditor();
      vi.mocked(useEditor).mockReturnValue(editor as any);
      renderWithProviders(<PolicyEditorPage />, { route: "/policies/7/edit" });
      await waitFor(() =>
        expect(screen.getByTestId("form-title")).toHaveTextContent("Saved title"),
      );
      return editor;
    };

    it("makes the title and content read-only with a note, and disables import", async () => {
      mockGetPolicyApproval.mockResolvedValue(pendingApproval);
      const editor = await renderSaved();

      expect(await screen.findByText(lockedNote)).toBeInTheDocument();
      expect(editor.setEditable).toHaveBeenLastCalledWith(false);
      expect(screen.queryByTestId("policy-toolbar")).not.toBeInTheDocument();
      expect(screen.getByTestId("policy-import-docx")).toBeDisabled();
      expect(document.querySelector(".edit-title-icon")).toBeNull();
      // The clauses are locked with the title and content.
      expect(screen.getByTestId("policy-clauses-section")).toHaveAttribute("data-locked", "true");
      // Other fields stay editable, and Save still saves them.
      expect(screen.getByTestId("fill-valid-form")).toBeEnabled();
      expect(screen.getByText("Save").closest("button")).toBeEnabled();
    });

    it("leaves the title and content out of a save while locked", async () => {
      mockGetPolicyApproval.mockResolvedValue(pendingApproval);
      mockUpdatePolicy.mockResolvedValue({ ...saved, tags: ["Privacy"] });
      await renderSaved();
      await screen.findByText(lockedNote);

      fireEvent.click(screen.getByText("Save"));

      await waitFor(() => expect(mockUpdatePolicy).toHaveBeenCalled());
      const [id, input] = mockUpdatePolicy.mock.calls[0];
      expect(id).toBe(7);
      expect(input).not.toHaveProperty("title");
      expect(input).not.toHaveProperty("content_html");
      expect(input).toEqual(expect.objectContaining({ status: "Under Review", tags: ["Privacy"] }));
    });

    it("unlocks after a withdrawal without a reload and keeps unsaved edits", async () => {
      mockGetPolicyApproval.mockResolvedValue(pendingApproval);
      const editor = await renderSaved();
      await screen.findByText(lockedNote);

      // An unsaved sidebar edit, then the request is withdrawn elsewhere.
      fireEvent.click(screen.getByTestId("fill-valid-form"));
      await waitFor(() =>
        expect(screen.getByTestId("form-title")).toHaveTextContent("AI Ethics Policy"),
      );
      mockGetPolicyApproval.mockResolvedValue(noApproval);
      mockGetPolicyById.mockResolvedValue({ ...saved, status: "Draft" });
      act(() => dispatchPolicyApprovalChanged({ policyId: 7, status: "withdrawn" }));

      await waitFor(() => expect(screen.queryByText(lockedNote)).not.toBeInTheDocument());
      await waitFor(() => expect(screen.getByTestId("form-status")).toHaveTextContent("Draft"));
      expect(editor.setEditable).toHaveBeenLastCalledWith(true);
      expect(screen.getByTestId("policy-toolbar")).toBeInTheDocument();
      expect(screen.getByTestId("policy-import-docx")).toBeEnabled();
      expect(screen.getByTestId("form-title")).toHaveTextContent("AI Ethics Policy");
    });

    it("sends no title or content on a sidebar-only save before the approval state loads", async () => {
      // The approval state never arrives (still loading, or the request failed),
      // so the editor is not locked; TipTap re-serializes the stored HTML.
      mockGetPolicyApproval.mockReturnValue(new Promise(() => {}));
      mockUpdatePolicy.mockResolvedValue({ ...saved, tags: ["Security"] });
      const editor = await renderSaved();
      editor.getHTML = () => "<p>c</p>\n";

      fireEvent.click(screen.getByTestId("set-tags"));
      fireEvent.click(screen.getByText("Save"));

      await waitFor(() => expect(mockUpdatePolicy).toHaveBeenCalled());
      const [, input] = mockUpdatePolicy.mock.calls[0];
      expect(input).not.toHaveProperty("title");
      expect(input).not.toHaveProperty("content_html");
      expect(input).toEqual(expect.objectContaining({ tags: ["Security"] }));
    });

    it("sends content_html when the content was edited", async () => {
      mockUpdatePolicy.mockResolvedValue(saved);
      const editor = await renderSaved();
      editor.getHTML = () => "<p>edited</p>";
      const editorCalls = vi.mocked(useEditor).mock.calls;
      const options = editorCalls[editorCalls.length - 1][0] as any;
      act(() => options.onUpdate({ editor: { getHTML: () => "<p>edited</p>" } }));

      fireEvent.click(screen.getByText("Save"));

      await waitFor(() => expect(mockUpdatePolicy).toHaveBeenCalled());
      const [, input] = mockUpdatePolicy.mock.calls[0];
      expect(input).toEqual(expect.objectContaining({ content_html: "<p>edited</p>" }));
      expect(input).not.toHaveProperty("title");
    });

    it("sends the title when it was changed", async () => {
      mockUpdatePolicy.mockResolvedValue({ ...saved, title: "AI Ethics Policy" });
      await renderSaved();
      fireEvent.click(screen.getByTestId("fill-valid-form"));
      await waitFor(() =>
        expect(screen.getByTestId("form-title")).toHaveTextContent("AI Ethics Policy"),
      );

      fireEvent.click(screen.getByText("Save"));

      await waitFor(() => expect(mockUpdatePolicy).toHaveBeenCalled());
      const [, input] = mockUpdatePolicy.mock.calls[0];
      expect(input).toEqual(expect.objectContaining({ title: "AI Ethics Policy" }));
      expect(input).not.toHaveProperty("content_html");
    });

    it("keeps the title and content editable with no pending request", async () => {
      const editor = await renderSaved();
      await waitFor(() => expect(mockGetPolicyApproval).toHaveBeenCalled());
      expect(screen.queryByText(lockedNote)).not.toBeInTheDocument();
      expect(editor.setEditable).toHaveBeenLastCalledWith(true);
      expect(document.querySelector(".edit-title-icon")).not.toBeNull();
    });
  });
  describe("DOCX import", () => {
    const saved = {
      id: 7,
      title: "Saved title",
      status: "Draft",
      tags: ["Privacy"],
      content_html: "<p>c</p>",
      next_review_date: "2027-01-01",
      policy_owner_id: null,
      assigned_reviewer_ids: [],
    };

    const importFile = async () => {
      mockParams = { id: "7" };
      mockGetPolicyById.mockResolvedValue(saved);
      const setContent = vi.fn();
      vi.mocked(useEditor).mockReturnValue({
        setEditable: vi.fn(),
        isEditable: true,
        isEmpty: true,
        getHTML: () => "",
        commands: { setContent },
        state: { tr: { setMeta: () => ({}) }, doc: { descendants: () => {} } },
        view: { dispatch: vi.fn() },
      } as any);
      renderWithProviders(<PolicyEditorPage />, { route: "/policies/7/edit" });
      await waitFor(() =>
        expect(screen.getByTestId("form-title")).toHaveTextContent("Saved title"),
      );
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(["x"], "policy.docx");
      await act(async () => {
        fireEvent.change(input, { target: { files: [file] } });
      });
      return setContent;
    };

    it("warns that images were skipped and still applies the imported text", async () => {
      mockImportDocxToHtml.mockResolvedValue({ html: "<p>hi</p>", warnings: [], skippedImages: 3 });
      const setContent = await importFile();

      expect(
        await screen.findByText(
          "3 images from the document weren't imported. Add them with the image button in the toolbar.",
        ),
      ).toBeInTheDocument();
      expect(setContent).toHaveBeenCalled();
    });

    it("uses the singular for one skipped image", async () => {
      mockImportDocxToHtml.mockResolvedValue({ html: "<p>hi</p>", warnings: [], skippedImages: 1 });
      await importFile();

      expect(
        await screen.findByText(
          "1 image from the document wasn't imported. Add it with the image button in the toolbar.",
        ),
      ).toBeInTheDocument();
    });

    it("shows no image warning when nothing was skipped, and never the raw style warnings", async () => {
      mockImportDocxToHtml.mockResolvedValue({
        html: "<p>hi</p>",
        warnings: ["Unrecognised paragraph style"],
        skippedImages: 0,
      });
      const setContent = await importFile();

      await waitFor(() => expect(setContent).toHaveBeenCalled());
      expect(screen.queryByText(/weren't imported|wasn't imported/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Unrecognised paragraph style/)).not.toBeInTheDocument();
    });
  });
});
