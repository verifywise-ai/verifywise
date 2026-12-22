/**
 * Evidence files uploaded by vendor contacts in the vendor portal (vendor assessments
 * extension) are rows of `files` with this source, no uploader and no project.
 *
 * They come from people outside the organization and belong to one assessment, so they are
 * not File Manager files: no staff listing, search, folder, link, approval, advisor tool or
 * download by id may return or change one. They are read, written and deleted only by
 * utils/vendorAssessments/evidence.utils.ts and served only by the assessment routes
 * (staff) and the portal routes (the vendor contact).
 *
 * A file with no project is otherwise readable by every member of the organization
 * (fileAccessPredicate), which is why every statement on `files` that a staff caller can
 * reach names this exclusion. utils/files/__tests__/vendorEvidenceExclusion.test.ts fails
 * when a source file queries `files` without it and is not on the reviewed list.
 */
export const VENDOR_EVIDENCE_SOURCE = "Vendor assessment evidence";

/**
 * SQL condition: the files row `alias` is not vendor evidence. `IS DISTINCT FROM`, because
 * `source` is nullable and `<>` would drop every row without a source. The value is a
 * constant of this module, never caller input. Pass "" for a statement without an alias.
 */
export const notVendorEvidence = (alias: string): string =>
  `${alias ? `${alias}.` : ""}source IS DISTINCT FROM '${VENDOR_EVIDENCE_SOURCE}'`;

export const isVendorEvidenceSource = (source: unknown): boolean =>
  typeof source === "string" &&
  source.trim().toLowerCase() === VENDOR_EVIDENCE_SOURCE.toLowerCase();
