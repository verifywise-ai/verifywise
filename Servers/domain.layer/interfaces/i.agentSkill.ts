/**
 * Agent skill registry rows (migration 20261221200000-create-agent-skills).
 *
 * User ids are null once the account is deleted.
 */

export type SkillVersionStatus = "draft" | "in_review" | "approved";

export interface IAgentSkill {
  id: number;
  organization_id: number;
  name: string;
  owner_id: number | null;
  /** The approved version everyone sees; null until the first approval. */
  current_version_id: number | null;
  retired_at: Date | null;
  retired_by: number | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
}

export interface IAgentSkillVersion {
  id: number;
  organization_id: number;
  skill_id: number;
  /** 1, 2, 3… within the skill. */
  version: number;
  status: SkillVersionStatus;
  description: string;
  /** The SKILL.md text. */
  content: string;
  source_url: string | null;
  tools: string[];
  created_by: number | null;
  submitted_by: number | null;
  submitted_at: Date | null;
  decided_by: number | null;
  decided_at: Date | null;
  decision_note: string | null;
  /** Who last edited the text or its details. */
  updated_by: number | null;
  /** Who last renamed the skill while this version was a draft or in review. */
  renamed_by: number | null;
  /** Raised by one on every write, so a stale edit can be refused. */
  revision: number;
  created_at: Date;
  updated_at: Date;
}
