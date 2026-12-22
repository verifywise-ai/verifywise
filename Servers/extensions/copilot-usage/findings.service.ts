import type { Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { encrypt } from "../../utils/encryption.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { lockConnection, write } from "./connection.service";
import { UNCLEAR_TO_OPEN } from "./copilotUsage.constants";
import { hashKeyFor } from "./credentials.service";
import { findingVersion } from "./hash";
import type { ReasonCode } from "./outcome";
import type { PurposeRule } from "./purposes.service";
import { refuse, validateFields } from "./validation";

/**
 * Flagged prompts (occurrences) and the findings they belong to. A sensitive use has at most
 * one open finding per team: one likely prompt opens it, and so do three unclear ones. Until
 * then unclear prompts are loose: stored without a finding. They count however old they are,
 * because retention removes them.
 *
 * storeOccurrences runs in the caller's transaction and expects the caller to hold
 * lockConnection, so two saves of one organization never run at once. It does not take the
 * lock itself. The partial unique index on open findings is the safety net.
 * closeFindingsOfPurpose expects the lock on the purpose as well, see there. Whoever needs
 * both locks the purpose first, then the connection.
 */

/** A flagged prompt. Its text is never part of it. */
export interface NewOccurrence {
  purposeId: number;
  purposeName: string;
  rule: PurposeRule;
  personId: number;
  groupId: string;
  teamName: string;
  /** Stored only encrypted. */
  interactionId: string;
  occurredAt: Date;
  appClass: string;
  certainty: "likely" | "unclear";
  reasonCode: ReasonCode;
  /** Where its retention begins, if not with the prompt itself. */
  keptFrom?: Date | null;
}

/** Oldest first, so that "stored last" does not depend on the order of the list. */
const byTime = (a: NewOccurrence, b: NewOccurrence): number =>
  a.occurredAt.getTime() - b.occurredAt.getTime() ||
  (a.interactionId < b.interactionId ? -1 : a.interactionId > b.interactionId ? 1 : 0);

/**
 * Stores flagged prompts, opens the findings they give reason for and brings the numbers up to
 * date. The list may mix uses, teams and people in any order.
 */
export async function storeOccurrences(
  orgId: number,
  occurrences: NewOccurrence[],
  transaction: Transaction,
): Promise<void> {
  if (occurrences.length === 0) return;
  const payload = JSON.stringify(
    [...occurrences].sort(byTime).map((occurrence, position) => ({
      position,
      purpose_id: occurrence.purposeId,
      purpose_name: occurrence.purposeName,
      rule: occurrence.rule,
      person_id: occurrence.personId,
      group_id: occurrence.groupId,
      team_name: occurrence.teamName,
      interaction_id_encrypted: encrypt(occurrence.interactionId),
      occurred_at: occurrence.occurredAt,
      app_class: occurrence.appClass,
      certainty: occurrence.certainty,
      reason_code: occurrence.reasonCode,
      kept_from: occurrence.keptFrom,
    })),
  );
  await write(
    `INSERT INTO copilot_usage_occurrences
       (organization_id, purpose_id, purpose_name, rule, person_id, group_id, team_name,
        interaction_id_encrypted, occurred_at, app_class, certainty, reason_code, kept_from)
     SELECT :orgId, n.purpose_id, n.purpose_name, n.rule, n.person_id, n.group_id, n.team_name,
            n.interaction_id_encrypted, n.occurred_at, n.app_class, n.certainty, n.reason_code,
            n.kept_from
       FROM jsonb_to_recordset(CAST(:payload AS jsonb))
            AS n(position int, purpose_id int, purpose_name text, rule text, person_id int,
                 group_id uuid, team_name text, interaction_id_encrypted text,
                 occurred_at timestamptz, app_class text, certainty text, reason_code text,
                 kept_from timestamptz)
      ORDER BY n.position;`,
    { orgId, payload },
    transaction,
  );

  const purposeIds = [...new Set(occurrences.map((occurrence) => occurrence.purposeId))];
  // The counts start at 0: the next statement adds every prompt that joins.
  await write(
    `INSERT INTO copilot_usage_findings
       (organization_id, purpose_id, purpose_name, rule, group_id, team_name, first_seen_at,
        last_seen_at)
     SELECT o.organization_id, o.purpose_id,
            (array_agg(o.purpose_name ORDER BY o.id DESC))[1],
            (array_agg(o.rule ORDER BY o.id DESC))[1],
            o.group_id,
            (array_agg(o.team_name ORDER BY o.id DESC))[1],
            min(o.occurred_at), max(o.occurred_at)
       FROM copilot_usage_occurrences o
      WHERE o.organization_id = :orgId AND o.finding_id IS NULL AND o.purpose_id IN (:purposeIds)
        AND NOT EXISTS (SELECT 1 FROM copilot_usage_findings f
                         WHERE f.organization_id = o.organization_id AND f.status = 'open'
                           AND f.purpose_id = o.purpose_id AND f.group_id = o.group_id)
      GROUP BY o.organization_id, o.purpose_id, o.group_id
     HAVING bool_or(o.certainty = 'likely') OR count(*) >= :enough;`,
    { orgId, purposeIds, enough: UNCLEAR_TO_OPEN },
    transaction,
  );
  // Occurrences expire, so the people are counted again but the number never goes down. The
  // subquery still sees the joining prompts as loose; that is why it looks in both places.
  await write(
    `WITH joined AS (
       UPDATE copilot_usage_occurrences o
          SET finding_id = f.id, updated_at = now()
         FROM copilot_usage_findings f
        WHERE o.organization_id = :orgId AND o.finding_id IS NULL
          AND o.purpose_id IN (:purposeIds)
          AND f.organization_id = o.organization_id AND f.status = 'open'
          AND f.purpose_id = o.purpose_id AND f.group_id = o.group_id
       RETURNING o.id, o.finding_id, o.person_id, o.purpose_name, o.rule, o.team_name,
                 o.occurred_at
     ), added AS (
       SELECT finding_id, count(*)::int AS prompts,
              min(occurred_at) AS first_at, max(occurred_at) AS last_at,
              (array_agg(purpose_name ORDER BY id DESC))[1] AS purpose_name,
              (array_agg(rule ORDER BY id DESC))[1] AS rule,
              (array_agg(team_name ORDER BY id DESC))[1] AS team_name
         FROM joined GROUP BY finding_id
     )
     UPDATE copilot_usage_findings f
        SET purpose_name = a.purpose_name, rule = a.rule, team_name = a.team_name,
            prompt_count = f.prompt_count + a.prompts,
            people_count = GREATEST(f.people_count, (
              SELECT count(*)::int FROM (
                SELECT o.person_id FROM copilot_usage_occurrences o
                 WHERE o.organization_id = f.organization_id AND o.finding_id = f.id
                UNION
                SELECT j.person_id FROM joined j WHERE j.finding_id = f.id
              ) people)),
            first_seen_at = LEAST(f.first_seen_at, a.first_at),
            last_seen_at = GREATEST(f.last_seen_at, a.last_at),
            updated_at = now()
       FROM added a
      WHERE f.organization_id = :orgId AND f.id = a.finding_id;`,
    { orgId, purposeIds },
    transaction,
  );
}

/**
 * Closes the open findings of a sensitive use that is about to be deleted. Expects the caller
 * to hold the lock on the purpose, which a step of the sync takes before it stores anything,
 * so no finding can open in between, and then lockConnection, so that the deletion and a
 * disconnect do not change the same flagged prompts in different orders.
 */
export async function closeFindingsOfPurpose(
  orgId: number,
  purposeId: number,
  transaction: Transaction,
): Promise<void> {
  await write(
    `UPDATE copilot_usage_findings
        SET status = 'closed', outcome = 'purpose_deleted', closed_at = now(), updated_at = now()
      WHERE organization_id = :orgId AND purpose_id = :purposeId AND status = 'open';`,
    { orgId, purposeId },
    transaction,
  );
}

/** Why an Admin dismissed a finding. Stored as the outcome `dismissed_<reason>`. */
const DISMISS_REASONS = ["wrong_use", "fictional_data", "acceptable_use", "other"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];

export interface DismissedFinding {
  id: number;
  outcome: `dismissed_${DismissReason}`;
}

/**
 * Closes an open finding with a reason. Its flagged prompts stay with it, so they never count
 * towards a new finding; a later prompt can open one. Takes lockConnection, as every step of the
 * sync does, so that no prompt joins the finding while it closes.
 *
 * `version` is the one the list gave. Prompts that joined since then are announced to nobody, so
 * closing them unseen would hide them: the dismissal is refused instead.
 */
export async function dismissFinding(
  orgId: number,
  id: number,
  input: unknown,
): Promise<DismissedFinding> {
  const { reason, version } = validateFields<{ reason: DismissReason; version: unknown }>(
    input,
    {
      reason: (value) =>
        DISMISS_REASONS.find((known) => known === value) ?? refuse("invalid_dismiss_reason"),
      version: (value) => value,
    },
    "invalid_dismiss_reason",
  );
  if (!reason) return refuse("invalid_dismiss_reason");
  return inOrganizationQueryScope(orgId, async () => {
    const key = await hashKeyFor(orgId);
    return sequelize.transaction(async (transaction) => {
      await lockConnection(orgId, transaction);
      const [finding] = await write<{ status: string; prompt_count: number }>(
        `SELECT status, prompt_count FROM copilot_usage_findings
          WHERE organization_id = :orgId AND id = :id;`,
        { orgId, id },
        transaction,
      );
      if (!finding) return refuse("finding_not_found");
      if (finding.status !== "open") return refuse("finding_closed");
      if (version !== findingVersion(key, orgId, id, finding.prompt_count)) {
        return refuse("finding_changed");
      }
      const [dismissed] = await write<DismissedFinding>(
        `UPDATE copilot_usage_findings
            SET status = 'closed', outcome = :outcome, closed_at = now(), updated_at = now()
          WHERE organization_id = :orgId AND id = :id AND status = 'open'
          RETURNING id, outcome;`,
        { orgId, id, outcome: `dismissed_${reason}` },
        transaction,
      );
      return dismissed ?? refuse("finding_closed");
    });
  });
}
