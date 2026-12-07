import { apiServices } from "../../infrastructure/api/networkServices";

const BASE_URL = "/v1/framework-evidence-suggestions";

export type SuggestionRunState = "not_run" | "running" | "done" | "failed" | "no_llm_key";
export type EvidenceSuggestionStatus = "suggested" | "accepted" | "dismissed";

export interface EvidenceSuggestionStatusSummary {
  /** False for a framework that gets no suggestions; the rest is then empty. */
  supported: boolean;
  state: SuggestionRunState;
  /** The organization has no LLM key now. */
  no_llm_key: boolean;
  counts: { suggested: number; accepted: number; dismissed: number };
  /** Files of the use case the viewer may read that have no analysis at all. */
  unanalyzed_files: number;
  /** Analyzed files not yet matched in their current state (cap leftovers, failed matches, new analyses). */
  unmatched_files: number;
  /** The use case awaits approval: suggestions cannot be decided meanwhile. */
  pending_approval: boolean;
  last_run: {
    mode: "match" | "analyze_and_match";
    files_analyzed: number;
    files_checked: number;
    suggestions_created: number;
    started_at: string;
    finished_at: string | null;
  } | null;
}

export interface EvidenceSuggestion {
  id: number;
  project_id: number;
  framework_id: number;
  framework_type: string;
  entity_type: string;
  impl_id: number;
  struct_id: number;
  file_id: number;
  file_name: string;
  requirement_title: string;
  match_score: number;
  rationale: string | null;
  matched_areas: string[];
  status: EvidenceSuggestionStatus;
  decided_by_user_id: number | null;
  decided_at: string | null;
  created_at: string;
}

export interface LinkedEvidenceFile {
  id: number;
  filename: string;
  size: number | null;
  type: string | null;
  upload_date: string | null;
  uploaded_by: number | null;
  uploader_name: string | null;
  uploader_surname: string | null;
}

export interface EvidenceSuggestionDecision {
  suggestion: { id: number; status: EvidenceSuggestionStatus; file_id: number; impl_id: number };
  /** The linked file, on accept. */
  file: LinkedEvidenceFile | null;
  /** False when the file was already linked to the requirement. */
  link_created: boolean;
}

/** One requirement of the use case: the evidence link's entity type and row id. */
export interface SuggestionRequirement {
  entityType: string;
  implId: number;
}

const scopeUrl = (projectId: number, frameworkId: number) =>
  `${BASE_URL}/projects/${projectId}/frameworks/${frameworkId}`;

export async function getEvidenceSuggestionStatus(
  projectId: number,
  frameworkId: number,
): Promise<EvidenceSuggestionStatusSummary> {
  const response = await apiServices.get<{ data: EvidenceSuggestionStatusSummary }>(
    `${scopeUrl(projectId, frameworkId)}/status`,
  );
  return response.data.data;
}

export async function getEvidenceSuggestions(
  projectId: number,
  frameworkId: number,
  requirement?: SuggestionRequirement,
): Promise<EvidenceSuggestion[]> {
  const query = new URLSearchParams();
  if (requirement) {
    query.set("entity_type", requirement.entityType);
    query.set("impl_id", `${requirement.implId}`);
  }
  const qs = query.toString();
  const response = await apiServices.get<{ data: EvidenceSuggestion[] }>(
    `${scopeUrl(projectId, frameworkId)}/suggestions${qs ? `?${qs}` : ""}`,
  );
  return response.data.data ?? [];
}

export async function acceptEvidenceSuggestion(id: number): Promise<EvidenceSuggestionDecision> {
  const response = await apiServices.post<{ data: EvidenceSuggestionDecision }>(
    `${BASE_URL}/${id}/accept`,
  );
  return response.data.data;
}

export async function dismissEvidenceSuggestion(id: number): Promise<EvidenceSuggestionDecision> {
  const response = await apiServices.post<{ data: EvidenceSuggestionDecision }>(
    `${BASE_URL}/${id}/dismiss`,
  );
  return response.data.data;
}

export async function analyzeAndMatchEvidence(
  projectId: number,
  frameworkId: number,
): Promise<EvidenceSuggestionStatusSummary> {
  const response = await apiServices.post<{ data: EvidenceSuggestionStatusSummary }>(
    `${scopeUrl(projectId, frameworkId)}/analyze-and-match`,
  );
  return response.data.data;
}
