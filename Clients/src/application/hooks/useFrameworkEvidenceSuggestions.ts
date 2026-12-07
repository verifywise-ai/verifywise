import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acceptEvidenceSuggestion,
  analyzeAndMatchEvidence,
  dismissEvidenceSuggestion,
  getEvidenceSuggestionStatus,
  getEvidenceSuggestions,
  type SuggestionRequirement,
  type SuggestionRunState,
} from "../repository/frameworkEvidenceSuggestions.repository";
import { useInvalidateEvidenceGaps } from "./useEvidenceAi";

export const frameworkEvidenceSuggestionKeys = {
  all: ["framework-evidence-suggestions"] as const,
  scope: (projectId: number, frameworkId: number) =>
    [...frameworkEvidenceSuggestionKeys.all, projectId, frameworkId] as const,
  status: (projectId: number, frameworkId: number) =>
    [...frameworkEvidenceSuggestionKeys.scope(projectId, frameworkId), "status"] as const,
  listsAll: (projectId: number, frameworkId: number) =>
    [...frameworkEvidenceSuggestionKeys.scope(projectId, frameworkId), "list"] as const,
  list: (projectId: number, frameworkId: number, requirement?: SuggestionRequirement) =>
    [
      ...frameworkEvidenceSuggestionKeys.listsAll(projectId, frameworkId),
      requirement?.entityType ?? null,
      requirement?.implId ?? null,
    ] as const,
};

/** How often a running suggestion run is checked. */
export const SUGGESTION_POLL_MS = 5000;

const isValidId = (id: number | undefined | null): id is number =>
  typeof id === "number" && Number.isInteger(id) && id > 0;

/**
 * The suggestion status of a framework on a use case. Polls while a run is
 * running; when it stops, the suggestion lists are refreshed.
 */
export const useEvidenceSuggestionStatus = (
  projectId: number | undefined,
  frameworkId: number | undefined,
) => {
  const queryClient = useQueryClient();
  const enabled = isValidId(projectId) && isValidId(frameworkId);
  const query = useQuery({
    queryKey: frameworkEvidenceSuggestionKeys.status(projectId ?? 0, frameworkId ?? 0),
    queryFn: () => getEvidenceSuggestionStatus(projectId!, frameworkId!),
    enabled,
    retry: false,
    refetchInterval: (q) => (q.state.data?.state === "running" ? SUGGESTION_POLL_MS : false),
  });

  const previousState = useRef<SuggestionRunState | undefined>(undefined);
  const state = query.data?.state;
  useEffect(() => {
    if (previousState.current === "running" && state && state !== "running" && enabled) {
      queryClient.invalidateQueries({
        queryKey: frameworkEvidenceSuggestionKeys.listsAll(projectId!, frameworkId!),
      });
    }
    previousState.current = state;
  }, [state, enabled, projectId, frameworkId, queryClient]);

  return query;
};

/** Suggestions awaiting a decision, for the whole framework or one requirement. */
export const useEvidenceSuggestions = (
  projectId: number | undefined,
  frameworkId: number | undefined,
  requirement?: SuggestionRequirement,
  options?: { enabled?: boolean },
) => {
  const enabled =
    (options?.enabled ?? true) &&
    isValidId(projectId) &&
    isValidId(frameworkId) &&
    (!requirement || isValidId(requirement.implId));
  return useQuery({
    queryKey: frameworkEvidenceSuggestionKeys.list(projectId ?? 0, frameworkId ?? 0, requirement),
    queryFn: () => getEvidenceSuggestions(projectId!, frameworkId!, requirement),
    enabled,
    retry: false,
  });
};

const useInvalidateScope = (projectId: number, frameworkId: number) => {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: frameworkEvidenceSuggestionKeys.scope(projectId, frameworkId),
    });
};

/** Accept: links the file as the requirement's evidence. */
export const useAcceptEvidenceSuggestion = (projectId: number, frameworkId: number) => {
  const invalidateScope = useInvalidateScope(projectId, frameworkId);
  const invalidateGaps = useInvalidateEvidenceGaps();
  return useMutation({
    mutationFn: (id: number) => acceptEvidenceSuggestion(id),
    onSettled: () => {
      invalidateScope();
      invalidateGaps();
    },
  });
};

/** Dismiss: the pair is not suggested again. */
export const useDismissEvidenceSuggestion = (projectId: number, frameworkId: number) => {
  const invalidateScope = useInvalidateScope(projectId, frameworkId);
  return useMutation({
    mutationFn: (id: number) => dismissEvidenceSuggestion(id),
    onSettled: () => invalidateScope(),
  });
};

/** Queue a run that analyzes the use case's unanalyzed files, then matches. */
export const useAnalyzeAndMatchEvidence = (projectId: number, frameworkId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => analyzeAndMatchEvidence(projectId, frameworkId),
    onSuccess: (status) => {
      queryClient.setQueryData(
        frameworkEvidenceSuggestionKeys.status(projectId, frameworkId),
        status,
      );
    },
  });
};
