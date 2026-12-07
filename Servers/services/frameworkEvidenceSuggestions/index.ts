/**
 * Framework evidence suggestions: requesting a run, reading the status, and
 * accepting or dismissing a suggestion.
 *
 * Accepting links the file to the requirement exactly as attaching it in the
 * requirement's drawer does (createFileEntityLink, link_type "evidence") and
 * never changes the requirement's status. See runner.ts for the job.
 */

import { createFileEntityLink } from "../../repositories/file.repository";
import { canUserAccessFile } from "../../utils/fileUpload.utils";
import { hasPendingApprovalQuery } from "../../utils/approvalRequest.utils";
import { getLLMKeysWithKeyQuery } from "../../utils/llmKey.utils";
import { withOrganizationScope } from "../../utils/slackWebhook.utils";
import {
  countSuggestionsQuery,
  countUnmatchedProjectFilesQuery,
  decideSuggestionQuery,
  getLinkedFileQuery,
  getRequirementRowsQuery,
  getRequirementSource,
  getRunQuery,
  getUnanalyzedProjectFileIdsQuery,
  lockSuggestionQuery,
  requirementsHash,
  type LinkedFile,
  type RunRow,
  type SuggestionStatus,
  type Viewer,
} from "../../utils/frameworkEvidenceSuggestions.utils";

export {
  queueFrameworkEvidenceRun,
  requestFrameworkEvidenceSuggestions,
  startEvidenceSuggestionsOnAdd,
  startFrameworkEvidenceRun,
} from "./request";

export interface SuggestionStatusSummary {
  /** False for a framework that gets no suggestions; the rest is then empty. */
  supported: boolean;
  /** The last run's state, "not_run" before the first. */
  state: "not_run" | RunRow["status"];
  /** The organization has no LLM key now. */
  no_llm_key: boolean;
  counts: Record<SuggestionStatus, number>;
  /**
   * The use case's files the viewer may read that have no analysis and that
   * "Analyze and match" would try (no text and recent failures left out).
   */
  unanalyzed_files: number;
  /**
   * The viewer's analyzed files not yet matched, in their current analysis,
   * against the current requirements: left over by the per-run cap, failed
   * in their match, or analyzed since.
   */
  unmatched_files: number;
  /** The use case awaits approval: suggestions cannot be decided meanwhile. */
  pending_approval: boolean;
  last_run: Omit<RunRow, "status"> | null;
}

export async function getSuggestionStatus(
  organizationId: number,
  projectId: number,
  frameworkId: number,
  viewer: Viewer,
): Promise<SuggestionStatusSummary> {
  const source = getRequirementSource(frameworkId);
  if (!source) {
    return {
      supported: false,
      state: "not_run",
      no_llm_key: false,
      counts: { suggested: 0, accepted: 0, dismissed: 0 },
      unanalyzed_files: 0,
      unmatched_files: 0,
      pending_approval: false,
      last_run: null,
    };
  }

  const [run, counts, unanalyzed, keys, requirements, pendingApproval] = await Promise.all([
    getRunQuery(organizationId, projectId, frameworkId),
    countSuggestionsQuery(source, organizationId, projectId, viewer),
    getUnanalyzedProjectFileIdsQuery(organizationId, projectId, viewer),
    getLLMKeysWithKeyQuery(organizationId),
    getRequirementRowsQuery(source, organizationId, projectId),
    hasPendingApprovalQuery(projectId, "use_case", organizationId),
  ]);
  const unmatched =
    requirements.length === 0
      ? 0
      : await countUnmatchedProjectFilesQuery(
          organizationId,
          projectId,
          viewer,
          frameworkId,
          requirementsHash(requirements),
        );

  const lastRun: SuggestionStatusSummary["last_run"] = run
    ? {
        mode: run.mode,
        files_analyzed: run.files_analyzed,
        files_checked: run.files_checked,
        suggestions_created: run.suggestions_created,
        started_at: run.started_at,
        finished_at: run.finished_at,
      }
    : null;

  return {
    supported: true,
    state: run ? run.status : "not_run",
    no_llm_key: keys.length === 0,
    counts,
    unanalyzed_files: unanalyzed.length,
    unmatched_files: unmatched,
    pending_approval: pendingApproval,
    last_run: lastRun,
  };
}

export type Decision = Exclude<SuggestionStatus, "suggested">;

export type DecisionOutcome =
  | { kind: "not_found" }
  | { kind: "already_decided"; status: SuggestionStatus }
  | { kind: "pending_approval" }
  | { kind: "requirement_gone" }
  | { kind: "file_forbidden" }
  | {
      kind: "decided";
      suggestion: { id: number; status: Decision; file_id: number; impl_id: number };
      /** The linked file, on accept. */
      file: LinkedFile | null;
      /** False when the file was already linked to the requirement. */
      link_created: boolean;
    };

/**
 * Accept or dismiss one suggestion as `viewer`. The caller has checked write
 * access to the suggestion's use case and the framework.edit permission.
 */
export async function decideSuggestion(params: {
  suggestionId: number;
  organizationId: number;
  viewer: Viewer;
  decision: Decision;
}): Promise<DecisionOutcome> {
  const { suggestionId, organizationId, viewer, decision } = params;
  // A managed transaction scoped to the organization: it commits when this
  // resolves (a refusal has written nothing) and rolls back when it throws.
  return withOrganizationScope(organizationId, async (transaction): Promise<DecisionOutcome> => {
    const suggestion = await lockSuggestionQuery(suggestionId, organizationId, transaction);
    // A suggestion private to someone else is not disclosed.
    if (
      !suggestion ||
      (suggestion.private_to_user_id != null &&
        Number(suggestion.private_to_user_id) !== viewer.userId)
    ) {
      return { kind: "not_found" };
    }
    if (suggestion.status !== "suggested") {
      return { kind: "already_decided", status: suggestion.status };
    }
    if (
      !(await canUserAccessFile(
        Number(suggestion.file_id),
        viewer.userId,
        viewer.role,
        organizationId,
      ))
    ) {
      return { kind: "file_forbidden" };
    }

    let file: LinkedFile | null = null;
    let linkCreated = false;
    if (decision === "accepted") {
      const projectId = Number(suggestion.project_id);
      // The requirement's own save is refused while the use case awaits
      // approval; linking evidence to it is too.
      if (await hasPendingApprovalQuery(projectId, "use_case", organizationId, transaction)) {
        return { kind: "pending_approval" };
      }
      const source = getRequirementSource(Number(suggestion.framework_id));
      const requirement = source
        ? await getRequirementRowsQuery(
            source,
            organizationId,
            projectId,
            { entityType: suggestion.entity_type, implId: Number(suggestion.impl_id) },
            transaction,
          )
        : [];
      if (requirement.length === 0) {
        return { kind: "requirement_gone" };
      }

      const link = await createFileEntityLink(
        {
          file_id: Number(suggestion.file_id),
          framework_type: suggestion.framework_type,
          entity_type: suggestion.entity_type,
          entity_id: Number(suggestion.impl_id),
          project_id: projectId,
          link_type: "evidence",
          created_by: viewer.userId,
        },
        organizationId,
        transaction,
      );
      linkCreated = link !== null;
      file = await getLinkedFileQuery(Number(suggestion.file_id), organizationId, transaction);
    }

    await decideSuggestionQuery(suggestionId, organizationId, decision, viewer.userId, transaction);
    return {
      kind: "decided",
      suggestion: {
        id: Number(suggestion.id),
        status: decision,
        file_id: Number(suggestion.file_id),
        impl_id: Number(suggestion.impl_id),
      },
      file,
      link_created: linkCreated,
    };
  });
}
