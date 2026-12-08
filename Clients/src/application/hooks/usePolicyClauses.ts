/**
 * React Query hooks for policy clauses (api/v1/policies/:id/clauses), the
 * clause dialog's link options and the clause counts of the policy list.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createPolicyClause,
  deletePolicyClause,
  getPolicyClauseCounts,
  getPolicyClauseLinkOptions,
  getPolicyClauses,
  updatePolicyClause,
} from "../repository/policy.repository";
import type { PolicyClauseInput } from "../../domain/interfaces/i.policy";
import { policyQueryKeys } from "./usePolicies";

/** Under the policy's detail key, so invalidating the detail refreshes it too. */
export const policyClausesQueryKey = (policyId: number) =>
  [...policyQueryKeys.detail(policyId), "clauses"] as const;

export const policyClauseCountsQueryKey = () => [...policyQueryKeys.all, "clause-counts"] as const;

const policyClauseLinkOptionsQueryKey = () =>
  [...policyQueryKeys.all, "clause-link-options"] as const;

export const usePolicyClauses = (policyId: number | undefined) =>
  useQuery({
    queryKey: policyClausesQueryKey(policyId as number),
    queryFn: () => getPolicyClauses(policyId as number),
    enabled: policyId != null,
  });

export const usePolicyClauseCounts = () =>
  useQuery({
    queryKey: policyClauseCountsQueryKey(),
    queryFn: getPolicyClauseCounts,
    staleTime: 60 * 1000,
  });

/** Loaded only while the clause dialog is open. */
export const usePolicyClauseLinkOptions = (enabled: boolean) =>
  useQuery({
    queryKey: policyClauseLinkOptionsQueryKey(),
    queryFn: getPolicyClauseLinkOptions,
    enabled,
  });

/** Refreshes the policy's clauses, the list counts and the history sidebar. */
function useInvalidateClauses() {
  const queryClient = useQueryClient();
  return (policyId: number) => {
    queryClient.invalidateQueries({ queryKey: policyClausesQueryKey(policyId) });
    queryClient.invalidateQueries({ queryKey: policyClauseCountsQueryKey() });
    queryClient.invalidateQueries({ queryKey: ["changeHistory", "policy", policyId] });
  };
}

export function useSavePolicyClause() {
  const invalidate = useInvalidateClauses();
  return useMutation({
    mutationFn: ({
      policyId,
      clauseId,
      input,
    }: {
      policyId: number;
      clauseId?: number;
      input: PolicyClauseInput;
    }) =>
      clauseId == null
        ? createPolicyClause(policyId, input)
        : updatePolicyClause(policyId, clauseId, input),
    onSettled: (_data, _error, { policyId }) => invalidate(policyId),
  });
}

export function useDeletePolicyClause() {
  const invalidate = useInvalidateClauses();
  return useMutation({
    mutationFn: ({ policyId, clauseId }: { policyId: number; clauseId: number }) =>
      deletePolicyClause(policyId, clauseId),
    onSettled: (_data, _error, { policyId }) => invalidate(policyId),
  });
}
