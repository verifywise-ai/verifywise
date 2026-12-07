import type { FileData } from "../../../domain/types/File";
import type { LinkedEvidenceFile } from "../../../application/repository/frameworkEvidenceSuggestions.repository";

/** An accepted file as a drawer's evidence list holds it (the shape loadFiles builds). */
export const toEvidenceFileData = (file: LinkedEvidenceFile): FileData => ({
  id: String(file.id),
  fileName: file.filename,
  size: file.size ?? 0,
  type: file.type ?? "",
  uploadDate: file.upload_date ?? new Date().toISOString(),
  uploader: file.uploader_name
    ? `${file.uploader_name} ${file.uploader_surname ?? ""}`.trim()
    : "Unknown",
  source: "File Manager",
});
