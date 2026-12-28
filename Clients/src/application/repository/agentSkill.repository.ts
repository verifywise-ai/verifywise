import { apiServices } from "../../infrastructure/api/networkServices";
import type {
  SkillCreateInput,
  SkillDetail,
  SkillDraftUpdate,
  SkillFilters,
  SkillListItem,
  SkillVersionStep,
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

export async function getAgentSkill(id: number, signal?: AbortSignal): Promise<SkillDetail> {
  const response = await apiServices.get<{ data: SkillDetail }>(`${ROUTE}/${id}`, {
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

export async function changeAgentSkillOwner({
  id,
  ownerId,
}: {
  id: number;
  ownerId: number;
}): Promise<SkillDetail> {
  const response = await apiServices.patch<{ data: SkillDetail }>(
    `${ROUTE}/${id}`,
    { owner_id: ownerId },
    QUIET,
  );
  return response.data.data;
}

/** Replaces the whole list of agents recorded as using the skill. */
export async function setAgentSkillAgents({
  id,
  agentIds,
}: {
  id: number;
  agentIds: number[];
}): Promise<SkillDetail> {
  const response = await apiServices.put<{ data: SkillDetail }>(
    `${ROUTE}/${id}/agents`,
    { agent_ids: agentIds },
    QUIET,
  );
  return response.data.data;
}

export async function setAgentSkillRetired({
  id,
  retired,
}: {
  id: number;
  retired: boolean;
}): Promise<SkillDetail> {
  const response = await apiServices.post<{ data: SkillDetail }>(
    `${ROUTE}/${id}/${retired ? "retire" : "restore"}`,
    {},
    QUIET,
  );
  return response.data.data;
}

/** Adds a draft copied from the current version. */
export async function startAgentSkillVersion(id: number): Promise<SkillDetail> {
  const response = await apiServices.post<{ data: SkillDetail }>(
    `${ROUTE}/${id}/versions`,
    {},
    QUIET,
  );
  return response.data.data;
}

export async function moveAgentSkillVersion({
  skillId,
  versionId,
  step,
  ...body
}: SkillVersionStep): Promise<SkillDetail> {
  const response = await apiServices.post<{ data: SkillDetail }>(
    `${ROUTE}/${skillId}/versions/${versionId}/${step}`,
    body,
    QUIET,
  );
  return response.data.data;
}

/** Deletes a draft. The skill goes with it when it was the only version. */
export async function discardAgentSkillDraft({
  skillId,
  versionId,
  revision,
}: {
  skillId: number;
  versionId: number;
  revision: number;
}): Promise<{ skill_deleted: boolean }> {
  // Unlike the other methods, delete returns the answer without its envelope.
  const response = await apiServices.delete<{ skill_deleted: boolean }>(
    `${ROUTE}/${skillId}/versions/${versionId}?revision=${revision}`,
    QUIET,
  );
  return response.data;
}
