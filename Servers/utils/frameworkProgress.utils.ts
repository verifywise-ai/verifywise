/**
 * The progress of one framework instantiated on a use case, as the console's
 * progress bars count it. Each framework stores its progress in its own
 * tables, keyed by the projects_frameworks row, so the counts come from that
 * framework's own queries, all filtered by the organization. Used by the MCP
 * get_compliance_posture tool and the advisor's get_project_compliance_progress.
 */
import { countAnswersEUByProjectId, countSubControlsEUByProjectId } from "./eu.utils";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID } from "../structures/EU-AI-Act-Organization/euAiActOrganization";
import {
  countAnnexCategoriesISOByProjectId,
  countSubClausesISOByProjectId as countSubClauses42001ByProjectId,
} from "./iso42001.utils";
import {
  countAnnexControlsISOByProjectId,
  countSubClausesISOByProjectId as countSubClauses27001ByProjectId,
} from "./iso27001.utils";
import { countNISTAIRMFSubcategoriesProgress } from "./nist_ai_rmf.subcategory.utils";
import { getFrameworkDashboardQuery } from "./frameworkImpl.utils";
import logger from "./logger/fileLogger";

/** The projects_frameworks row whose progress is counted. */
export interface ProjectFrameworkRef {
  project_framework_id: number;
  framework_id: number;
}

export function percentage(done: number, total: number): number | null {
  return total > 0 ? Math.round((done / total) * 100) : null;
}

/**
 * The progress of one instantiated framework.
 *
 * Each framework counts different things — EU AI Act has subcontrols and
 * assessment answers, both ISO frameworks have clauses and annexes — so the
 * tracks are named rather than flattened into one number that would mean
 * something different per framework.
 */
export async function frameworkProgress(
  row: ProjectFrameworkRef,
  organizationId: number,
): Promise<Record<string, unknown>> {
  const tracks: Record<string, unknown> = {};

  if (row.framework_id === 1 || row.framework_id === EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID) {
    // EU AI Act (organization) keeps its items in the EU AI Act tables; the
    // counts take only the items of the row's own framework.
    const controls = await countSubControlsEUByProjectId(row.project_framework_id, organizationId);
    const answers = await countAnswersEUByProjectId(row.project_framework_id, organizationId);
    const totalControls = parseInt(controls.totalSubcontrols, 10) || 0;
    const doneControls = parseInt(controls.doneSubcontrols, 10) || 0;
    const totalQuestions = parseInt(answers.totalAssessments, 10) || 0;
    const doneQuestions = parseInt(answers.answeredAssessments, 10) || 0;
    tracks.controls = {
      total: totalControls,
      done: doneControls,
      percent: percentage(doneControls, totalControls),
    };
    tracks.assessment = {
      total: totalQuestions,
      answered: doneQuestions,
      percent: percentage(doneQuestions, totalQuestions),
    };
    if (row.framework_id === EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID) tracks.scope = "organization";
  } else if (row.framework_id === 2) {
    const clauses = await countSubClauses42001ByProjectId(row.project_framework_id, organizationId);
    const annexes = await countAnnexCategoriesISOByProjectId(
      row.project_framework_id,
      organizationId,
    );
    const totalClauses = parseInt(clauses.totalSubclauses, 10) || 0;
    const doneClauses = parseInt(clauses.doneSubclauses, 10) || 0;
    const totalAnnexes = parseInt(annexes.totalAnnexcategories, 10) || 0;
    const doneAnnexes = parseInt(annexes.doneAnnexcategories, 10) || 0;
    tracks.clauses = {
      total: totalClauses,
      done: doneClauses,
      percent: percentage(doneClauses, totalClauses),
    };
    tracks.annexCategories = {
      total: totalAnnexes,
      done: doneAnnexes,
      percent: percentage(doneAnnexes, totalAnnexes),
    };
  } else if (row.framework_id === 3) {
    const clauses = await countSubClauses27001ByProjectId(row.project_framework_id, organizationId);
    const annexes = await countAnnexControlsISOByProjectId(
      row.project_framework_id,
      organizationId,
    );
    const totalClauses = parseInt(clauses.totalSubclauses, 10) || 0;
    const doneClauses = parseInt(clauses.doneSubclauses, 10) || 0;
    const totalAnnexes = parseInt(annexes.totalAnnexControls, 10) || 0;
    const doneAnnexes = parseInt(annexes.doneAnnexControls, 10) || 0;
    tracks.clauses = {
      total: totalClauses,
      done: doneClauses,
      percent: percentage(doneClauses, totalClauses),
    };
    tracks.annexControls = {
      total: totalAnnexes,
      done: doneAnnexes,
      percent: percentage(doneAnnexes, totalAnnexes),
    };
  } else if (row.framework_id === 4) {
    // Organization-scoped, so the same figures appear against every use case
    // this framework is attached to.
    const subcategories = await countNISTAIRMFSubcategoriesProgress(organizationId);
    tracks.subcategories = {
      total: subcategories.totalSubcategories,
      done: subcategories.doneSubcategories,
      percent: percentage(subcategories.doneSubcategories, subcategories.totalSubcategories),
      scope: "organization",
    };
  } else {
    // A bundled framework counts its implementation items, as its dashboard
    // does. A framework without a bundled structure reports nothing.
    // One framework's failing count must not fail the whole report.
    let counts: Awaited<ReturnType<typeof getFrameworkDashboardQuery>> = null;
    try {
      counts = await getFrameworkDashboardQuery(
        row.framework_id,
        row.project_framework_id,
        organizationId,
      );
    } catch (error) {
      logger.error(
        `Framework progress failed for framework ${row.framework_id}, projects_frameworks ${row.project_framework_id}:`,
        error,
      );
      tracks.note = "Progress for this framework could not be counted.";
      return tracks;
    }
    if (counts) {
      tracks.items = {
        total: counts.progress.total,
        done: counts.progress.done,
        percent: percentage(counts.progress.done, counts.progress.total),
      };
    } else {
      tracks.note = "This framework does not report progress through the core control tables.";
    }
  }

  return tracks;
}
