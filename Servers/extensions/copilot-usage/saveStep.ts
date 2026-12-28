import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import type { RunContext } from "../sync-engine/types";
import { loadApprovalsForCheck } from "./approvals.service";
import { lockConnection, write } from "./connection.service";
import { storeOccurrences, type NewOccurrence } from "./findings.service";
import { interactionHash } from "./hash";
import { decideOutcome, type RecognitionResult } from "./outcome";
import type { PersonToRead } from "./people.service";
import type { PurposeRule } from "./purposes.service";
import { addApproved, addStats } from "./stats.service";

/**
 * Saves what a sync did for one person, all of it or nothing: which prompts were handled, what
 * was flagged, the counts and how far the person is read. Outcomes are decided here, with the sensitive
 * uses, approvals and team of this moment, because they may have changed since the model was
 * asked.
 *
 * Locks, in this order: the run, the sensitive uses that were named, the connection, their
 * approvals, the person. Saving an approval or deleting a sensitive use also locks the use
 * before the connection. The connection makes the steps of one organization take turns, so they
 * cannot open the same finding twice. The approvals come after it, so that one made or deleted
 * while a step waits for its turn counts as it is when the step decides.
 * Everything that changes a person takes the connection too; their own lock is a second guard.
 */

/** A prompt the sync is done with. It has no text, so none can be stored. */
export interface HandledPrompt {
  /** Microsoft's id. Stored only as a keyed hash and, for a flagged prompt, encrypted. */
  id: string;
  createdAt: string;
  appClass: string;
  result: RecognitionResult;
  /**
   * Whether it counts for the daily limit. False for one that was too old to be given to the
   * model, and for one the limit got back because the model failed.
   */
  sent: boolean;
}

export interface SavedStep {
  /** False when the person is gone or in no team any more: then nothing was written. */
  saved: boolean;
  /** The prompts not handled before. `read` is the sum of the other two. */
  counts: { read: number; checked: number; notChecked: number };
}

/** How far a person is read after a step: of their new prompts, or of their earlier ones. */
export type StepProgress =
  | { watermark: Date; lastResult: "read" | "no_activity"; earlier?: undefined }
  | { earlier: EarlierProgress; watermark?: undefined; lastResult?: undefined };

/** Earlier prompts are read from the newest to the oldest. */
export interface EarlierProgress {
  /** Everything from here up to the start of the coverage is done. */
  before: Date;
  /** The hashes of prompts before that moment that are done all the same. */
  handled: string[];
}

type StepContext = Pick<RunContext, "orgId" | "assertOwned">;

interface NamedPurpose {
  id: number;
  name: string;
  rule: PurposeRule;
  enabled: boolean;
}

const utcDay = (date: Date): string => date.toISOString().slice(0, 10);

/** PostgreSQL stores neither a NUL character nor half of a surrogate pair. */
const storable = (text: string): string => text.replace(/[\0\p{Surrogate}]/gu, "");

/** The sensitive uses as they are now, which then stay until the step ends. */
async function lockPurposes(
  orgId: number,
  ids: number[],
  transaction: Transaction,
): Promise<Map<number, NamedPurpose>> {
  if (ids.length === 0) return new Map();
  const purposes = await sequelize.query<NamedPurpose>(
    `SELECT id, name, rule, enabled FROM copilot_usage_purposes
      WHERE organization_id = :orgId AND id IN (:ids) ORDER BY id FOR KEY SHARE;`,
    { replacements: { orgId, ids }, type: QueryTypes.SELECT, transaction },
  );
  return new Map(purposes.map((purpose) => [purpose.id, purpose]));
}

/** Keeps the approvals of these uses from being changed or deleted until the step ends. */
async function lockApprovals(
  orgId: number,
  purposeIds: number[],
  transaction: Transaction,
): Promise<Set<number>> {
  if (purposeIds.length === 0) return new Set();
  const approvals = await sequelize.query<{ id: number }>(
    `SELECT id FROM copilot_usage_approvals
      WHERE organization_id = :orgId AND purpose_id IN (:purposeIds) ORDER BY id FOR KEY SHARE;`,
    { replacements: { orgId, purposeIds }, type: QueryTypes.SELECT, transaction },
  );
  return new Set(approvals.map((approval) => approval.id));
}

/** The team the person is in now, or undefined when they or their team are gone. */
async function lockPerson(
  orgId: number,
  personId: number,
  transaction: Transaction,
): Promise<{ groupId: string; teamName: string } | undefined> {
  const [person] = await sequelize.query<{ groupId: string; teamName: string }>(
    `SELECT p.group_id AS "groupId", t.name AS "teamName"
       FROM copilot_usage_people p
       JOIN copilot_usage_teams t
         ON t.organization_id = p.organization_id AND t.group_id = p.group_id
      WHERE p.organization_id = :orgId AND p.id = :personId
        FOR UPDATE OF p;`,
    { replacements: { orgId, personId }, type: QueryTypes.SELECT, transaction },
  );
  return person;
}

/**
 * Remembers the prompts as handled, and as checked until noteUnchecked says otherwise. Answers those
 * that were not handled before.
 */
async function takeNew(
  orgId: number,
  prompts: Map<string, HandledPrompt>,
  now: Date,
  transaction: Transaction,
): Promise<HandledPrompt[]> {
  if (prompts.size === 0) return [];
  const added = await write<{ interaction_hash: string }>(
    `INSERT INTO copilot_usage_processed (organization_id, interaction_hash, handled_at, checked)
     SELECT :orgId, n.hash, :now, TRUE
       FROM jsonb_array_elements_text(CAST(:payload AS jsonb)) AS n(hash)
     ON CONFLICT (organization_id, interaction_hash) DO NOTHING
     RETURNING interaction_hash;`,
    { orgId, now, payload: JSON.stringify([...prompts.keys()]) },
    transaction,
  );
  const hashes = new Set(added.map((row) => row.interaction_hash));
  return [...prompts].filter(([hash]) => hashes.has(hash)).map(([, prompt]) => prompt);
}

/** Marks prompts that were just taken as handled, but that the model did not check. */
async function noteUnchecked(
  orgId: number,
  hashes: string[],
  transaction: Transaction,
): Promise<void> {
  if (hashes.length === 0) return;
  await write(
    `UPDATE copilot_usage_processed SET checked = FALSE, updated_at = now()
      WHERE organization_id = :orgId
        AND interaction_hash IN (SELECT jsonb_array_elements_text(CAST(:hashes AS jsonb)));`,
    { orgId, hashes: JSON.stringify(hashes) },
    transaction,
  );
}

export async function saveStep(
  ctx: StepContext,
  p: {
    tenantId: string;
    /** The organization's hash key (hashKeyFor). */
    hashKey: string;
    person: PersonToRead;
    handled: HandledPrompt[];
    now: Date;
  } & StepProgress,
): Promise<SavedStep> {
  const { orgId } = ctx;
  const prompts = new Map<string, HandledPrompt>();
  const named = new Set<number>();
  for (const prompt of p.handled) {
    const hash = interactionHash(p.hashKey, p.tenantId, p.person.userId, prompt.id);
    if (prompts.has(hash)) continue;
    prompts.set(hash, prompt);
    if (prompt.result.checked && prompt.result.purposeId !== null) {
      named.add(prompt.result.purposeId);
    }
  }

  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await ctx.assertOwned(transaction);
      const purposes = await lockPurposes(orgId, [...named], transaction);
      const purposeIds = [...purposes.keys()];
      await lockConnection(orgId, transaction);
      // Only locked approvals are used, because the counts below refer to them.
      const locked = await lockApprovals(orgId, purposeIds, transaction);
      const team = await lockPerson(orgId, p.person.id, transaction);
      if (!team) return { saved: false, counts: { read: 0, checked: 0, notChecked: 0 } };

      const approvals = (await loadApprovalsForCheck(orgId, transaction)).filter((approval) =>
        locked.has(approval.id),
      );

      const fresh = await takeNew(orgId, prompts, p.now, transaction);
      const flagged: NewOccurrence[] = [];
      const approved: Parameters<typeof addApproved>[1] = [];
      const apps = new Map<string, number>();
      const unchecked: string[] = [];
      for (const { id, createdAt, result, ...prompt } of fresh) {
        const appClass = storable(prompt.appClass);
        apps.set(appClass, (apps.get(appClass) ?? 0) + 1);
        const purpose =
          result.checked && result.purposeId !== null ? purposes.get(result.purposeId) : undefined;
        const { outcome, approvalId } = decideOutcome({
          result,
          rule: purpose?.enabled ? purpose.rule : null,
          groupId: team.groupId,
          createdAt,
          approvals,
        });
        if (outcome === "not_checked") {
          unchecked.push(interactionHash(p.hashKey, p.tenantId, p.person.userId, id));
        }
        if (approvalId !== null) {
          const day = utcDay(new Date(createdAt));
          approved.push({ approvalId, groupId: team.groupId, day, prompts: 1 });
        }
        if (result.checked && purpose && (outcome === "likely" || outcome === "unclear")) {
          flagged.push({
            purposeId: purpose.id,
            purposeName: purpose.name,
            rule: purpose.rule,
            personId: p.person.id,
            groupId: team.groupId,
            teamName: team.teamName,
            interactionId: id,
            occurredAt: new Date(createdAt),
            appClass,
            certainty: outcome,
            reasonCode: result.reason,
            // Such a prompt may be older than the retention: it is kept from its check on.
            keptFrom: p.earlier ? p.now : null,
          });
        }
      }
      const notChecked = unchecked.length;
      const counts = { read: fresh.length, checked: fresh.length - notChecked, notChecked };

      await noteUnchecked(orgId, unchecked, transaction);

      await storeOccurrences(orgId, flagged, transaction);
      await addApproved(orgId, approved, transaction);
      if (fresh.length > 0) {
        await addStats(
          orgId,
          utcDay(p.now),
          {
            groupId: team.groupId,
            ...counts,
            sent: fresh.filter((prompt) => prompt.sent).length,
            approved: approved.length,
            apps: Object.fromEntries(apps),
          },
          transaction,
        );
      }
      await saveProgress(orgId, p.person.id, p, p.now, transaction);
      return { saved: true, counts };
    }),
  );
}

/**
 * In the transaction that stores the results, so the two cannot differ. Earlier prompts leave
 * the latest result alone: it says whether there were new ones. Any progress in them ends the
 * row of runs in which the model failed.
 */
async function saveProgress(
  orgId: number,
  personId: number,
  progress: StepProgress,
  now: Date,
  transaction: Transaction,
): Promise<void> {
  if (progress.earlier) {
    const { before, handled } = progress.earlier;
    await write(
      `UPDATE copilot_usage_people
          SET earlier_before = LEAST(earlier_before, :before),
              earlier_handled = CAST(:handled AS jsonb), earlier_failed_runs = 0,
              updated_at = now()
        WHERE organization_id = :orgId AND id = :personId AND earlier_before IS NOT NULL;`,
      { orgId, personId, before, handled: JSON.stringify(handled) },
      transaction,
    );
    return;
  }
  await write(
    `UPDATE copilot_usage_people
        SET watermark = GREATEST(watermark, :watermark), last_tried_at = :now,
            last_result = :lastResult, updated_at = now()
      WHERE organization_id = :orgId AND id = :personId;`,
    { orgId, personId, watermark: progress.watermark, now, lastResult: progress.lastResult },
    transaction,
  );
}

/**
 * Notes that a person could not be read. Their watermark stays, so the next run reads the same
 * time again. Writes nothing for somebody who is gone or in no team any more.
 */
export async function saveAttempt(
  ctx: StepContext,
  p: { person: PersonToRead; result: "not_readable" | "failed"; now: Date },
): Promise<void> {
  const { orgId } = ctx;
  await inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await ctx.assertOwned(transaction);
      await lockConnection(orgId, transaction);
      if (!(await lockPerson(orgId, p.person.id, transaction))) return;
      await write(
        `UPDATE copilot_usage_people
            SET last_tried_at = :now, last_result = :result, updated_at = now()
          WHERE organization_id = :orgId AND id = :personId;`,
        { orgId, personId: p.person.id, now: p.now, result: p.result },
        transaction,
      );
    }),
  );
}

/** Notes a run in which the model failed and none of the person's earlier prompts was done. */
export async function saveEarlierFailure(
  ctx: StepContext,
  { person }: { person: PersonToRead },
): Promise<void> {
  const { orgId } = ctx;
  await inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      await ctx.assertOwned(transaction);
      await lockConnection(orgId, transaction);
      if (!(await lockPerson(orgId, person.id, transaction))) return;
      await write(
        `UPDATE copilot_usage_people
            SET earlier_failed_runs = earlier_failed_runs + 1, updated_at = now()
          WHERE organization_id = :orgId AND id = :personId AND earlier_before IS NOT NULL;`,
        { orgId, personId: person.id },
        transaction,
      );
    }),
  );
}
