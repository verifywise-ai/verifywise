import { attachFilesToEntity } from "../../../../application/repository/file.repository";
import type { FileData } from "../../../../domain/types/File";

export const EVIDENCE_ATTACH_FAILED = "Saved, but some files could not be attached";

type AttachTarget = Omit<Parameters<typeof attachFilesToEntity>[0], "file_ids" | "link_type">;

/**
 * Links the files picked in a requirement drawer. False when any of them was
 * not linked: the server answers 200 and reports each refused file in `results`.
 */
export async function attachPendingEvidence(
  files: FileData[],
  target: AttachTarget,
): Promise<boolean> {
  if (files.length === 0) return true;
  try {
    const response = await attachFilesToEntity({
      ...target,
      file_ids: files.map((file) => parseInt(String(file.id))),
      link_type: "evidence",
    });
    return !response?.results?.some((result) => !result.success);
  } catch (error) {
    console.error("Failed to attach files:", error);
    return false;
  }
}
