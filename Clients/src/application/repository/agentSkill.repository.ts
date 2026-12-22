import { apiServices } from "../../infrastructure/api/networkServices";
import type {
  SkillCreateInput,
  SkillDetail,
  SkillDraftUpdate,
  SkillFilters,
  SkillListItem,
} from "../../domain/interfaces/i.agentSkill";

const ROUTE = "/v1/agent-skills";

/** The screens show their own message for a failed request, so no global error toast. */
const QUIET = { suppressGlobalErrorToast: true };

export async function getAgentSkills(
  filters: SkillFilters,
  signal?: AbortSignal,
): Promise<SkillListItem[]> {
  const response = await apiServices.get<{ data: SkillListItem[] }>(ROUTE, {
    ...filters,
    ...QUIET,
    signal,
  });
  return response.data.data;
}

/** Adds a skill with version 1 as a draft. */
export async function createAgentSkill(input: SkillCreateInput): Promise<SkillDetail> {
  const response = await apiServices.post<{ data: SkillDetail }>(ROUTE, input, QUIET);
  return response.data.data;
}

export async function renameAgentSkill({
  id,
  name,
}: {
  id: number;
  name: string;
}): Promise<SkillDetail> {
  const response = await apiServices.patch<{ data: SkillDetail }>(
    `${ROUTE}/${id}`,
    { name },
    QUIET,
  );
  return response.data.data;
}

export async function updateAgentSkillDraft({
  skillId,
  versionId,
  revision,
  changes,
}: SkillDraftUpdate): Promise<SkillDetail> {
  const response = await apiServices.patch<{ data: SkillDetail }>(
    `${ROUTE}/${skillId}/versions/${versionId}`,
    { revision, ...changes },
    QUIET,
  );
  return response.data.data;
}
