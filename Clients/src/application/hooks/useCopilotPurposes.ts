import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addCopilotUsageStarterPurposes,
  createCopilotUsageApproval,
  createCopilotUsagePurpose,
  deleteCopilotUsageApproval,
  deleteCopilotUsagePurpose,
  getCopilotUsagePurposes,
  updateCopilotUsageApproval,
  updateCopilotUsagePurpose,
  type CopilotUsageApprovalInput,
  type CopilotUsagePurposeInput,
  type CopilotUsagePurposes,
} from "../repository/copilotUsage.repository";
import { aiAppQueryKeys } from "./useAiApps";
import { useAuth } from "./useAuth";
import { COPILOT_COVERAGE_QUERY_KEY } from "./useCopilotCoverage";
import { COPILOT_FINDINGS_QUERY_KEY } from "./useCopilotFindings";

const usePurposesQueryKey = () => ["copilot-usage-purposes", useAuth().organizationId];

/** Replaces the item with the same id, or adds it at the end. */
const withItem = <T extends { id: number }>(items: T[], item: T): T[] =>
  items.some(({ id }) => id === item.id)
    ? items.map((other) => (other.id === item.id ? item : other))
    : [...items, item];

/**
 * A write whose answer is shown at once. The list is then read again, after a refusal too:
 * a purpose's rule decides the state of its approvals, and somebody else may have changed it.
 */
function usePurposesWrite<Input, Result>(
  write: (input: Input) => Promise<Result>,
  apply: (current: CopilotUsagePurposes, result: Result, input: Input) => CopilotUsagePurposes,
) {
  const queryClient = useQueryClient();
  const queryKey = usePurposesQueryKey();
  return useMutation({
    mutationFn: write,
    onSuccess: async (result, input) => {
      // An older read still in flight would undo the change.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<CopilotUsagePurposes>(queryKey, (current) =>
        current ? apply(current, result, input) : current,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
      // A finding shows the owner and the policy, and deleting a purpose closes its findings.
      void queryClient.invalidateQueries({ queryKey: COPILOT_FINDINGS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: COPILOT_COVERAGE_QUERY_KEY });
    },
  });
}

/** The purposes with their approvals, as one cached answer per organization, and the purpose writes. */
export function useCopilotPurposes() {
  const query = useQuery({ queryKey: usePurposesQueryKey(), queryFn: getCopilotUsagePurposes });
  const create = usePurposesWrite(createCopilotUsagePurpose, (current, purpose) => ({
    ...current,
    purposes: withItem(current.purposes, purpose),
  }));
  const update = usePurposesWrite(
    ({ id, input }: { id: number; input: Partial<CopilotUsagePurposeInput> }) =>
      updateCopilotUsagePurpose(id, input),
    (current, purpose) => ({ ...current, purposes: withItem(current.purposes, purpose) }),
  );
  const remove = usePurposesWrite(deleteCopilotUsagePurpose, (current, _result, id) => ({
    ...current,
    purposes: current.purposes.filter((purpose) => purpose.id !== id),
    approvals: current.approvals.filter((approval) => approval.purpose_id !== id),
  }));
  const addStarters = usePurposesWrite(addCopilotUsageStarterPurposes, (current, added) => ({
    ...current,
    purposes: added.reduce(withItem, current.purposes),
  }));
  return { query, create, update, remove, addStarters };
}

export function useCopilotApprovalWrites() {
  const queryClient = useQueryClient();
  /** Saving an approval can link its use case to the Copilot app. */
  const refreshLinks = () => {
    void queryClient.invalidateQueries({ queryKey: aiAppQueryKeys.allUseCases() });
    void queryClient.invalidateQueries({ queryKey: aiAppQueryKeys.allByProject() });
  };
  const create = usePurposesWrite(
    async (input: CopilotUsageApprovalInput) => {
      const approval = await createCopilotUsageApproval(input);
      refreshLinks();
      return approval;
    },
    (current, approval) => ({ ...current, approvals: withItem(current.approvals, approval) }),
  );
  const update = usePurposesWrite(
    async ({ id, input }: { id: number; input: Partial<CopilotUsageApprovalInput> }) => {
      const approval = await updateCopilotUsageApproval(id, input);
      refreshLinks();
      return approval;
    },
    (current, approval) => ({ ...current, approvals: withItem(current.approvals, approval) }),
  );
  const remove = usePurposesWrite(deleteCopilotUsageApproval, (current, _result, id) => ({
    ...current,
    approvals: current.approvals.filter((approval) => approval.id !== id),
  }));
  return { create, update, remove };
}
