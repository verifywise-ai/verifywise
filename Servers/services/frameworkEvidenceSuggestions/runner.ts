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
 *
 * The job holds the run row's token (startRunQuery): it refreshes the row's
 * heartbeat per file and alone can finish it, so a job whose run went stale
 * and was replaced stops at its next file and changes nothing. When it
 * finishes it starts the "Analyze and match" recorded during its run, if any.
 *
 * Row-level security: the worker uses the shared connection (database/db.ts),
 * which is the non-owner verifywise_app role when RLS_ENFORCEMENT_ENABLED is
 * true and DB_APP_USER is set, and the owner role otherwise. A background job
 * has no request scope, so every tenant read and write here (requirements,
 * links, LLM keys, files, analyses, suggestions, runs) runs inside
 * inOrganizationScope: a transaction with app.current_org set. The queries
 * this file issues pass that transaction; analyzeFileForUser's queries take
 * none and are routed through it by enableRlsQueryScoping, which is active
 * whenever the app role is (both need RLS_ENFORCEMENT_ENABLED). An analysis
 * holds its transaction across its model call, one file at a time.
 */

import type { Transaction } from "sequelize";
import logger from "../../utils/logger/fileLogger";
import { asyncLocalStorage } from "../../utils/context/context";
import { withOrganizationScope } from "../../utils/slackWebhook.utils";
import { getLLMKeysWithKeyQuery, getLLMProviderUrl } from "../../utils/llmKey.utils";
import { createModelFromKey } from "../../advisor/llmModelFactory";
import { embeddingKeyFor, type LLMProvider } from "../../advisor/llmProviders";
import {
  matchControlsSemantic,
  type ControlCandidate,
} from "../../advisor/evidenceAnalyzer/controlMatcher";
import type { EmbeddingMatcherKey } from "../../advisor/evidenceAnalyzer/embeddingMatcher";
import { analyzeFileForUser } from "../evidenceAnalysis.service";
import { queueFrameworkEvidenceRun, startFrameworkEvidenceRun } from "./request";
import {
  clearAnalysisAttemptQuery,
  finishRunQuery,
  recordAnalysisAttemptQuery,
  recordMatchedFileQuery,
  requirementsHash,
  takeFollowUpRunQuery,
  getAnalyzedProjectFilesQuery,
  getExistingLinkKeysQuery,
  getRequirementRowsQuery,
  getRequirementSource,
  getUnanalyzedProjectFileIdsQuery,
  heartbeatRunQuery,
  linkKey,
  upsertSuggestionQuery,
  type RequirementRow,
  type RequirementSource,
  type RunMode,
  type RunScope,
  type Viewer,
} from "../../utils/frameworkEvidenceSuggestions.utils";

/** What a caller asks for; requestFrameworkEvidenceSuggestions adds the run token. */
export interface FrameworkEvidenceRequest {
  organizationId: number;
  projectId: number;
  frameworkId: number;
  /** The user the run acts for: whose analyses it reads and whose files it may analyze. */
  userId: number;
  role: string;
  mode: RunMode;
}

export interface FrameworkEvidenceJobData extends FrameworkEvidenceRequest {
  /** The run row's token: only the job holding it can finish the run. */
  runToken: string;
}

/**
 * Requirements per matcher call. The matcher's pre-filter keeps this many per
 * key, so a chunk is seen whole: every requirement of a framework reaches the
 * model, not only the first few.
 */
export const REQUIREMENTS_PER_MATCH_CALL = 40;

/**
 * The most matcher calls per file. Cost bound: a file costs at most
 * MAX_MATCH_CALLS_PER_FILE model calls of at most REQUIREMENTS_PER_MATCH_CALL
 * candidates per key (a three-level framework has two keys), whatever the
 * framework's size. Above 240 requirements, chunks grow and the pre-filter
 * (embeddings when the key allows, keywords otherwise) picks each chunk's 40
 * per key.
 */
export const MAX_MATCH_CALLS_PER_FILE = 6;

/**
 * The most files one run matches, newest analyses first. A file already
 * matched against the same requirements with the same analysis is skipped,
 * so the next run carries on with the rest. Spend bound per run:
 * MAX_FILES_MATCHED_PER_RUN x MAX_MATCH_CALLS_PER_FILE = 50 x 6 = 300 model
 * calls, plus MAX_FILES_ANALYZED_PER_RUN (25) analyses for analyze and match.
 */
export const MAX_FILES_MATCHED_PER_RUN = 50;

/** The most suggestions kept per file, best first. */
export const MAX_SUGGESTIONS_PER_FILE = 10;

/** Split the candidates into at most MAX_MATCH_CALLS_PER_FILE ordered chunks. */
export const chunkCandidates = (candidates: ControlCandidate[]): ControlCandidate[][] => {
  const size = Math.max(
    REQUIREMENTS_PER_MATCH_CALL,
    Math.ceil(candidates.length / MAX_MATCH_CALLS_PER_FILE),
  );
  const chunks: ControlCandidate[][] = [];
  for (let i = 0; i < candidates.length; i += size) chunks.push(candidates.slice(i, i + size));
  return chunks;
};

/** The run was replaced while this job worked: stop without touching it. */
class RunReplacedError extends Error {}

/**
 * Run `work` in an organization-scoped transaction (app.current_org set).
 * Queries inside it that pass no transaction are routed through it too, by
 * enableRlsQueryScoping, which reads the transaction from asyncLocalStorage.
 */
export const inOrganizationScope = <T>(
  organizationId: number,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> =>
  withOrganizationScope(organizationId, (transaction) =>
    asyncLocalStorage.run({ organizationId, transaction }, () => work(transaction)),
  );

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
  const keys = await inOrganizationScope(organizationId, (transaction) =>
    getLLMKeysWithKeyQuery(organizationId, transaction),
  );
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
 * requirement is skipped. `filesFailed` counts files whose match call failed
 * (the model refused, the key was revoked).
 */
export async function matchProjectFiles(
  source: RequirementSource,
  run: RunScope,
  viewer: Viewer,
  llm: OrgMatcherModel,
): Promise<{ filesChecked: number; filesFailed: number; suggestionsCreated: number }> {
  const { organizationId, projectId, frameworkId } = run;
  const requirements = await inOrganizationScope(organizationId, (transaction) =>
    getRequirementRowsQuery(source, organizationId, projectId, undefined, transaction),
  );
  if (requirements.length === 0) return { filesChecked: 0, filesFailed: 0, suggestionsCreated: 0 };

  const candidates: ControlCandidate[] = requirements.map((r) => ({
    control_id: Number(r.struct_id),
    framework_type: r.matcher_key,
    control_title: r.title,
    control_description: describeRequirement(r),
  }));
  const chunks = chunkCandidates(candidates);
  const requirementByCandidate = new Map(
    requirements.map((r) => [candidateKey(r.matcher_key, Number(r.struct_id)), r]),
  );

  const hash = requirementsHash(requirements);
  const { files, linked } = await inOrganizationScope(organizationId, async (transaction) => {
    const selected = await getAnalyzedProjectFilesQuery(
      organizationId,
      projectId,
      viewer,
      { frameworkId, requirementsHash: hash, limit: MAX_FILES_MATCHED_PER_RUN },
      transaction,
    );
    const links = await getExistingLinkKeysQuery(
      organizationId,
      source.frameworkType,
      selected.map((f) => Number(f.file_id)),
      transaction,
    );
    return { files: selected, linked: links };
  });

  const matchedState = (file: (typeof files)[number]) => ({
    organizationId,
    projectId,
    frameworkId,
    fileId: Number(file.file_id),
    analysisId: Number(file.analysis_id),
    analysisAt: file.analyzed_at,
    requirementsHash: hash,
  });

  let suggestionsCreated = 0;
  let filesFailed = 0;
  for (const file of files) {
    await heartbeat(run);
    const fileId = Number(file.file_id);
    let matches: Awaited<ReturnType<typeof matchControlsSemantic>> = [];
    try {
      for (const chunk of chunks) {
        matches.push(
          ...(await matchControlsSemantic({
            model: llm.model,
            summary: file.summary ?? "",
            keyFindings: asStringArray(file.key_findings),
            complianceAreas: asStringArray(file.compliance_areas),
            embeddingKey: llm.embeddingKey,
            candidates: chunk,
            preFilterMaxPerFramework: REQUIREMENTS_PER_MATCH_CALL,
            finalCap: MAX_SUGGESTIONS_PER_FILE,
          })),
        );
      }
    } catch (error) {
      // Recorded as failed: not offered again (status unmatched_files) nor
      // picked by a run for FAILED_MATCH_RETRY_HOURS, unless its analysis
      // or the requirements change.
      filesFailed += 1;
      logger.warn(`[frameworkEvidenceSuggestions] matching file ${fileId} failed`, error);
      await inOrganizationScope(organizationId, (transaction) =>
        recordMatchedFileQuery({ ...matchedState(file), failed: true }, transaction),
      );
      continue;
    }
    matches = matches
      .sort((x, y) => y.match_score - x.match_score)
      .slice(0, MAX_SUGGESTIONS_PER_FILE);

    const inserted = await inOrganizationScope(organizationId, async (transaction) => {
      let count = 0;
      for (const match of matches) {
        const requirement = requirementByCandidate.get(
          candidateKey(match.framework_type, match.control_id),
        );
        if (!requirement) continue;
        const implId = Number(requirement.impl_id);
        if (linked.has(linkKey(fileId, requirement.entity_type, implId))) continue;

        const written = await upsertSuggestionQuery(
          {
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
          },
          transaction,
        );
        if (written === "inserted") count += 1;
      }
      await recordMatchedFileQuery(matchedState(file), transaction);
      return count;
    });
    suggestionsCreated += inserted;
  }

  return { filesChecked: files.length, filesFailed, suggestionsCreated };
}

/** Refresh the run's heartbeat; stop the job when the run is no longer its own. */
async function heartbeat(run: RunScope): Promise<void> {
  const mine = await inOrganizationScope(run.organizationId, (transaction) =>
    heartbeatRunQuery(run, transaction),
  );
  if (!mine) throw new RunReplacedError();
}

/**
 * Analyze the use case's files that have no analysis yet, as the user, up to
 * MAX_FILES_ANALYZED_PER_RUN. A file with no text is recorded and skipped
 * from then on; one whose analysis failed (the model call failed, or it
 * threw) is recorded and retried after FAILED_ANALYSIS_RETRY_HOURS, so the
 * batch reaches files it has not tried. A failed model call stores nothing
 * (no heuristic fallback). Returns how many files were analyzed.
 */
async function analyzeUnanalyzedFiles(
  data: FrameworkEvidenceJobData,
  run: RunScope,
): Promise<number> {
  const { organizationId } = data;
  const viewer = { userId: data.userId, role: data.role };
  const fileIds = (
    await inOrganizationScope(organizationId, (transaction) =>
      getUnanalyzedProjectFileIdsQuery(organizationId, data.projectId, viewer, transaction),
    )
  ).slice(0, MAX_FILES_ANALYZED_PER_RUN);
  const record = (fileId: number, outcome: "no_text" | "failed") =>
    inOrganizationScope(organizationId, (transaction) =>
      recordAnalysisAttemptQuery(organizationId, fileId, outcome, transaction),
    );

  let analyzed = 0;
  for (const fileId of fileIds) {
    await heartbeat(run);
    let outcome: Awaited<ReturnType<typeof analyzeFileForUser>>;
    try {
      // One scoped transaction per file: the analysis's reads and its write,
      // and clearing an earlier failed attempt once it succeeds.
      outcome = await inOrganizationScope(organizationId, async (transaction) => {
        const result = await analyzeFileForUser({
          fileId,
          organizationId,
          userId: data.userId,
          visibility: "public",
          // Never replace another member's analysis from a batch.
          canOverride: false,
          // Never link a file without a person accepting it.
          applyControlLinks: false,
          // Keep no gradeless fallback: record the failure and retry later.
          storeFallback: false,
        });
        if (result.kind === "analyzed") {
          await clearAnalysisAttemptQuery(organizationId, fileId, transaction);
        }
        return result;
      });
    } catch (error) {
      logger.warn(`[frameworkEvidenceSuggestions] analysis of file ${fileId} failed`, error);
      await record(fileId, "failed");
      continue;
    }
    if (outcome.kind === "no_llm_key") break;
    if (outcome.kind === "analyzed") {
      analyzed += 1;
    } else if (outcome.kind === "no_text") {
      await record(fileId, "no_text");
    } else if (outcome.kind === "analysis_failed") {
      await record(fileId, "failed");
    }
  }
  return analyzed;
}

/** The job. Records its outcome on the run row; never throws. */
export async function runFrameworkEvidenceSuggestions(data: FrameworkEvidenceJobData) {
  const { organizationId, projectId, frameworkId, runToken } = data;
  const run: RunScope = { organizationId, projectId, frameworkId, runToken };
  // Finish the run and take the follow-up recorded during it, in one
  // transaction; then start that follow-up.
  const finish = async (
    result: Omit<Parameters<typeof finishRunQuery>[0], keyof RunScope>,
  ): Promise<void> => {
    const followUp = await inOrganizationScope(organizationId, async (transaction) =>
      (await finishRunQuery({ ...run, ...result }, transaction))
        ? takeFollowUpRunQuery(run, transaction)
        : null,
    );
    if (!followUp) return;
    const request = {
      organizationId,
      projectId,
      frameworkId,
      userId: followUp.userId,
      role: followUp.role,
      mode: "analyze_and_match" as const,
    };
    try {
      const token = await startFrameworkEvidenceRun(request);
      if (token) await queueFrameworkEvidenceRun(request, token);
    } catch (error) {
      logger.error(
        `[frameworkEvidenceSuggestions] could not start the follow-up run for project ${projectId}, framework ${frameworkId}`,
        error,
      );
    }
  };
  try {
    const source = getRequirementSource(frameworkId);
    if (!source) {
      await finish({ status: "done" });
      return;
    }

    const llm = await resolveOrgMatcherModel(organizationId);
    if (!llm) {
      await finish({ status: "no_llm_key" });
      return;
    }

    const filesAnalyzed =
      data.mode === "analyze_and_match" ? await analyzeUnanalyzedFiles(data, run) : 0;
    const { filesChecked, filesFailed, suggestionsCreated } = await matchProjectFiles(
      source,
      run,
      { userId: data.userId, role: data.role },
      llm,
    );
    await finish({
      // Every file's match failing is a failed run (a revoked key, a model
      // that refuses), not a run that found nothing.
      status: filesChecked > 0 && filesFailed === filesChecked ? "failed" : "done",
      filesAnalyzed,
      filesChecked,
      suggestionsCreated,
    });
  } catch (error) {
    if (error instanceof RunReplacedError) {
      logger.warn(
        `[frameworkEvidenceSuggestions] run for project ${projectId}, framework ${frameworkId} was replaced; stopping`,
      );
      return;
    }
    logger.error(
      `[frameworkEvidenceSuggestions] run failed for project ${projectId}, framework ${frameworkId}`,
      error,
    );
    try {
      await finish({ status: "failed" });
    } catch (finishError) {
      logger.error("[frameworkEvidenceSuggestions] could not record the failed run", finishError);
    }
  }
}
