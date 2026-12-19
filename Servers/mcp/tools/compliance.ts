/**
 * Compliance tools.
 *
 * Read-only. Each framework stores its progress in its own tables, keyed by the
 * projects_frameworks row rather than by use case, so the per-framework counts
 * come from that framework's own query — the same ones the console's progress
 * bars read.
 *
 * NIST AI RMF is the exception: its subcategories are organization-scoped, not
 * per use case, so its progress is reported once for the organization.
 */

import { z } from "zod";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { calculateComplianceScore } from "../../utils/compliance.utils";
import { frameworkProgress } from "../../utils/frameworkProgress.utils";
import { requireOrganization } from "../scope";
import { listFrameworkRefs } from "../frameworks";
import { hasFrameworkBuilder } from "../../utils/framework.utils";
import { result, type ToolDef } from "../tool";

const organizationIdArg = z
  .number()
  .int()
  .positive()
  .describe("Id of the organization to report on.");

interface ProjectFrameworkRow {
  project_framework_id: number;
  framework_id: number;
  framework_name: string;
  project_id: number;
  project_title: string;
}

/** Every framework instantiated on every use case in one organization. */
async function listProjectFrameworks(organizationId: number): Promise<ProjectFrameworkRow[]> {
  return (await sequelize.query(
    `SELECT pf.id AS project_framework_id,
            pf.framework_id,
            f.name AS framework_name,
            p.id AS project_id,
            p.project_title
     FROM projects_frameworks pf
     JOIN frameworks f ON f.id = pf.framework_id
     JOIN projects p ON p.id = pf.project_id AND p.organization_id = pf.organization_id
     WHERE pf.organization_id = :organizationId
     ORDER BY p.id ASC, pf.framework_id ASC`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  )) as ProjectFrameworkRow[];
}

const getCompliancePosture: ToolDef = {
  name: "get_compliance_posture",
  title: "Get compliance posture",
  description:
    "Report how far along an organization's compliance work is: the weighted AI governance score across risk, vendor, use case, model and policy management, plus per-use-case progress for every framework it has instantiated. Use this to answer 'how compliant is this organization' or 'which use case is behind'.",
  inputSchema: {
    organizationId: organizationIdArg,
    useCaseId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Restrict the framework breakdown to a single use case."),
  },
  handler: async (args) => {
    await requireOrganization(args.organizationId);

    const rows = await listProjectFrameworks(args.organizationId);
    const scoped =
      args.useCaseId === undefined ? rows : rows.filter((row) => row.project_id === args.useCaseId);

    const useCases = new Map<number, Record<string, unknown>>();
    for (const row of scoped) {
      if (!useCases.has(row.project_id)) {
        useCases.set(row.project_id, {
          useCaseId: row.project_id,
          title: row.project_title,
          frameworks: [] as unknown[],
        });
      }
      (useCases.get(row.project_id)!.frameworks as unknown[]).push({
        frameworkId: row.framework_id,
        framework: row.framework_name,
        progress: await frameworkProgress(row, args.organizationId),
      });
    }

    const score = await calculateComplianceScore(args.organizationId);

    return result({
      organizationId: args.organizationId,
      overallScore: score.overallScore,
      calculatedAt: score.calculatedAt,
      modules: Object.fromEntries(
        Object.entries(score.modules).map(([name, module]) => [
          name,
          { score: module.score, weight: module.weight, dataPoints: module.totalDataPoints },
        ]),
      ),
      useCases: [...useCases.values()],
      // An organization with no framework attached anywhere is not an error —
      // say so, rather than letting an empty list read as a failed lookup.
      note:
        scoped.length === 0
          ? "No compliance framework is instantiated on any use case in this organization."
          : undefined,
    });
  },
};

const listFrameworks: ToolDef = {
  name: "list_frameworks",
  title: "List frameworks",
  description:
    "List the compliance frameworks this deployment ships, with the name to use when attaching one to a use case or mapping a risk to it, and whether it is organization-wide or use-case scoped. A use case can only hold frameworks of one scope.",
  inputSchema: {},
  handler: async () => {
    const frameworks = await listFrameworkRefs();
    return result({
      count: frameworks.length,
      frameworks: frameworks.map((framework) => ({
        id: framework.id,
        name: framework.name,
        scope: framework.isOrganizational ? "organization wide" : "use case",
        // Whether attaching this framework to a use case builds out its
        // controls, clauses and assessments. Every framework with a builder
        // can be attached; creation refuses the others.
        buildsControls: hasFrameworkBuilder(framework.id),
      })),
    });
  },
};

export const complianceTools: ToolDef[] = [listFrameworks, getCompliancePosture];
