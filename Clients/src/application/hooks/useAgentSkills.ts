import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SkillFilters } from "../../domain/interfaces/i.agentSkill";
import {
  createAgentSkill,
  getAgentSkills,
  renameAgentSkill,
  updateAgentSkillDraft,
} from "../repository/agentSkill.repository";

export const agentSkillKeys = {
  all: ["agent-skills"] as const,
  list: (filters: SkillFilters) => [...agentSkillKeys.all, "list", filters] as const,
};

/** The skills the viewer may see. The last list stays on screen while a new filter loads. */
export function useAgentSkills(filters: SkillFilters) {
  return useQuery({
    queryKey: agentSkillKeys.list(filters),
    queryFn: ({ signal }) => getAgentSkills(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/**
 * A write to a skill. Everything read about skills is then read again, after a
 * refusal too: it often means that somebody else changed the skill.
 */
function useSkillWrite<Input, Result>(write: (input: Input) => Promise<Result>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: agentSkillKeys.all });
    },
  });
}

export const useCreateAgentSkill = () => useSkillWrite(createAgentSkill);
export const useRenameAgentSkill = () => useSkillWrite(renameAgentSkill);
export const useUpdateAgentSkillDraft = () => useSkillWrite(updateAgentSkillDraft);
