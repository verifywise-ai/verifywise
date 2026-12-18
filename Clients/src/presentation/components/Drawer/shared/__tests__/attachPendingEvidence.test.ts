import { attachPendingEvidence } from "../attachPendingEvidence";
import { attachFilesToEntity } from "../../../../../application/repository/file.repository";
import type { FileData } from "../../../../../domain/types/File";

vi.mock("../../../../../application/repository/file.repository", () => ({
  attachFilesToEntity: vi.fn(),
}));

const target = { framework_type: "iso_42001", entity_type: "subclause", entity_id: 7 } as const;
const files = [{ id: "4" }, { id: 5 }] as unknown as FileData[];

describe("attachPendingEvidence", () => {
  beforeEach(() => {
    vi.mocked(attachFilesToEntity).mockReset();
  });

  it("sends nothing when no files were picked", async () => {
    expect(await attachPendingEvidence([], target)).toBe(true);
    expect(attachFilesToEntity).not.toHaveBeenCalled();
  });

  it("links the picked files as evidence", async () => {
    vi.mocked(attachFilesToEntity).mockResolvedValue({
      message: "ok",
      results: [4, 5].map((file_id) => ({ file_id, success: true, message: "Attached" })),
    });
    expect(await attachPendingEvidence(files, target)).toBe(true);
    expect(attachFilesToEntity).toHaveBeenCalledWith({
      ...target,
      file_ids: [4, 5],
      link_type: "evidence",
    });
  });

  it("reports a file the server refused, although it answered 200", async () => {
    vi.mocked(attachFilesToEntity).mockResolvedValue({
      message: "ok",
      results: [
        { file_id: 4, success: true, message: "Attached" },
        { file_id: 5, success: false, message: "File not found" },
      ],
    });
    expect(await attachPendingEvidence(files, target)).toBe(false);
  });

  it("reports a failed request", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(attachFilesToEntity).mockRejectedValue(new Error("offline"));
    expect(await attachPendingEvidence(files, target)).toBe(false);
  });
});
