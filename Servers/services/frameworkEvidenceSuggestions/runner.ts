/**
 * Framework evidence suggestions: the background job.
 *
 * Queued after a framework is added to a use case ("match"), and by the
 * "Analyze and match" button ("analyze_and_match"). It compares the use case's
 * files that have an AI analysis the requesting user can see with the
 * framework's requirements and stores each match as a suggestion awaiting a
 * decision. It never links a file and never changes a requirement.
 *
 * Only the "analyze_and_match" mode analyzes files, and only files with no
 * analysis at all, as the requesting user, through the same service the
 * analyze button uses (services/evidenceAnalysis.service.ts).
 *
 * Without an LLM key nothing is stored and the run ends as no_llm_key.
 */

import logger from "../../utils/logger/fileLogger";
import { getLLMKeysWithKeyQuery, getLLMProviderUrl } from "../../utils/llmKey.utils";
import { createModelFromKey } from "../../advisor/llmModelFactory";
import { embeddingKeyFor, type LLMProvider } from "../../advisor/llmProviders";
import {
  matchControlsSemantic,
  type ControlCandidate,
} from "../../advisor/evidenceAnalyzer/controlMatcher";
import type { EmbeddingMatcherKey } from "../../advisor/evidenceAnalyzer/embeddingMatcher";
import { analyzeFileForUser } from "../evidenceAnalysis.service";
import {
  finishRunQuery,
  getAnalyzedProjectFilesQuery,
  getExistingLinkKeysQuery,
  getRequirementRowsQuery,
  getRequirementSource,
  getUnanalyzedProjectFileIdsQuery,
  linkKey,
  upsertSuggestionQuery,
  type RequirementRow,
  type RequirementSource,
  type RunMode,
  type Viewer,
} from "../../utils/frameworkEvidenceSuggestions.utils";

export interface FrameworkEvidenceJobData {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  /** The user the run acts for: whose analyses it reads and whose files it may analyze. */
  userId: number;
  role: string;
  mode: RunMode;
}

/**
 * The most files one "Analyze and match" run analyzes, to bound what one
 * click can spend on the organization's LLM key. The rest stay unanalyzed and
 * are counted in the status, so another click carries on.
 */
export const MAX_FILES_ANALYZED_PER_RUN = 25;

interface OrgMatcherModel {
  model: unknown;
  embeddingKey?: EmbeddingMatcherKey;
}

/**
 * The model the analyzer would use for this organization (its first LLM key,
 * as analyzeFileForUser picks it), or null without a key.
 */
export async function resolveOrgMatcherModel(
  organizationId: number,
): Promise<OrgMatcherModel | null> {
  const keys = await getLLMKeysWithKeyQuery(organizationId);
  const key = keys[0];
  if (!key) return null;
  const provider = key.name as LLMProvider;
  const baseURL = key.url || getLLMProviderUrl(provider);
  const model = createModelFromKey({
    name: key.name,
    key: key.key || "",
    url: baseURL,
    model: key.model,
    custom_headers: key.custom_headers ?? null,
  });
  const embeddingKey = embeddingKeyFor({
    provider,
    apiKey: key.key || "",
    baseURL,
    headers: key.custom_headers || undefined,
  });
  return { model, embeddingKey };
}

/** JSONB arrays come back parsed; rows written as JSON text come back as strings. */
const asStringArray = (value: unknown): string[] => {
  const parsed =
    typeof value === "string"
      ? (() => {
          try {
            return JSON.parse(value);
          } catch {
            return [];
          }
        })()
      : value;
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
};

/** What the matcher reads about a requirement besides its title. */
const describeRequirement = (r: RequirementRow): string | undefined => {
  const examples = asStringArray(r.evidence_examples);
  const parts = [
    r.description,
    r.summary,
    examples.length > 0 ? `Evidence examples: ${examples.join("; ")}` : null,
  ].filter((p): p is string => !!p && p.trim().length > 0);
  return parts.length > 0 ? parts.join(" ") : undefined;
};

const candidateKey = (matcherKey: string, structId: number) => `${matcherKey}:${structId}`;

/**
 * Match the use case's analyzed files against the framework's requirements
 * and store new suggestions. A pair whose file is already linked to the
 * requirement is skipped.
 */
export async function matchProjectFiles(
  source: RequirementSource,
  data: Pick<FrameworkEvidenceJobData, "organizationId" | "projectId" | "frameworkId">,
  viewer: Viewer,
  llm: OrgMatcherModel,
): Promise<{ filesChecked: number; suggestionsCreated: number }> {
  const { organizationId, projectId, frameworkId } = data;
  const requirements = await getRequirementRowsQuery(source, organizationId, projectId);
  if (requirements.length === 0) return { filesChecked: 0, suggestionsCreated: 0 };

  const candidates: ControlCandidate[] = requirements.map((r) => ({
    control_id: Number(r.struct_id),
    framework_type: r.matcher_key,
    control_title: r.title,
    control_description: describeRequirement(r),
  }));
  const requirementByCandidate = new Map(
    requirements.map((r) => [candidateKey(r.matcher_key, Number(r.struct_id)), r]),
  );

  const files = await getAnalyzedProjectFilesQuery(organizationId, projectId, viewer);
  const linked = await getExistingLinkKeysQuery(
    organizationId,
    source.frameworkType,
    files.map((f) => Number(f.file_id)),
  );

  let suggestionsCreated = 0;
  for (const file of files) {
    const fileId = Number(file.file_id);
    const matches = await matchControlsSemantic({
      model: llm.model,
      summary: file.summary ?? "",
      keyFindings: asStringArray(file.key_findings),
      complianceAreas: asStringArray(file.compliance_areas),
      embeddingKey: llm.embeddingKey,
      candidates,
    });

    for (const match of matches) {
      const requirement = requirementByCandidate.get(
        candidateKey(match.framework_type, match.control_id),
      );
      if (!requirement) continue;
      const implId = Number(requirement.impl_id);
      if (linked.has(linkKey(fileId, requirement.entity_type, implId))) continue;

      const written = await upsertSuggestionQuery({
        organizationId,
        projectId,
        frameworkId,
        frameworkType: source.frameworkType,
        entityType: requirement.entity_type,
        implId,
        structId: Number(requirement.struct_id),
        fileId,
        matchScore: match.match_score,
        rationale: match.rationale,
        matchedAreas: match.matched_areas,
        // A private analysis is its author's alone, and so is what it suggests.
        privateToUserId: file.visibility === "private" ? Number(file.analyzed_by) : null,
        createdByUserId: viewer.userId,
      });
      if (written) suggestionsCreated += 1;
    }
  }

  return { filesChecked: files.length, suggestionsCreated };
}

/**
 * Analyze the use case's files that have no analysis yet, as the user, up to
 * MAX_FILES_ANALYZED_PER_RUN. A file the analysis refuses (no text, another
 * member's analysis landed meanwhile) is skipped; one that fails is logged and
 * skipped.
 */
async function analyzeUnanalyzedFiles(data: FrameworkEvidenceJobData): Promise<number> {
  const viewer = { userId: data.userId, role: data.role };
  const fileIds = (
    await getUnanalyzedProjectFileIdsQuery(data.organizationId, data.projectId, viewer)
  ).slice(0, MAX_FILES_ANALYZED_PER_RUN);

  let analyzed = 0;
  for (const fileId of fileIds) {
    try {
      const outcome = await analyzeFileForUser({
        fileId,
        organizationId: data.organizationId,
        userId: data.userId,
        visibility: "public",
        // Never replace another member's analysis from a batch.
        canOverride: false,
      });
      if (outcome.kind === "analyzed") analyzed += 1;
      if (outcome.kind === "no_llm_key") break;
    } catch (error) {
      logger.warn(`[frameworkEvidenceSuggestions] analysis of file ${fileId} failed`, error);
    }
  }
  return analyzed;
}

/** The job. Records its outcome on the run row; never throws. */
export async function runFrameworkEvidenceSuggestions(data: FrameworkEvidenceJobData) {
  const { organizationId, projectId, frameworkId } = data;
  const scope = { organizationId, projectId, frameworkId };
  try {
    const source = getRequirementSource(frameworkId);
    if (!source) {
      await finishRunQuery({ ...scope, status: "done" });
      return;
    }

    const llm = await resolveOrgMatcherModel(organizationId);
    if (!llm) {
      await finishRunQuery({ ...scope, status: "no_llm_key" });
      return;
    }

    const filesAnalyzed =
      data.mode === "analyze_and_match" ? await analyzeUnanalyzedFiles(data) : 0;
    const { filesChecked, suggestionsCreated } = await matchProjectFiles(
      source,
      scope,
      { userId: data.userId, role: data.role },
      llm,
    );
    await finishRunQuery({
      ...scope,
      status: "done",
      filesAnalyzed,
      filesChecked,
      suggestionsCreated,
    });
  } catch (error) {
    logger.error(
      `[frameworkEvidenceSuggestions] run failed for project ${projectId}, framework ${frameworkId}`,
      error,
    );
    try {
      await finishRunQuery({ ...scope, status: "failed" });
    } catch (finishError) {
      logger.error("[frameworkEvidenceSuggestions] could not record the failed run", finishError);
    }
  }
}
