import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SkillDetail, SkillFilters } from "../../domain/interfaces/i.agentSkill";
import {
  changeAgentSkillOwner,
  createAgentSkill,
  discardAgentSkillDraft,
  getAgentSkill,
  getAgentSkills,
  moveAgentSkillVersion,
  renameAgentSkill,
  setAgentSkillAgents,
  setAgentSkillRetired,
  startAgentSkillVersion,
  updateAgentSkillDraft,
} from "../repository/agentSkill.repository";
import { entityChangeHistoryKey } from "./useEntityChangeHistory";
import { HOME_QUEUE_QUERY_KEY } from "./useHomeQueue";

export const agentSkillKeys = {
  all: ["agent-skills"] as const,
  list: (filters: SkillFilters) => [...agentSkillKeys.all, "list", filters] as const,
  detail: (id: number) => [...agentSkillKeys.all, "detail", id] as const,
};

/** The skills the viewer may see. The last list stays on screen while a new filter loads. */
export function useAgentSkills(filters: SkillFilters) {
  return useQuery({
    queryKey: agentSkillKeys.list(filters),
    queryFn: ({ signal }) => getAgentSkills(filters, signal),
    placeholderData: keepPreviousData,
  });
}

export function useAgentSkill(id: number) {
  return useQuery({
    queryKey: agentSkillKeys.detail(id),
    queryFn: ({ signal }) => getAgentSkill(id, signal),
  });
}

/**
 * A write to a skill. Its answer is shown at once. Everything read about skills
 * is then read again, after a refusal too: it often means that somebody else
 * changed the skill. So are the history and the Home count of skills to review.
 */
function useSkillWrite<Input, Result extends SkillDetail | { skill_deleted: boolean }>(
  write: (input: Input) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (result) => {
      if ("id" in result) queryClient.setQueryData(agentSkillKeys.detail(result.id), result);
    },
    onSettled: () => {
      for (const queryKey of [
        agentSkillKeys.all,
        entityChangeHistoryKey("agent_skill"),
        HOME_QUEUE_QUERY_KEY,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

export const useCreateAgentSkill = () => useSkillWrite(createAgentSkill);
export const useRenameAgentSkill = () => useSkillWrite(renameAgentSkill);
export const useUpdateAgentSkillDraft = () => useSkillWrite(updateAgentSkillDraft);
export const useChangeAgentSkillOwner = () => useSkillWrite(changeAgentSkillOwner);
export const useSetAgentSkillAgents = () => useSkillWrite(setAgentSkillAgents);
export const useSetAgentSkillRetired = () => useSkillWrite(setAgentSkillRetired);
export const useStartAgentSkillVersion = () => useSkillWrite(startAgentSkillVersion);
export const useMoveAgentSkillVersion = () => useSkillWrite(moveAgentSkillVersion);
export const useDiscardAgentSkillDraft = () => useSkillWrite(discardAgentSkillDraft);
