/**
 * Vendor evidence (utils/files/vendorEvidence.ts) is a row of `files` that no staff path
 * may return or change. Every source file with a statement on `files` therefore either
 * uses the helper module or is listed in REVIEWED_SAFE with the reason it cannot reach
 * one. A new query on `files` fails this test until one of the two is true.
 */
import { describe, expect, it } from "@jest/globals";
import fs from "fs";
import path from "path";
import {
  VENDOR_EVIDENCE_SOURCE,
  isVendorEvidenceSource,
  notVendorEvidence,
} from "../vendorEvidence";

const SERVERS_ROOT = path.resolve(__dirname, "../../..");
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "coverage",
  "database",
  "scripts",
  "tests",
  "__tests__",
  // Git-ignored leftovers of the removed plugin system; not part of the build.
  "temp",
]);
const FILES_STATEMENT = /\b(FROM|JOIN|UPDATE|INTO)\s+files\b/i;
const HELPER_IMPORT = /import[^;]*vendorEvidence"/;

/** Files with a statement on `files` that cannot reach vendor evidence, and why. */
const REVIEWED_SAFE: Record<string, string> = {
  "advisor/functions/useCaseFunctions.ts":
    "deletes by project_id = :id; vendor evidence has no project",
  "controllers/postMarketMonitoring.ctrl.ts":
    "joins on post_market_monitoring_reports.file_id, set only by the report generator",
  "services/automations/actions/fileExpirySweep.ts":
    "background sweep that requires uploaded_by IS NOT NULL; vendor evidence has no uploader",
  "utils/dashboard.utils.ts": "counts only sources matching '%report%'",
  "utils/files/getUserFilesMetaData.utils.ts":
    "inner join on projects by files.project_id; vendor evidence has no project",
  "utils/framework.utils.ts": "requires project_id = :project_id and a framework source list",
  "utils/postMarketMonitoring.utils.ts":
    "joins on post_market_monitoring_reports.file_id, set only by the report generator",
  "utils/reportRun.utils.ts": "a comment only; the delete goes through deleteFileById",
  "utils/reporting.utils.ts": "requires source IN the report source list",
  "utils/user.utils.ts":
    "joins on users.profile_photo_id, set only to the photo uploaded in the same request",
  "utils/vendorAssessments/assessment.utils.ts": "the vendor evidence feature's own reader/writer",
  "utils/vendorAssessments/portal.utils.ts": "the vendor evidence feature's own reader/writer",
};

const sourceFiles = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(full);
    }
    const isSource =
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".spec.ts");
    return isSource ? [full] : [];
  });

const relative = (file: string) => path.relative(SERVERS_ROOT, file).split(path.sep).join("/");

describe("statements on the files table leave out vendor evidence", () => {
  const withFilesStatement = sourceFiles(SERVERS_ROOT)
    .map((file) => ({ name: relative(file), text: fs.readFileSync(file, "utf8") }))
    .filter(({ text }) => FILES_STATEMENT.test(text));
  const usesHelper = new Set(
    withFilesStatement.filter(({ text }) => HELPER_IMPORT.test(text)).map(({ name }) => name),
  );

  it("finds the statements it is meant to guard", () => {
    expect(withFilesStatement.length).toBeGreaterThan(10);
    expect(usesHelper.has("utils/files/file.utils.ts")).toBe(true);
    expect(usesHelper.has("utils/fileUpload.utils.ts")).toBe(true);
  });

  it("every file that queries files uses the helper or is reviewed as safe", () => {
    const unguarded = withFilesStatement
      .map(({ name }) => name)
      .filter((name) => !usesHelper.has(name) && !(name in REVIEWED_SAFE));
    expect(unguarded).toEqual([]);
  });

  it("has no stale reviewed entry", () => {
    const names = new Set(withFilesStatement.map(({ name }) => name));
    const stale = Object.keys(REVIEWED_SAFE).filter((name) => !names.has(name));
    expect(stale).toEqual([]);
  });

  it("lists no reviewed file that uses the helper", () => {
    expect(Object.keys(REVIEWED_SAFE).filter((name) => usesHelper.has(name))).toEqual([]);
  });

  it("gives a reason for every reviewed file", () => {
    for (const reason of Object.values(REVIEWED_SAFE)) {
      expect(reason.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("vendorEvidence helper", () => {
  it("builds the condition for an aliased row", () => {
    expect(notVendorEvidence("f")).toBe(`f.source IS DISTINCT FROM '${VENDOR_EVIDENCE_SOURCE}'`);
  });

  it("builds the condition for a statement without an alias", () => {
    expect(notVendorEvidence("")).toBe(`source IS DISTINCT FROM '${VENDOR_EVIDENCE_SOURCE}'`);
  });

  it("recognises the source whatever its case or padding", () => {
    expect(isVendorEvidenceSource(VENDOR_EVIDENCE_SOURCE)).toBe(true);
    expect(isVendorEvidenceSource(`  ${VENDOR_EVIDENCE_SOURCE.toUpperCase()} `)).toBe(true);
    expect(isVendorEvidenceSource("File Manager")).toBe(false);
    expect(isVendorEvidenceSource("")).toBe(false);
    expect(isVendorEvidenceSource(null)).toBe(false);
    expect(isVendorEvidenceSource(undefined)).toBe(false);
    expect(isVendorEvidenceSource(42)).toBe(false);
  });
});
