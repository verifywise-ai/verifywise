/**
 * Policy clauses: the short list of rules a policy states, each optionally
 * linked to the one item in VerifyWise that carries it out (an AI Gateway
 * guardrail, an Agent Control key, a Shadow AI rule, an approval workflow or
 * a training). Kept apart from the policy's HTML document.
 *
 * Reads resolve every link live against the linked item's table (scoped to
 * the organization), so the status always reflects the item as it is now.
 * Writes lock the policy row and are refused (409) while the policy has a
 * pending approval request, like its title and content. Every write is
 * recorded in the policy's change history.
 */
import { sequelize } from "../../database/db";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import { recordEntityChange } from "../../utils/changeHistory.base.utils";
import { lockPolicyForClauseChange } from "../../utils/policyStatus.utils";
import {
  countPolicyClausesQuery,
  deletePolicyClauseQuery,
  getGuardrailActivityQuery,
  getOrganizationClauseLinksQuery,
  getPolicyClauseByIdQuery,
  getPolicyClauseLinkOptionsQuery,
  getPolicyClausesQuery,
  getPolicyClauseTargetQuery,
  getPolicyClauseTargetsQuery,
  insertPolicyClauseQuery,
  linkKey,
  PolicyClauseRow,
  updatePolicyClauseQuery,
} from "../../utils/policyClause.utils";
import {
  describeClauseLink,
  isPolicyClauseLinkType,
  PolicyClauseLinkTarget,
  PolicyClauseLinkType,
  PolicyClauseStatus,
  POLICY_CLAUSE_LINK_TYPES,
  POLICY_CLAUSE_MAX_LENGTH,
  POLICY_CLAUSE_MAX_PER_POLICY,
  resolvePolicyClauseStatus,
} from "../../utils/policyClauseStatus.utils";
import { asyncLocalStorage } from "../../utils/context/context";
import { runInSavepoint } from "../../config/changeHistory.config";
import { QueryTypes, Transaction } from "sequelize";

export const POLICY_CLAUSE_MESSAGES = {
  policyNotFound: "Policy not found",
  clauseNotFound: "Clause not found",
  textRequired: "Clause is required",
  textTooLong: "Clause must be 1000 characters or fewer",
  invalidLinkType: "Choose what the clause is linked to from the list",
  invalidLinkId: "Choose the linked item from the list",
  linkNotFound: "The linked item was not found",
  tooMany: "A policy can have at most 200 clauses",
  pending: "This policy is waiting for approval. Withdraw the request to change its clauses.",
} as const;

/** History field names (shown in the policy's activity history). */
const HISTORY_FIELDS = {
  added: "Clause added",
  changed: "Clause changed",
  link: "Clause link",
  removed: "Clause removed",
} as const;

export interface PolicyClauseInput {
  text: string;
  linkType: PolicyClauseLinkType | null;
  linkId: number | null;
}

export interface PolicyClauseView {
  id: number;
  policy_id: number;
  text: string;
  link_type: PolicyClauseLinkType | null;
  link_id: number | null;
  position: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  status: PolicyClauseStatus;
}

export interface PolicyClauseList {
  clauses: PolicyClauseView[];
  total: number;
  linked: number;
}

export interface PolicyClauseLinkOptionGroup {
  type: PolicyClauseLinkType;
  /** false when the type's table cannot be read in this deployment. */
  available: boolean;
  options: Array<{ id: number; name: string }>;
}

/**
 * Validates a create or update body. `text` is trimmed; a link is a known
 * type with a positive integer id, or nothing (both null or both missing).
 * Throws ValidationException (field text, link_type or link_id).
 */
export function parsePolicyClauseInput(body: unknown): PolicyClauseInput {
  const source = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  const rawText = source.text;
  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (!text) throw new ValidationException(POLICY_CLAUSE_MESSAGES.textRequired, "text");
  if (text.length > POLICY_CLAUSE_MAX_LENGTH) {
    throw new ValidationException(POLICY_CLAUSE_MESSAGES.textTooLong, "text");
  }

  const rawType = source.link_type;
  const rawId = source.link_id;
  const typeMissing = rawType === undefined || rawType === null || rawType === "";
  const idMissing = rawId === undefined || rawId === null || rawId === "";
  if (typeMissing && idMissing) return { text, linkType: null, linkId: null };

  if (!isPolicyClauseLinkType(rawType)) {
    throw new ValidationException(POLICY_CLAUSE_MESSAGES.invalidLinkType, "link_type", rawType);
  }
  if (typeof rawId !== "number" || !Number.isSafeInteger(rawId) || rawId <= 0) {
    throw new ValidationException(POLICY_CLAUSE_MESSAGES.invalidLinkId, "link_id", rawId);
  }
  return { text, linkType: rawType, linkId: rawId };
}

/**
 * The linked item, which must exist in the organization (400 otherwise).
 * Inside a write, `transaction` is the one holding the policy lock.
 */
async function requireLinkTarget(
  organizationId: number,
  input: PolicyClauseInput,
  transaction?: Transaction,
): Promise<PolicyClauseLinkTarget | null> {
  if (!input.linkType || input.linkId === null) return null;
  const target = await getPolicyClauseTargetQuery(
    organizationId,
    input.linkType,
    input.linkId,
    transaction,
  );
  if (!target) {
    throw new ValidationException(POLICY_CLAUSE_MESSAGES.linkNotFound, "link_id", input.linkId);
  }
  return target;
}

async function assertPolicyInOrganization(organizationId: number, policyId: number) {
  const rows = (await sequelize.query(
    `SELECT id FROM policy_manager WHERE organization_id = :organizationId AND id = :policyId`,
    { replacements: { organizationId, policyId }, type: QueryTypes.SELECT },
  )) as { id: number }[];
  if (rows.length === 0) throw new NotFoundException(POLICY_CLAUSE_MESSAGES.policyNotFound);
}

/** Resolves each clause's status from its linked item and the guardrail logs. */
async function withStatuses(
  organizationId: number,
  rows: PolicyClauseRow[],
): Promise<PolicyClauseView[]> {
  const { found: targets, unavailable } = await getPolicyClauseTargetsQuery(organizationId, rows);
  const guardrailIds = rows
    .filter(
      (r) =>
        r.link_type === "ai_gateway_guardrail" &&
        r.link_id !== null &&
        targets.has(linkKey(r.link_type, r.link_id)),
    )
    .map((r) => Number(r.link_id));
  const activity = await getGuardrailActivityQuery(organizationId, [...new Set(guardrailIds)]);

  return rows.map((row) => {
    const target =
      row.link_type && row.link_id !== null
        ? targets.get(linkKey(row.link_type, Number(row.link_id)))
        : undefined;
    const status = resolvePolicyClauseStatus(
      row.link_type,
      target,
      row.link_type === "ai_gateway_guardrail" && row.link_id !== null
        ? (activity?.get(Number(row.link_id)) ?? null)
        : null,
      row.link_type !== null && unavailable.has(row.link_type),
    );
    return {
      id: Number(row.id),
      policy_id: Number(row.policy_id),
      text: row.text,
      link_type: row.link_type,
      link_id: row.link_id === null ? null : Number(row.link_id),
      position: Number(row.position),
      created_by: row.created_by === null ? null : Number(row.created_by),
      created_at: row.created_at,
      updated_at: row.updated_at,
      status,
    };
  });
}

/** The policy's clauses with their live status. 404 when the policy is not in the organization. */
export async function listPolicyClauses(
  organizationId: number,
  policyId: number,
): Promise<PolicyClauseList> {
  await assertPolicyInOrganization(organizationId, policyId);
  const rows = await getPolicyClausesQuery(organizationId, policyId);
  const clauses = await withStatuses(organizationId, rows);
  return {
    clauses,
    total: clauses.length,
    linked: clauses.filter((c) => c.status.linked).length,
  };
}

/**
 * Clause counts per policy for the policy list: { [policyId]: { total, linked } }.
 * A policy with no clauses is absent. linked counts clauses whose item exists.
 */
export async function getPolicyClauseCounts(
  organizationId: number,
): Promise<Record<number, { total: number; linked: number }>> {
  const links = await getOrganizationClauseLinksQuery(organizationId);
  const { found: targets } = await getPolicyClauseTargetsQuery(organizationId, links);
  const counts: Record<number, { total: number; linked: number }> = {};
  for (const { policy_id, link_type, link_id } of links) {
    const id = Number(policy_id);
    counts[id] ??= { total: 0, linked: 0 };
    counts[id].total += 1;
    if (link_type && link_id !== null && targets.has(linkKey(link_type, Number(link_id)))) {
      counts[id].linked += 1;
    }
  }
  return counts;
}

/** Picker options, grouped by type in the order the picker shows them. */
export async function getPolicyClauseLinkOptions(
  organizationId: number,
): Promise<PolicyClauseLinkOptionGroup[]> {
  const groups: PolicyClauseLinkOptionGroup[] = [];
  for (const type of POLICY_CLAUSE_LINK_TYPES) {
    const options = await getPolicyClauseLinkOptionsQuery(organizationId, type);
    groups.push({
      type,
      available: options !== null,
      options: (options ?? []).map((o) => ({ id: o.id, name: o.name })),
    });
  }
  return groups;
}

/**
 * Locks the policy, refuses while an approval request is pending (409), runs
 * `work` and commits. 404 when the policy is not in the organization.
 *
 * With RLS enforced, the request's queries already run in one org-scoped
 * transaction (middleware/rls.middleware.ts); the write joins it in a
 * savepoint rather than opening a transaction outside that scope.
 */
async function inClauseWrite<T>(
  organizationId: number,
  policyId: number,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  const run = async (transaction: Transaction) => {
    const lock = await lockPolicyForClauseChange(organizationId, policyId, transaction);
    if (!lock) throw new NotFoundException(POLICY_CLAUSE_MESSAGES.policyNotFound);
    if (lock.hasPendingRequest) throw new ConflictException(POLICY_CLAUSE_MESSAGES.pending);
    return work(transaction);
  };

  const ambient = asyncLocalStorage.getStore()?.transaction as Transaction | undefined;
  if (ambient) return runInSavepoint(() => run(ambient), ambient, "policy_clause_write");

  const transaction = await sequelize.transaction();
  try {
    const result = await run(transaction);
    await transaction.commit();
    return result;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

const viewOne = async (organizationId: number, row: PolicyClauseRow) =>
  (await withStatuses(organizationId, [row]))[0];

export async function createPolicyClause(params: {
  organizationId: number;
  policyId: number;
  userId: number;
  body: unknown;
}): Promise<PolicyClauseView> {
  const { organizationId, policyId, userId } = params;
  const input = parsePolicyClauseInput(params.body);
  const target = await requireLinkTarget(organizationId, input);

  const row = await inClauseWrite(organizationId, policyId, async (transaction) => {
    const count = await countPolicyClausesQuery(organizationId, policyId, transaction);
    if (count >= POLICY_CLAUSE_MAX_PER_POLICY) {
      throw new ValidationException(POLICY_CLAUSE_MESSAGES.tooMany, "text");
    }
    const created = await insertPolicyClauseQuery(
      {
        organizationId,
        policyId,
        text: input.text,
        linkType: input.linkType,
        linkId: input.linkId,
        createdBy: userId,
      },
      transaction,
    );
    const linkLabel = target ? ` (${describeClauseLink(input.linkType, target.name)})` : "";
    await recordEntityChange(
      "policy",
      policyId,
      "updated",
      userId,
      organizationId,
      HISTORY_FIELDS.added,
      "-",
      `${input.text}${linkLabel}`,
      transaction,
    );
    return created;
  });
  return viewOne(organizationId, row);
}

export async function updatePolicyClause(params: {
  organizationId: number;
  policyId: number;
  clauseId: number;
  userId: number;
  body: unknown;
}): Promise<PolicyClauseView> {
  const { organizationId, policyId, clauseId, userId } = params;
  const input = parsePolicyClauseInput(params.body);

  const row = await inClauseWrite(organizationId, policyId, async (transaction) => {
    const before = await getPolicyClauseByIdQuery(organizationId, policyId, clauseId, transaction);
    if (!before) throw new NotFoundException(POLICY_CLAUSE_MESSAGES.clauseNotFound);
    // The link is checked only when it changes: a kept link stays valid even
    // when its table cannot be read right now (an edit of the text alone
    // must not fail or drop it).
    const linkChanged =
      before.link_type !== input.linkType ||
      (before.link_id === null ? null : Number(before.link_id)) !== input.linkId;
    const target = linkChanged ? await requireLinkTarget(organizationId, input, transaction) : null;
    const updated = await updatePolicyClauseQuery(
      {
        organizationId,
        policyId,
        clauseId,
        text: input.text,
        linkType: input.linkType,
        linkId: input.linkId,
      },
      transaction,
    );
    if (!updated) throw new NotFoundException(POLICY_CLAUSE_MESSAGES.clauseNotFound);

    if (before.text !== input.text) {
      await recordEntityChange(
        "policy",
        policyId,
        "updated",
        userId,
        organizationId,
        HISTORY_FIELDS.changed,
        before.text,
        input.text,
        transaction,
      );
    }
    if (linkChanged) {
      const previous =
        before.link_type && before.link_id !== null
          ? await getPolicyClauseTargetQuery(
              organizationId,
              before.link_type,
              Number(before.link_id),
              // The lock is held: read on this transaction's connection.
              transaction,
            )
          : null;
      await recordEntityChange(
        "policy",
        policyId,
        "updated",
        userId,
        organizationId,
        HISTORY_FIELDS.link,
        before.link_type ? describeClauseLink(before.link_type, previous?.name) : "-",
        target ? describeClauseLink(input.linkType, target.name) : "-",
        transaction,
      );
    }
    return updated;
  });
  return viewOne(organizationId, row);
}

export async function deletePolicyClause(params: {
  organizationId: number;
  policyId: number;
  clauseId: number;
  userId: number;
}): Promise<void> {
  const { organizationId, policyId, clauseId, userId } = params;
  await inClauseWrite(organizationId, policyId, async (transaction) => {
    const before = await getPolicyClauseByIdQuery(organizationId, policyId, clauseId, transaction);
    if (!before) throw new NotFoundException(POLICY_CLAUSE_MESSAGES.clauseNotFound);
    await deletePolicyClauseQuery(organizationId, policyId, clauseId, transaction);
    await recordEntityChange(
      "policy",
      policyId,
      "updated",
      userId,
      organizationId,
      HISTORY_FIELDS.removed,
      before.text,
      "-",
      transaction,
    );
  });
}
