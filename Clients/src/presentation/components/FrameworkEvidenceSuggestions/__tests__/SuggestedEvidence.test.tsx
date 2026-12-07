import { fireEvent, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const mockList = vi.fn();
const mockAccept = vi.fn();
const mockDismiss = vi.fn();
const mockStatus = vi.fn();
let granted = new Set<string>();

vi.mock("../../../../application/repository/frameworkEvidenceSuggestions.repository", () => ({
  getEvidenceSuggestions: (...args: unknown[]) => mockList(...args),
  acceptEvidenceSuggestion: (...args: unknown[]) => mockAccept(...args),
  dismissEvidenceSuggestion: (...args: unknown[]) => mockDismiss(...args),
  getEvidenceSuggestionStatus: (...args: unknown[]) => mockStatus(...args),
  analyzeAndMatchEvidence: vi.fn(),
}));
vi.mock("../../../../application/hooks/useCan", () => ({
  useCanCheck: () => (key: string) => granted.has(key),
  useCan: (key: string) => granted.has(key),
  usePermissionsSettled: () => true,
}));

import SuggestedEvidence from "../SuggestedEvidence";
import { toEvidenceFileData } from "../toEvidenceFileData";

const suggestion = {
  id: 11,
  project_id: 7,
  framework_id: 1,
  framework_type: "eu_ai_act",
  entity_type: "subcontrol",
  impl_id: 301,
  struct_id: 4,
  file_id: 55,
  file_name: "risk-policy.pdf",
  requirement_title: "Risk review",
  match_score: 82,
  rationale: "Describes the risk review.",
  matched_areas: ["Risk management"],
  status: "suggested",
  decided_by_user_id: null,
  decided_at: null,
  created_at: "2026-12-07T10:00:00.000Z",
};

const linkedFile = {
  id: 55,
  filename: "risk-policy.pdf",
  size: 2048,
  type: "application/pdf",
  upload_date: "2026-12-01T09:00:00.000Z",
  uploaded_by: 3,
  uploader_name: "Ada",
  uploader_surname: "Lovelace",
};

const LINE = "Suggested evidence: risk-policy.pdf (AI match, 82%)";

const renderBlock = (onAccepted = vi.fn()) => {
  renderWithProviders(
    <SuggestedEvidence
      projectId={7}
      frameworkId={1}
      entityType="subcontrol"
      implId={301}
      onAccepted={onAccepted}
    />,
  );
  return onAccepted;
};

describe("SuggestedEvidence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    granted = new Set(["framework.edit"]);
    mockStatus.mockResolvedValue({ state: "done", pending_approval: false });
  });

  it("shows no Accept or Dismiss until the status has loaded", async () => {
    let resolveStatus: (value: unknown) => void = () => undefined;
    mockStatus.mockReturnValue(new Promise((resolve) => (resolveStatus = resolve)));
    mockList.mockResolvedValue([suggestion]);
    renderBlock();
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();

    resolveStatus({ state: "done", pending_approval: false });
    expect(await screen.findByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
  });

  it("keeps the line but hides Accept and Dismiss while the use case awaits approval", async () => {
    mockStatus.mockResolvedValue({ state: "done", pending_approval: true });
    mockList.mockResolvedValue([suggestion]);
    renderBlock();
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledWith(7, 1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
  });

  it("asks for the requirement's suggestions and shows each as one line", async () => {
    mockList.mockResolvedValue([suggestion]);
    renderBlock();
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    expect(mockList).toHaveBeenCalledWith(7, 1, { entityType: "subcontrol", implId: 301 });
    expect(await screen.findByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
  });

  it("renders nothing when there is nothing to decide", async () => {
    mockList.mockResolvedValue([]);
    renderBlock();
    await waitFor(() => expect(mockList).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("suggested-evidence")).not.toBeInTheDocument();
  });

  it("shows the line without Accept or Dismiss to users without framework.edit", async () => {
    granted = new Set();
    mockList.mockResolvedValue([suggestion]);
    renderBlock();
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
  });

  it("accepts and hands the linked file to the drawer", async () => {
    mockList.mockResolvedValueOnce([suggestion]).mockResolvedValue([]);
    mockAccept.mockResolvedValue({
      suggestion: { id: 11, status: "accepted", file_id: 55, impl_id: 301 },
      file: linkedFile,
      link_created: true,
    });
    const onAccepted = renderBlock();

    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));

    await waitFor(() => expect(mockAccept).toHaveBeenCalledWith(11));
    await waitFor(() => expect(onAccepted).toHaveBeenCalledWith(linkedFile));
    await waitFor(() => expect(screen.queryByText(LINE)).not.toBeInTheDocument());
  });

  it("dismisses without linking anything", async () => {
    mockList.mockResolvedValueOnce([suggestion]).mockResolvedValue([]);
    mockDismiss.mockResolvedValue({
      suggestion: { id: 11, status: "dismissed", file_id: 55, impl_id: 301 },
      file: null,
      link_created: false,
    });
    const onAccepted = renderBlock();

    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(mockDismiss).toHaveBeenCalledWith(11));
    await waitFor(() => expect(screen.queryByText(LINE)).not.toBeInTheDocument());
    expect(mockAccept).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it("says so when a decision fails", async () => {
    mockList.mockResolvedValue([suggestion]);
    mockAccept.mockRejectedValue(new Error("403"));
    const onAccepted = renderBlock();

    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));

    expect(await screen.findByText("Could not save this decision. Try again.")).toBeInTheDocument();
    expect(onAccepted).not.toHaveBeenCalled();
  });
});

describe("toEvidenceFileData", () => {
  it("builds the evidence list's row, with the uploader's name", () => {
    expect(toEvidenceFileData(linkedFile)).toEqual({
      id: "55",
      fileName: "risk-policy.pdf",
      size: 2048,
      type: "application/pdf",
      uploadDate: "2026-12-01T09:00:00.000Z",
      uploader: "Ada Lovelace",
      source: "File Manager",
    });
  });

  it("falls back when the uploader is unknown", () => {
    const row = toEvidenceFileData({
      ...linkedFile,
      size: null,
      type: null,
      uploader_name: null,
      uploader_surname: null,
    });
    expect(row).toMatchObject({ size: 0, type: "", uploader: "Unknown" });
  });
});
