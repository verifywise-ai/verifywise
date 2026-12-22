/**
 * The agent skill registry: who sees a skill, who may do what with it, and how
 * a version moves from draft to review to approved.
 *
 * ACTIONS is the only place that says who may take a step and from which state.
 * Writes check it, and `allowed` in the skill detail is computed from it, so
 * the client shows its buttons without repeating a rule.
 *
 * Every write opens a transaction and locks the skill row first, so two people
 * acting on one skill run one after the other. Its history is written in the
 * same transaction. A hidden skill answers exactly like a missing one (404).
 */
import { isDeepStrictEqual } from "node:util";
import { Transaction } from "sequelize";
import { GENERIC_FORMATTERS } from "../../config/changeHistory.config";
import { sequelize } from "../../database/db";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import type {
  IAgentSkill,
  IAgentSkillVersion,
  SkillVersionStatus,
} from "../../domain.layer/interfaces/i.agentSkill";
import { NotificationEntityType } from "../../domain.layer/interfaces/i.notification";
import { getUserIdsInOrganizationQuery } from "../../utils/agentDiscovery.utils";
import {
  countSkillsInReviewQuery,
  decideVersionQuery,
  deleteDraftQuery,
  deleteUnapprovedSkillQuery,
  getOpenSkillVersionQuery,
  getSkillAgentsQuery,
  getSkillVersionQuery,
  getSkillVersionsQuery,
  getVisibleSkillQuery,
  insertDraftQuery,
  insertSkillQuery,
  isSkillNameTakenQuery,
  listSkillsQuery,
  lockAgentsQuery,
  lockMemberQuery,
  lockVisibleSkillQuery,
  replaceSkillAgentsQuery,
  SkillAgent,
  SkillDraftFields,
  SkillFilters,
  SkillListItem,
  SkillPerson,
  SkillReader,
  SkillRow,
  SkillVersionWithPeople,
  submitVersionQuery,
  touchVersionInReviewQuery,
  updateDraftQuery,
  updateSkillQuery,
  withdrawVersionQuery,
} from "../../utils/agentSkill.utils";
import {
  getEntityChangeHistory,
  recordEntityChange,
  recordEntityCreation,
  recordEntityDeletion,
  recordMultipleFieldChanges,
  trackEntityChanges,
} from "../../utils/changeHistory.base.utils";
import { getFeatureSettingsQuery } from "../../utils/featureSettings.utils";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import logger from "../../utils/logger/fileLogger";
import { notifyReviewApproved, notifyReviewRejected } from "../inAppNotification.service";
import type {
  DraftUpdateInput,
  SendBackInput,
  SkillCreateInput,
  SkillUpdateInput,
} from "./agentSkill.validation";

export interface SkillViewer {
  userId: number;
  organizationId: number;
  /** agentSkill.write */
  canWrite: boolean;
  /** agentSkill.audit */
  canAudit: boolean;
  /** agentDiscovery.admin */
  canAdmin: boolean;
}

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

/** An approved version, as everyone in the organization sees it. */
export interface SkillVersionView extends SkillDraftFields {
  id: number;
  version: number;
  status: SkillVersionStatus;
  decided_by: SkillPerson | null;
  decided_at: Date | null;
}

/** Any version, for those who also see drafts, decision notes and history. */
export interface SkillVersionInsiderView extends SkillVersionView {
  revision: number;
  decision_note: string | null;
  created_by: SkillPerson | null;
  created_at: Date;
  updated_by: SkillPerson | null;
  updated_at: Date;
  submitted_by: SkillPerson | null;
  submitted_at: Date | null;
}

export interface SkillDetail {
  id: number;
  name: string;
  owner: SkillPerson | null;
  created_by: SkillPerson | null;
  created_at: Date;
  updated_at: Date;
  current_version_id: number | null;
  retired_at: Date | null;
  retired_by: SkillPerson | null;
  /** Newest first. */
  versions: Array<SkillVersionView | SkillVersionInsiderView>;
  agents: SkillAgent[];
  /** What the viewer may do now. */
  allowed: SkillAction[];
  /** Set when only the second approver setting stops the viewer's approval. */
  approve_blocked_reason?: "second_person";
}

const M = {
  skillNotFound: "Skill not found",
  versionNotFound: "Version not found",
  notAllowed: "You do not have permission to do this with the skill",
  secondPerson:
    "Your organization requires a second person to approve skills. You created, last edited or submitted this version.",
  changedSinceRead: "This version changed since you opened it. Reload it and try again.",
  nameTaken: "Another approved or retired skill already uses this name",
  nameTakenOnApproval:
    "Another approved or retired skill already uses this name. Send it back or rename it.",
  ownerNotMember: "The owner must be a member of the organization",
  agentNotFound: "One or more agents were not found",
} as const;

/** Why the state of a skill or version refuses an action. */
const STATE_MESSAGES = {
  retired: "This skill is retired. Restore it first.",
  notRetired: "This skill is not retired",
  notDraft: "Only a draft can be changed, submitted or discarded",
  notInReview: "This version is not in review",
  notApproved: "This skill has no approved version yet",
  openVersionExists: "This skill already has a version that is not approved",
} as const;
type StateRefusal = keyof typeof STATE_MESSAGES;

const ENTITY = "agent_skill";
const APPROVED_NAME_INDEX = "uq_agent_skill_approved_name";

const inVersion = (label: string, version: number): string => `${label} (version ${version})`;

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

interface ActionRule {
  who: (viewer: SkillViewer, skill: SkillRow) => boolean;
  /** Why the state does not allow it, or null when it does. */
  refusal: (skill: IAgentSkill, version: IAgentSkillVersion | null) => StateRefusal | null;
}

const admin: ActionRule["who"] = (viewer) => viewer.canAdmin;
const editor: ActionRule["who"] = (viewer, skill) =>
  viewer.canAdmin ||
  (viewer.canWrite && (skill.owner_id === viewer.userId || skill.created_by === viewer.userId));

/** Nothing but restoring is possible while a skill is retired. */
const unlessRetired =
  (refusal: ActionRule["refusal"]): ActionRule["refusal"] =>
  (skill, version) =>
    skill.retired_at ? "retired" : refusal(skill, version);
const whenDraft = unlessRetired((_skill, version) =>
  version?.status === "draft" ? null : "notDraft",
);
const whenInReview = unlessRetired((_skill, version) =>
  version?.status === "in_review" ? null : "notInReview",
);
const whenApproved = unlessRetired((skill) => (skill.current_version_id ? null : "notApproved"));

const ACTIONS: Record<SkillAction, ActionRule> = {
  edit: { who: editor, refusal: whenDraft },
  submit: { who: editor, refusal: whenDraft },
  withdraw: { who: editor, refusal: whenInReview },
  discard: { who: editor, refusal: whenDraft },
  approve: { who: admin, refusal: whenInReview },
  send_back: { who: admin, refusal: whenInReview },
  new_version: {
    who: editor,
    refusal: unlessRetired((_skill, version) => (version ? "openVersionExists" : null)),
  },
  rename: {
    who: (viewer, skill) => (skill.current_version_id ? viewer.canAdmin : editor(viewer, skill)),
    refusal: unlessRetired(() => null),
  },
  change_owner: { who: admin, refusal: unlessRetired(() => null) },
  set_agents: { who: editor, refusal: whenApproved },
  retire: { who: admin, refusal: whenApproved },
  restore: { who: admin, refusal: (skill) => (skill.retired_at ? null : "notRetired") },
  view_history: { who: (_viewer, skill) => skill.insider, refusal: () => null },
};

function requirePermission(action: SkillAction, viewer: SkillViewer, skill: SkillRow): void {
  if (!ACTIONS[action].who(viewer, skill)) throw new ForbiddenException(M.notAllowed);
}

function requireState(
  action: SkillAction,
  skill: IAgentSkill,
  version: IAgentSkillVersion | null = null,
): void {
  const refusal = ACTIONS[action].refusal(skill, version);
  if (refusal) throw new ConflictException(STATE_MESSAGES[refusal]);
}

/** The organization asks for a second person, and the viewer worked on the version. */
async function needsSecondPerson(
  viewer: SkillViewer,
  version: IAgentSkillVersion,
  transaction?: Transaction,
): Promise<boolean> {
  const workedOnIt = [version.created_by, version.updated_by, version.submitted_by].includes(
    viewer.userId,
  );
  if (!workedOnIt) return false;
  const settings = await getFeatureSettingsQuery(viewer.organizationId, transaction);
  return settings.skill_second_approver_required;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

const readerOf = (viewer: SkillViewer): SkillReader => ({
  userId: viewer.userId,
  organizationId: viewer.organizationId,
  seesAll: viewer.canAdmin || viewer.canAudit,
});

const notFound = () => new NotFoundException(M.skillNotFound);

export const listSkills = (viewer: SkillViewer, filters: SkillFilters): Promise<SkillListItem[]> =>
  listSkillsQuery(readerOf(viewer), filters);

const toVersionView = (row: SkillVersionWithPeople): SkillVersionView => ({
  id: row.id,
  version: row.version,
  status: row.status,
  description: row.description,
  content: row.content,
  source_url: row.source_url,
  tools: row.tools,
  decided_by: row.decider,
  decided_at: row.decided_at,
});

const toInsiderView = (row: SkillVersionWithPeople): SkillVersionInsiderView => ({
  ...toVersionView(row),
  revision: row.revision,
  decision_note: row.decision_note,
  created_by: row.creator,
  created_at: row.created_at,
  updated_by: row.updater,
  updated_at: row.updated_at,
  submitted_by: row.submitter,
  submitted_at: row.submitted_at,
});

export async function getSkill(
  viewer: SkillViewer,
  id: number,
  transaction?: Transaction,
): Promise<SkillDetail> {
  const { organizationId } = viewer;
  const skill = await getVisibleSkillQuery(readerOf(viewer), id, transaction);
  if (!skill) throw notFound();
  const versions = await getSkillVersionsQuery(organizationId, id, skill.insider, transaction);
  const agents = await getSkillAgentsQuery(organizationId, id, transaction);

  const open = versions.find((version) => version.status !== "approved") ?? null;
  let allowed = (Object.keys(ACTIONS) as SkillAction[]).filter(
    (action) => ACTIONS[action].who(viewer, skill) && ACTIONS[action].refusal(skill, open) === null,
  );
  const blocked =
    open !== null &&
    allowed.includes("approve") &&
    (await needsSecondPerson(viewer, open, transaction));
  if (blocked) allowed = allowed.filter((action) => action !== "approve");

  return {
    id: skill.id,
    name: skill.name,
    owner: skill.owner,
    created_by: skill.creator,
    created_at: skill.created_at,
    updated_at: skill.updated_at,
    current_version_id: skill.current_version_id,
    retired_at: skill.retired_at,
    retired_by: skill.retirer,
    versions: versions.map(skill.insider ? toInsiderView : toVersionView),
    agents,
    allowed,
    ...(blocked ? { approve_blocked_reason: "second_person" as const } : {}),
  };
}

/** The change history; 404 for a viewer who only sees the approved versions. */
export async function getSkillHistory(
  viewer: SkillViewer,
  id: number,
  limit: number,
  offset: number,
) {
  const skill = await getVisibleSkillQuery(readerOf(viewer), id);
  if (!skill || !ACTIONS.view_history.who(viewer, skill)) throw notFound();
  return getEntityChangeHistory(ENTITY, id, viewer.organizationId, limit, offset);
}

/** Versions waiting for review. Only for someone who may approve them. */
export const countSkillsInReview = (organizationId: number): Promise<number> =>
  countSkillsInReviewQuery(organizationId);

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

const record = (
  viewer: SkillViewer,
  skillId: number,
  field: string,
  oldValue: string,
  newValue: string,
  transaction: Transaction,
): Promise<void> =>
  recordEntityChange(
    ENTITY,
    skillId,
    "updated",
    viewer.userId,
    viewer.organizationId,
    field,
    oldValue,
    newValue,
    transaction,
  );

async function lockSkill(
  viewer: SkillViewer,
  id: number,
  transaction: Transaction,
): Promise<SkillRow> {
  const skill = await lockVisibleSkillQuery(readerOf(viewer), id, transaction);
  if (!skill) throw notFound();
  return skill;
}

/** Locks the skill for an action that depends on the skill row alone. */
async function lockSkillFor(
  action: SkillAction,
  viewer: SkillViewer,
  id: number,
  transaction: Transaction,
): Promise<void> {
  const skill = await lockSkill(viewer, id, transaction);
  requirePermission(action, viewer, skill);
  requireState(action, skill);
}

/** Checks permission before looking the version up, so a 403 gives no version away. */
async function requireVersion(
  action: SkillAction,
  viewer: SkillViewer,
  skill: SkillRow,
  versionId: number,
  transaction: Transaction,
): Promise<IAgentSkillVersion> {
  requirePermission(action, viewer, skill);
  const version = await getSkillVersionQuery(
    viewer.organizationId,
    skill.id,
    versionId,
    transaction,
  );
  if (!version) throw new NotFoundException(M.versionNotFound);
  requireState(action, skill, version);
  return version;
}

interface VersionWrite {
  skill: SkillRow;
  version: IAgentSkillVersion;
  target: { organizationId: number; skillId: number; versionId: number; revision: number };
  transaction: Transaction;
}

/**
 * One step on one version: locks the skill, checks the action and that the
 * caller read the latest revision, runs `write` and returns the skill.
 * `write` answers false when its statement matched no row.
 */
function writeVersion(
  action: SkillAction,
  viewer: SkillViewer,
  id: number,
  versionId: number,
  revision: number,
  write: (context: VersionWrite) => Promise<boolean>,
): Promise<SkillDetail> {
  const { organizationId } = viewer;
  return sequelize.transaction(async (transaction) => {
    const skill = await lockSkill(viewer, id, transaction);
    const version = await requireVersion(action, viewer, skill, versionId, transaction);
    const target = { organizationId, skillId: id, versionId, revision };
    if (version.revision !== revision || !(await write({ skill, version, target, transaction }))) {
      throw new ConflictException(M.changedSinceRead);
    }
    return getSkill(viewer, id, transaction);
  });
}

async function requireFreeName(
  viewer: SkillViewer,
  name: string,
  exceptId: number | null,
  transaction: Transaction,
): Promise<void> {
  if (await isSkillNameTakenQuery(viewer.organizationId, name, exceptId, transaction)) {
    throw new ConflictException(M.nameTaken);
  }
}

/** Runs a write that can break the unique approved name; answers that with a 409. */
async function withUniqueName<T>(message: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const constraint = (error as { original?: { constraint?: string } }).original?.constraint;
    if (constraint === APPROVED_NAME_INDEX) throw new ConflictException(message);
    throw error;
  }
}

/** A skill and its first draft, owned by the person who creates it. */
export async function createSkill(
  viewer: SkillViewer,
  { name, draft }: SkillCreateInput,
): Promise<SkillDetail> {
  if (!viewer.canWrite && !viewer.canAdmin) throw new ForbiddenException(M.notAllowed);
  const { organizationId, userId } = viewer;
  return sequelize.transaction(async (transaction) => {
    await requireFreeName(viewer, name, null, transaction);
    const id = await insertSkillQuery(organizationId, name, userId, transaction);
    await insertDraftQuery(organizationId, id, draft, userId, transaction);
    await recordEntityCreation(
      ENTITY,
      id,
      userId,
      organizationId,
      // An empty list is no value to record.
      { name, owner_id: userId, ...draft, tools: draft.tools.length > 0 ? draft.tools : null },
      transaction,
    );
    return getSkill(viewer, id, transaction);
  });
}

/** Renames the skill, changes its owner, or both. */
export async function updateSkill(
  viewer: SkillViewer,
  id: number,
  { name, ownerId }: SkillUpdateInput,
): Promise<SkillDetail> {
  const { organizationId, userId } = viewer;
  return sequelize.transaction(async (transaction) => {
    // Before the skill row, in the order removing a member takes the two locks.
    const ownerIsMember =
      ownerId === undefined || (await lockMemberQuery(organizationId, ownerId, transaction));
    const skill = await lockSkill(viewer, id, transaction);
    for (const [action, value] of [
      ["rename", name],
      ["change_owner", ownerId],
    ] as const) {
      if (value === undefined) continue;
      requirePermission(action, viewer, skill);
      requireState(action, skill);
    }
    if (!ownerIsMember) throw new ValidationException(M.ownerNotMember, "owner_id");

    const changes: Partial<Pick<IAgentSkill, "name" | "owner_id">> = {};
    if (name !== undefined && name !== skill.name) changes.name = name;
    if (ownerId !== undefined && ownerId !== skill.owner_id) changes.owner_id = ownerId;
    if (Object.keys(changes).length > 0) {
      if (changes.name !== undefined) {
        await requireFreeName(viewer, changes.name, id, transaction);
        // The name is part of what gets approved: an open review has to be read again,
        // and whoever renamed the skill is the last editor of the version.
        await touchVersionInReviewQuery(organizationId, id, userId, transaction);
      }
      await withUniqueName(M.nameTaken, () =>
        updateSkillQuery(organizationId, id, changes, transaction),
      );
      await recordMultipleFieldChanges(
        ENTITY,
        id,
        userId,
        organizationId,
        await trackEntityChanges(ENTITY, skill, changes, { organizationId, transaction }),
        transaction,
      );
    }
    return getSkill(viewer, id, transaction);
  });
}

/** Starts a draft with the text of the approved version. */
export async function startVersion(viewer: SkillViewer, id: number): Promise<SkillDetail> {
  const { organizationId, userId } = viewer;
  return sequelize.transaction(async (transaction) => {
    const skill = await lockSkill(viewer, id, transaction);
    requirePermission("new_version", viewer, skill);
    requireState(
      "new_version",
      skill,
      await getOpenSkillVersionQuery(organizationId, id, transaction),
    );
    const current =
      skill.current_version_id === null
        ? null
        : await getSkillVersionQuery(organizationId, id, skill.current_version_id, transaction);
    if (!current) throw new ConflictException(STATE_MESSAGES.notApproved);
    const version = await insertDraftQuery(organizationId, id, current, userId, transaction);
    await record(
      viewer,
      id,
      inVersion("New version started", version),
      "-",
      `Copied from version ${current.version}`,
      transaction,
    );
    return getSkill(viewer, id, transaction);
  });
}

export const updateDraft = (
  viewer: SkillViewer,
  id: number,
  versionId: number,
  { revision, changes }: DraftUpdateInput,
): Promise<SkillDetail> =>
  writeVersion("edit", viewer, id, versionId, revision, async (context) => {
    const { version, target, transaction } = context;
    const { organizationId, userId } = viewer;
    const draft: SkillDraftFields = { ...version, ...changes };
    // Saving the same draft again is no edit: the last editor stays who they were.
    const fieldNames = Object.keys(changes) as (keyof typeof changes)[];
    if (fieldNames.every((name) => isDeepStrictEqual(draft[name], version[name]))) return true;
    if (!(await updateDraftQuery(target, draft, userId, transaction))) return false;

    const fields = await trackEntityChanges(ENTITY, version, changes, {
      organizationId,
      transaction,
    });
    await recordMultipleFieldChanges(
      ENTITY,
      id,
      userId,
      organizationId,
      fields.map((field) => ({
        ...field,
        fieldName: inVersion(field.fieldName, version.version),
      })),
      transaction,
    );
    // The text itself stays in the version row and out of the history.
    if (draft.content !== version.content) {
      await record(viewer, id, inVersion("Text changed", version.version), "-", "-", transaction);
    }
    return true;
  });

/** Deletes a draft, and the skill with it when that was its only version. */
export async function discardDraft(
  viewer: SkillViewer,
  id: number,
  versionId: number,
  revision: number,
): Promise<{ skill_deleted: boolean }> {
  const { organizationId, userId } = viewer;
  return sequelize.transaction(async (transaction) => {
    const skill = await lockSkill(viewer, id, transaction);
    const draft = await requireVersion("discard", viewer, skill, versionId, transaction);
    if (draft.revision !== revision) throw new ConflictException(M.changedSinceRead);
    await record(viewer, id, inVersion("Draft discarded", draft.version), "-", "-", transaction);
    await deleteDraftQuery(organizationId, id, versionId, transaction);
    if (skill.current_version_id !== null) return { skill_deleted: false };
    // The history rows go with the skill; the audit ledger keeps both entries.
    await recordEntityDeletion(ENTITY, id, userId, organizationId, transaction);
    await deleteUnapprovedSkillQuery(organizationId, id, transaction);
    return { skill_deleted: true };
  });
}

export const submitVersion = (
  viewer: SkillViewer,
  id: number,
  versionId: number,
  revision: number,
): Promise<SkillDetail> =>
  writeVersion("submit", viewer, id, versionId, revision, async (context) => {
    const { version, target, transaction } = context;
    if (!(await submitVersionQuery(target, viewer.userId, transaction))) return false;
    const field = inVersion("Submitted for review", version.version);
    await record(viewer, id, field, "Draft", "In review", transaction);
    return true;
  });

export const withdrawVersion = (
  viewer: SkillViewer,
  id: number,
  versionId: number,
  revision: number,
): Promise<SkillDetail> =>
  writeVersion("withdraw", viewer, id, versionId, revision, ({ version, target, transaction }) =>
    withdraw(viewer, version, target, transaction),
  );

async function withdraw(
  viewer: SkillViewer,
  version: IAgentSkillVersion,
  target: VersionWrite["target"],
  transaction: Transaction,
): Promise<boolean> {
  if (!(await withdrawVersionQuery(target, transaction))) return false;
  const field = inVersion("Withdrawn from review", version.version);
  await record(viewer, version.skill_id, field, "In review", "Draft", transaction);
  return true;
}

/**
 * Tells the person who submitted the version what was decided, unless they
 * decided it or are no longer a member. Call it after the commit with the
 * detail read in that transaction. A failure is logged: the decision stands.
 */
async function notifySubmitter(
  viewer: SkillViewer,
  skill: SkillDetail,
  versionId: number,
): Promise<void> {
  const { organizationId, userId } = viewer;
  try {
    const version = skill.versions.find(({ id }) => id === versionId);
    if (!version || !("submitted_by" in version)) return;
    const submitter = version.submitted_by;
    if (!submitter || submitter.id === userId) return;
    // The notification service sends to any user id it is given.
    const members = await getUserIdsInOrganizationQuery([submitter.id], organizationId);
    if (members.length === 0) return;

    const notify = version.status === "approved" ? notifyReviewApproved : notifyReviewRejected;
    await notify(
      organizationId,
      submitter.id,
      {
        type: NotificationEntityType.AGENT_SKILL,
        id: skill.id,
        name: skill.name,
        projectName: "",
      },
      version.decided_by?.name || "Reviewer",
      // Left empty, the approval email would quote the reviewer as saying "Looks good!".
      version.decision_note ?? "No comment.",
      frontendBaseUrl(),
    );
  } catch (error) {
    logger.error("Failed to send the decision notice for an agent skill:", error);
  }
}

/** Makes a version in review the current one. */
export async function approveVersion(
  viewer: SkillViewer,
  id: number,
  versionId: number,
  revision: number,
): Promise<SkillDetail> {
  const skill = await writeVersion("approve", viewer, id, versionId, revision, async (context) => {
    const { version, target, transaction } = context;
    const { organizationId, userId } = viewer;
    if (await needsSecondPerson(viewer, version, transaction)) {
      throw new ForbiddenException(M.secondPerson);
    }
    const decision = { status: "approved", note: null } as const;
    if (!(await decideVersionQuery(target, decision, userId, transaction))) return false;
    await withUniqueName(M.nameTakenOnApproval, () =>
      updateSkillQuery(organizationId, id, { current_version_id: versionId }, transaction),
    );
    const nameOf = (person: number | null) =>
      GENERIC_FORMATTERS.user(person, { organizationId, transaction });
    await record(
      viewer,
      id,
      inVersion("Approved", version.version),
      `Submitted by ${await nameOf(version.submitted_by)}`,
      `Approved by ${await nameOf(userId)}`,
      transaction,
    );
    return true;
  });
  await notifySubmitter(viewer, skill, versionId);
  return skill;
}

/** Returns a version in review to its author with a note. */
export async function sendBackVersion(
  viewer: SkillViewer,
  id: number,
  versionId: number,
  { revision, note }: SendBackInput,
): Promise<SkillDetail> {
  const skill = await writeVersion(
    "send_back",
    viewer,
    id,
    versionId,
    revision,
    async (context) => {
      const { version, target, transaction } = context;
      const decision = { status: "draft", note } as const;
      if (!(await decideVersionQuery(target, decision, viewer.userId, transaction))) return false;
      await record(viewer, id, inVersion("Sent back", version.version), "-", note, transaction);
      return true;
    },
  );
  await notifySubmitter(viewer, skill, versionId);
  return skill;
}

/** Hides the skill from the default list; a version in review becomes a draft again. */
export async function retireSkill(viewer: SkillViewer, id: number): Promise<SkillDetail> {
  const { organizationId, userId } = viewer;
  return sequelize.transaction(async (transaction) => {
    await lockSkillFor("retire", viewer, id, transaction);
    const open = await getOpenSkillVersionQuery(organizationId, id, transaction);
    if (open?.status === "in_review") {
      const target = {
        organizationId,
        skillId: id,
        versionId: open.id,
        revision: open.revision,
      };
      await withdraw(viewer, open, target, transaction);
    }
    const retirement = { retired_at: new Date(), retired_by: userId };
    await updateSkillQuery(organizationId, id, retirement, transaction);
    await record(viewer, id, "Retired", "-", "-", transaction);
    return getSkill(viewer, id, transaction);
  });
}

export async function restoreSkill(viewer: SkillViewer, id: number): Promise<SkillDetail> {
  const { organizationId } = viewer;
  return sequelize.transaction(async (transaction) => {
    await lockSkillFor("restore", viewer, id, transaction);
    const cleared = { retired_at: null, retired_by: null };
    await updateSkillQuery(organizationId, id, cleared, transaction);
    await record(viewer, id, "Restored", "-", "-", transaction);
    return getSkill(viewer, id, transaction);
  });
}

/** Replaces the list of agents recorded as using the skill. */
export async function setSkillAgents(
  viewer: SkillViewer,
  id: number,
  agentIds: number[],
): Promise<SkillDetail> {
  const { organizationId } = viewer;
  return sequelize.transaction(async (transaction) => {
    await lockSkillFor("set_agents", viewer, id, transaction);
    const agents = await lockAgentsQuery(organizationId, agentIds, transaction);
    if (agents.length !== agentIds.length) {
      throw new ValidationException(M.agentNotFound, "agent_ids");
    }
    const before = await getSkillAgentsQuery(organizationId, id, transaction);
    const idsOf = (list: SkillAgent[]) => list.map((agent) => agent.id).join();
    if (idsOf(before) !== idsOf(agents)) {
      await replaceSkillAgentsQuery(organizationId, id, agentIds, transaction);
      await updateSkillQuery(organizationId, id, {}, transaction);
      const names = (list: SkillAgent[]) =>
        list.map((agent) => agent.display_name).join(", ") || "-";
      await record(viewer, id, "Agents", names(before), names(agents), transaction);
    }
    return getSkill(viewer, id, transaction);
  });
}
