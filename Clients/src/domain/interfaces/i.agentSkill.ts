/** What the /v1/agent-skills API sends and takes (Servers/services/agentSkills). */

export type SkillVersionStatus = "draft" | "in_review" | "approved";

export const SKILL_LIST_STATUSES = ["draft", "in_review", "approved", "retired"] as const;
export type SkillListStatus = (typeof SKILL_LIST_STATUSES)[number];

/** What the viewer may do with a skill now, as the server worked it out. */
export type SkillAction =
  | "edit"
  | "submit"
  | "withdraw"
  | "discard"
  | "approve"
  | "send_back"
  | "new_version"
  | "rename"
  | "change_owner"
  | "set_agents"
  | "retire"
  | "restore"
  | "view_history";

export interface SkillPerson {
  id: number;
  name: string;
}

export interface SkillListItem {
  id: number;
  name: string;
  owner: SkillPerson | null;
  /** "approved" while a version is current, also when a newer one is not approved yet. */
  status: SkillListStatus;
  description: string;
  current_version: { id: number; version: number } | null;
  /** The version that is not approved yet, if the viewer may see it. */
  open_version: { id: number; version: number; status: "draft" | "in_review" } | null;
  agent_count: number;
  retired_at: string | null;
  updated_at: string;
}

/** The fields an author writes in a version. */
export interface SkillDraftFields {
  description: string;
  content: string;
  source_url: string | null;
  tools: string[];
}

/** An approved version, as everyone in the organization sees it. */
export interface SkillVersion extends SkillDraftFields {
  id: number;
  version: number;
  status: SkillVersionStatus;
  decided_by: SkillPerson | null;
  decided_at: string | null;
}

/** Any version, as the owner, the creator, Admins and Auditors see it. */
export interface SkillInsiderVersion extends SkillVersion {
  /** Sent back with every change of the version, so nobody overwrites a newer one. */
  revision: number;
  decision_note: string | null;
  created_by: SkillPerson | null;
  created_at: string;
  updated_by: SkillPerson | null;
  updated_at: string;
  submitted_by: SkillPerson | null;
  submitted_at: string | null;
}

export interface SkillDetail {
  id: number;
  name: string;
  owner: SkillPerson | null;
  created_by: SkillPerson | null;
  created_at: string;
  updated_at: string;
  current_version_id: number | null;
  retired_at: string | null;
  retired_by: SkillPerson | null;
  /** Newest first, so a version that is not approved yet is always the first. */
  versions: Array<SkillVersion | SkillInsiderVersion>;
  agents: Array<{ id: number; display_name: string }>;
  allowed: SkillAction[];
  /** Set when only the second approver setting stops the viewer's approval. */
  approve_blocked_reason?: "second_person";
}

export interface SkillFilters {
  search?: string;
  /** Retired skills are listed only for "retired" or for an agent. */
  status?: SkillListStatus;
  owner?: number;
  agent?: number;
}

export interface SkillCreateInput extends SkillDraftFields {
  name: string;
}

/** A step of one version. A version that is sent back needs a note. */
export type SkillVersionStep = {
  skillId: number;
  versionId: number;
  /** The revision of the text the person saw. */
  revision: number;
} & ({ step: "submit" | "withdraw" | "approve" } | { step: "send-back"; note: string });

export interface SkillDraftUpdate {
  skillId: number;
  versionId: number;
  /** The revision the changes were made on. */
  revision: number;
  changes: Partial<SkillDraftFields>;
}
