/**
 * Agent skill queries (agent_skills, agent_skill_versions, agent_skill_links).
 * Every query is filtered by organization_id. The rules live in
 * services/agentSkills/agentSkill.service.ts.
 *
 * A write to a version names the status it expects in the statement itself, so
 * no statement here can change or delete an approved version.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import type { IAgentSkill, IAgentSkillVersion } from "../domain.layer/interfaces/i.agentSkill";

export type SkillListStatus = "approved" | "in_review" | "draft" | "retired";

export interface SkillFilters {
  search?: string;
  status?: SkillListStatus;
  ownerId?: number;
  agentId?: number;
}

/** What a version says: the fields its author writes. */
export type SkillDraftFields = Pick<
  IAgentSkillVersion,
  "description" | "content" | "source_url" | "tools"
>;

/** Who is asking, for the queries that leave out what they may not see. */
export interface SkillReader {
  userId: number;
  organizationId: number;
  /** Sees every draft and history in the organization. */
  seesAll: boolean;
}

export interface SkillPerson {
  id: number;
  name: string;
}

export interface SkillAgent {
  id: number;
  display_name: string;
}

export interface SkillRow extends IAgentSkill {
  /** The reader sees its drafts, decision notes and history. */
  insider: boolean;
}

export interface SkillWithPeople extends SkillRow {
  owner: SkillPerson | null;
  creator: SkillPerson | null;
  retirer: SkillPerson | null;
}

export interface SkillVersionWithPeople extends IAgentSkillVersion {
  creator: SkillPerson | null;
  updater: SkillPerson | null;
  submitter: SkillPerson | null;
  decider: SkillPerson | null;
}

export interface SkillListItem {
  id: number;
  name: string;
  owner: SkillPerson | null;
  /** Of the version everyone sees, or of the open one before the first approval. */
  status: SkillListStatus;
  description: string;
  current_version: { id: number; version: number } | null;
  /** The draft or version in review; null for a reader who may not see it. */
  open_version: { id: number; version: number; status: "draft" | "in_review" } | null;
  agent_count: number;
  retired_at: string | null;
  updated_at: string;
}

/** The reader sees drafts, versions in review, decision notes and history. */
const SKILL_INSIDER_CONDITION =
  "COALESCE(s.owner_id = :viewerId OR s.created_by = :viewerId OR :seesAll, false)";

/** The reader sees the skill at all. `s` is agent_skills. */
export const SKILL_VISIBLE_CONDITION = `(s.current_version_id IS NOT NULL OR ${SKILL_INSIDER_CONDITION})`;

const readerReplacements = (reader: SkillReader) => ({
  organizationId: reader.organizationId,
  viewerId: reader.userId,
  seesAll: reader.seesAll,
});

/** A joined user as { id, name }, or null when the account is gone. */
const person = (alias: string): string =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object(
     'id', ${alias}.id, 'name', TRIM(CONCAT_WS(' ', ${alias}.name, ${alias}.surname))) END`;

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const STATUS_CONDITIONS: Record<SkillListStatus, string> = {
  approved: "s.retired_at IS NULL AND s.current_version_id IS NOT NULL",
  in_review: "s.retired_at IS NULL AND ov.status = 'in_review'",
  draft: "s.retired_at IS NULL AND ov.status = 'draft'",
  retired: "s.retired_at IS NOT NULL",
};

/**
 * The skills the reader may see, by name. `ov` joins the open version only for
 * a reader who may see it, so no filter, search or date can give it away.
 * Retired skills are left out unless asked for by status, or by agent: an agent
 * keeps its links to them.
 */
export async function listSkillsQuery(
  reader: SkillReader,
  filters: SkillFilters,
): Promise<SkillListItem[]> {
  const conditions = ["s.organization_id = :organizationId", SKILL_VISIBLE_CONDITION];
  const replacements: Record<string, unknown> = readerReplacements(reader);

  if (filters.status) conditions.push(STATUS_CONDITIONS[filters.status]);
  else if (!filters.agentId) conditions.push("s.retired_at IS NULL");
  if (filters.search) {
    conditions.push(
      `(s.name ILIKE :search ESCAPE '\\' OR cv.description ILIKE :search ESCAPE '\\'
        OR ov.description ILIKE :search ESCAPE '\\')`,
    );
    replacements.search = `%${escapeLike(filters.search)}%`;
  }
  if (filters.ownerId) {
    conditions.push("s.owner_id = :ownerId");
    replacements.ownerId = filters.ownerId;
  }
  if (filters.agentId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM agent_skill_links l
                WHERE l.organization_id = s.organization_id AND l.skill_id = s.id
                  AND l.agent_primitive_id = :agentId)`,
    );
    replacements.agentId = filters.agentId;
  }

  return sequelize.query<SkillListItem>(
    `SELECT s.id, s.name, ${person("owner")} AS owner,
            CASE WHEN s.retired_at IS NOT NULL THEN 'retired'
                 WHEN s.current_version_id IS NOT NULL THEN 'approved'
                 ELSE ov.status END AS status,
            COALESCE(cv.description, ov.description) AS description,
            CASE WHEN cv.id IS NULL THEN NULL
                 ELSE json_build_object('id', cv.id, 'version', cv.version) END AS current_version,
            CASE WHEN ov.id IS NULL THEN NULL
                 ELSE json_build_object('id', ov.id, 'version', ov.version, 'status', ov.status)
                 END AS open_version,
            (SELECT COUNT(*)::int FROM agent_skill_links l
              WHERE l.organization_id = s.organization_id AND l.skill_id = s.id) AS agent_count,
            s.retired_at, GREATEST(s.updated_at, ov.updated_at) AS updated_at
       FROM agent_skills s
       LEFT JOIN agent_skill_versions cv
         ON cv.id = s.current_version_id AND cv.organization_id = s.organization_id
       LEFT JOIN agent_skill_versions ov
         ON ov.skill_id = s.id AND ov.organization_id = s.organization_id
        AND ov.status <> 'approved' AND ${SKILL_INSIDER_CONDITION}
       LEFT JOIN users owner ON owner.id = s.owner_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY lower(s.name), s.id`,
    { replacements, type: QueryTypes.SELECT },
  );
}

/** A skill the reader may see, or null: the same for a hidden and a missing one. */
export async function getVisibleSkillQuery(
  reader: SkillReader,
  id: number,
  transaction?: Transaction,
): Promise<SkillWithPeople | null> {
  const [row] = await sequelize.query<SkillWithPeople>(
    `SELECT s.*, ${SKILL_INSIDER_CONDITION} AS insider, ${person("owner")} AS owner,
            ${person("creator")} AS creator, ${person("retirer")} AS retirer
       FROM agent_skills s
       LEFT JOIN users owner ON owner.id = s.owner_id
       LEFT JOIN users creator ON creator.id = s.created_by
       LEFT JOIN users retirer ON retirer.id = s.retired_by
      WHERE s.organization_id = :organizationId AND s.id = :id AND ${SKILL_VISIBLE_CONDITION}`,
    { replacements: { ...readerReplacements(reader), id }, type: QueryTypes.SELECT, transaction },
  );
  return row ?? null;
}

/** getVisibleSkillQuery, holding the row until the transaction ends. */
export async function lockVisibleSkillQuery(
  reader: SkillReader,
  id: number,
  transaction: Transaction,
): Promise<SkillRow | null> {
  const [row] = await sequelize.query<SkillRow>(
    `SELECT s.*, ${SKILL_INSIDER_CONDITION} AS insider
       FROM agent_skills s
      WHERE s.organization_id = :organizationId AND s.id = :id AND ${SKILL_VISIBLE_CONDITION}
        FOR UPDATE`,
    { replacements: { ...readerReplacements(reader), id }, type: QueryTypes.SELECT, transaction },
  );
  return row ?? null;
}

/** A skill's versions, newest first; the open one only when asked for. */
export async function getSkillVersionsQuery(
  organizationId: number,
  skillId: number,
  includeOpen: boolean,
  transaction?: Transaction,
): Promise<SkillVersionWithPeople[]> {
  return sequelize.query<SkillVersionWithPeople>(
    `SELECT v.*, ${person("creator")} AS creator, ${person("updater")} AS updater,
            ${person("submitter")} AS submitter, ${person("decider")} AS decider
       FROM agent_skill_versions v
       LEFT JOIN users creator ON creator.id = v.created_by
       LEFT JOIN users updater ON updater.id = v.updated_by
       LEFT JOIN users submitter ON submitter.id = v.submitted_by
       LEFT JOIN users decider ON decider.id = v.decided_by
      WHERE v.organization_id = :organizationId AND v.skill_id = :skillId
        AND (v.status = 'approved' OR :includeOpen)
      ORDER BY v.version DESC`,
    {
      replacements: { organizationId, skillId, includeOpen },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
}

export async function getSkillVersionQuery(
  organizationId: number,
  skillId: number,
  versionId: number,
  transaction: Transaction,
): Promise<IAgentSkillVersion | null> {
  const [row] = await sequelize.query<IAgentSkillVersion>(
    `SELECT * FROM agent_skill_versions
      WHERE organization_id = :organizationId AND skill_id = :skillId AND id = :versionId`,
    {
      replacements: { organizationId, skillId, versionId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row ?? null;
}

/** The skill's one version that is not approved, if it has one. */
export async function getOpenSkillVersionQuery(
  organizationId: number,
  skillId: number,
  transaction: Transaction,
): Promise<IAgentSkillVersion | null> {
  const [row] = await sequelize.query<IAgentSkillVersion>(
    `SELECT * FROM agent_skill_versions
      WHERE organization_id = :organizationId AND skill_id = :skillId AND status <> 'approved'`,
    { replacements: { organizationId, skillId }, type: QueryTypes.SELECT, transaction },
  );
  return row ?? null;
}

/** Whether an approved or retired skill other than `exceptId` has the name. */
export async function isSkillNameTakenQuery(
  organizationId: number,
  name: string,
  exceptId: number | null,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `SELECT 1 FROM agent_skills
      WHERE organization_id = :organizationId AND current_version_id IS NOT NULL
        AND lower(name) = lower(:name) AND id IS DISTINCT FROM :exceptId`,
    {
      replacements: { organizationId, name, exceptId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return rows.length > 0;
}

export async function insertSkillQuery(
  organizationId: number,
  name: string,
  userId: number,
  transaction: Transaction,
): Promise<number> {
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO agent_skills (organization_id, name, owner_id, created_by)
     VALUES (:organizationId, :name, :userId, :userId)
     RETURNING id`,
    { replacements: { organizationId, name, userId }, type: QueryTypes.SELECT, transaction },
  );
  return row.id;
}

/** Adds a draft numbered one above the skill's highest version. */
export async function insertDraftQuery(
  organizationId: number,
  skillId: number,
  draft: SkillDraftFields,
  userId: number,
  transaction: Transaction,
): Promise<number> {
  const [row] = await sequelize.query<{ version: number }>(
    `INSERT INTO agent_skill_versions
       (organization_id, skill_id, version, description, content, source_url, tools,
        created_by, updated_by)
     SELECT :organizationId, :skillId, COALESCE(MAX(version), 0) + 1, :description, :content,
            :sourceUrl, ARRAY[:tools]::text[], :userId, :userId
       FROM agent_skill_versions
      WHERE organization_id = :organizationId AND skill_id = :skillId
     RETURNING version`,
    {
      replacements: {
        organizationId,
        skillId,
        description: draft.description,
        content: draft.content,
        sourceUrl: draft.source_url,
        tools: draft.tools,
        userId,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row.version;
}

/** Sets the given columns of the skill row and its updated_at. */
export async function updateSkillQuery(
  organizationId: number,
  id: number,
  changes: Partial<
    Pick<IAgentSkill, "name" | "owner_id" | "current_version_id" | "retired_at" | "retired_by">
  >,
  transaction: Transaction,
): Promise<void> {
  const sets = Object.keys(changes).map((column) => `${column} = :${column}`);
  await sequelize.query(
    `UPDATE agent_skills SET ${[...sets, "updated_at = now()"].join(", ")}
      WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { ...changes, organizationId, id }, transaction },
  );
}

/** The version a write is about, as the caller read it. */
interface VersionTarget {
  organizationId: number;
  skillId: number;
  versionId: number;
  revision: number;
}

/**
 * Runs `SET <set>` on a version that still has the expected status and
 * revision, and raises the revision. False when it has changed since.
 */
async function updateVersion(
  { organizationId, skillId, versionId, revision }: VersionTarget,
  expectedStatus: "draft" | "in_review",
  set: string,
  replacements: Record<string, unknown>,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `UPDATE agent_skill_versions
        SET ${set}, revision = revision + 1, updated_at = now()
      WHERE organization_id = :organizationId AND skill_id = :skillId AND id = :versionId
        AND status = :expectedStatus AND revision = :revision
      RETURNING id`,
    {
      replacements: {
        ...replacements,
        organizationId,
        skillId,
        versionId,
        revision,
        expectedStatus,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return rows.length > 0;
}

export const updateDraftQuery = (
  target: VersionTarget,
  draft: SkillDraftFields,
  userId: number,
  transaction: Transaction,
): Promise<boolean> =>
  updateVersion(
    target,
    "draft",
    `description = :description, content = :content, source_url = :sourceUrl,
     tools = ARRAY[:tools]::text[], updated_by = :userId`,
    {
      description: draft.description,
      content: draft.content,
      sourceUrl: draft.source_url,
      tools: draft.tools,
      userId,
    },
    transaction,
  );

/** The decision on an earlier round goes: it is about text that may have changed. */
export const submitVersionQuery = (
  target: VersionTarget,
  userId: number,
  transaction: Transaction,
): Promise<boolean> =>
  updateVersion(
    target,
    "draft",
    `status = 'in_review', submitted_by = :userId, submitted_at = now(),
     decided_by = NULL, decided_at = NULL, decision_note = NULL`,
    { userId },
    transaction,
  );

/** Takes a version out of review without a decision. */
export const withdrawVersionQuery = (
  target: VersionTarget,
  transaction: Transaction,
): Promise<boolean> =>
  updateVersion(
    target,
    "in_review",
    "status = 'draft', submitted_by = NULL, submitted_at = NULL",
    {},
    transaction,
  );

export const decideVersionQuery = (
  target: VersionTarget,
  decision: { status: "approved" | "draft"; note: string | null },
  userId: number,
  transaction: Transaction,
): Promise<boolean> =>
  updateVersion(
    target,
    "in_review",
    "status = :status, decided_by = :userId, decided_at = now(), decision_note = :note",
    { ...decision, userId },
    transaction,
  );

/**
 * Records who renamed the skill on its open version, if it has one. The name is
 * part of what gets approved, so a review that is open becomes stale. A draft
 * keeps its revision: the form saves the name first and then the draft.
 */
export async function recordRenameQuery(
  organizationId: number,
  skillId: number,
  userId: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `UPDATE agent_skill_versions
        SET renamed_by = :userId,
            revision = CASE WHEN status = 'in_review' THEN revision + 1 ELSE revision END,
            updated_at = CASE WHEN status = 'in_review' THEN now() ELSE updated_at END
      WHERE organization_id = :organizationId AND skill_id = :skillId AND status <> 'approved'`,
    { replacements: { organizationId, skillId, userId }, transaction },
  );
}

export async function deleteDraftQuery(
  organizationId: number,
  skillId: number,
  versionId: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `DELETE FROM agent_skill_versions
      WHERE organization_id = :organizationId AND skill_id = :skillId AND id = :versionId
        AND status = 'draft'`,
    { replacements: { organizationId, skillId, versionId }, transaction },
  );
}

/** Deletes a skill that was never approved. */
export async function deleteUnapprovedSkillQuery(
  organizationId: number,
  id: number,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `DELETE FROM agent_skills
      WHERE organization_id = :organizationId AND id = :id AND current_version_id IS NULL`,
    { replacements: { organizationId, id }, transaction },
  );
}

/** Whether the user belongs to the organization; the membership is held until the transaction ends. */
export async function lockMemberQuery(
  organizationId: number,
  userId: number,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `SELECT 1 FROM organization_members
      WHERE organization_id = :organizationId AND user_id = :userId
        FOR KEY SHARE`,
    { replacements: { organizationId, userId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}

/** Those of `ids` that are agents of the organization, held until the transaction ends. */
export async function lockAgentsQuery(
  organizationId: number,
  ids: number[],
  transaction: Transaction,
): Promise<SkillAgent[]> {
  return sequelize.query<SkillAgent>(
    `SELECT id, display_name FROM agent_primitives
      WHERE organization_id = :organizationId AND id = ANY(ARRAY[:ids]::int[])
      ORDER BY lower(display_name), id
        FOR KEY SHARE`,
    { replacements: { organizationId, ids }, type: QueryTypes.SELECT, transaction },
  );
}

export async function getSkillAgentsQuery(
  organizationId: number,
  skillId: number,
  transaction?: Transaction,
): Promise<SkillAgent[]> {
  return sequelize.query<SkillAgent>(
    `SELECT ap.id, ap.display_name
       FROM agent_skill_links l
       JOIN agent_primitives ap
         ON ap.id = l.agent_primitive_id AND ap.organization_id = l.organization_id
      WHERE l.organization_id = :organizationId AND l.skill_id = :skillId
      ORDER BY lower(ap.display_name), ap.id`,
    { replacements: { organizationId, skillId }, type: QueryTypes.SELECT, transaction },
  );
}

export async function replaceSkillAgentsQuery(
  organizationId: number,
  skillId: number,
  agentIds: number[],
  transaction: Transaction,
): Promise<void> {
  const replacements = { organizationId, skillId, agentIds };
  await sequelize.query(
    `DELETE FROM agent_skill_links
      WHERE organization_id = :organizationId AND skill_id = :skillId
        AND agent_primitive_id <> ALL(ARRAY[:agentIds]::int[])`,
    { replacements, transaction },
  );
  await sequelize.query(
    `INSERT INTO agent_skill_links (organization_id, skill_id, agent_primitive_id)
     SELECT :organizationId, :skillId, agent_id FROM unnest(ARRAY[:agentIds]::int[]) AS agent_id
     ON CONFLICT (skill_id, agent_primitive_id) DO NOTHING`,
    { replacements, transaction },
  );
}

/**
 * Versions waiting for review in the organization. It counts skills their
 * reader may not see, so only someone who may approve gets this number.
 */
export async function countSkillsInReviewQuery(organizationId: number): Promise<number> {
  const [row] = await sequelize.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM agent_skill_versions
      WHERE organization_id = :organizationId AND status = 'in_review'`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return row.count;
}
