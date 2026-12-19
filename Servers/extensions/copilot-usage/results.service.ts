import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { decrypt } from "../../utils/encryption.utils";
import { PROCESSED_DAYS } from "./copilotUsage.constants";
import { hashKeyFor } from "./credentials.service";
import { interactionHash, personHash } from "./hash";

/**
 * What the checks made of single prompts, for the prompt report.
 *
 * - finding: it matches the named use, and belongs to a finding;
 * - possible: it may match the named use, which was not enough to open a finding;
 * - checked: it was checked and not flagged. That an approval covers it is stored only as a
 *   count per day, so it cannot be told from a prompt that matches no use;
 * - not_checked: no check has read it, or the model could not check it;
 * - unknown: its hash may have been deleted already, or says nothing about the check.
 */
export type PromptResultStatus = "finding" | "possible" | "checked" | "not_checked" | "unknown";

export interface PromptResult {
  status: PromptResultStatus;
  /** The sensitive use as it was named then. Only for finding and possible. */
  purpose: string | null;
}

export interface PromptToLookUp {
  /** Microsoft's id of the person. */
  userId: string;
  /** Microsoft's id of the prompt. */
  id: string;
  createdAt: string;
}

interface FlaggedRow {
  person_hash: string;
  interaction_id_encrypted: string;
  purpose_name: string;
  finding_id: number | null;
}

const KEPT_MS = PROCESSED_DAYS * 24 * 60 * 60 * 1000;

/** The results of these prompts, in the same order. Call it inside the organization's scope. */
export async function readPromptResults(
  orgId: number,
  tenantId: string,
  prompts: PromptToLookUp[],
  now: Date = new Date(),
): Promise<PromptResult[]> {
  if (prompts.length === 0) return [];
  const key = await hashKeyFor(orgId);
  const looked = prompts.map((prompt) => ({
    ...prompt,
    // As occurred_at is stored: Microsoft may give more digits than a Date keeps.
    typedAt: new Date(prompt.createdAt).toISOString(),
    person: personHash(key, tenantId, prompt.userId),
    hash: interactionHash(key, tenantId, prompt.userId, prompt.id),
  }));
  const handled = await sequelize.query<{ interaction_hash: string; checked: boolean | null }>(
    `SELECT interaction_hash, checked FROM copilot_usage_processed
      WHERE organization_id = :orgId
        AND interaction_hash IN (SELECT jsonb_array_elements_text(CAST(:hashes AS jsonb)));`,
    {
      replacements: { orgId, hashes: JSON.stringify(looked.map(({ hash }) => hash)) },
      type: QueryTypes.SELECT,
    },
  );
  // The id of a flagged prompt is encrypted, so these people's are compared here.
  const flagged = await sequelize.query<FlaggedRow>(
    `SELECT p.person_hash, o.interaction_id_encrypted, o.purpose_name, o.finding_id
       FROM copilot_usage_occurrences o
       JOIN copilot_usage_people p
         ON p.organization_id = o.organization_id AND p.id = o.person_id
      WHERE o.organization_id = :orgId
        AND p.person_hash IN (SELECT jsonb_array_elements_text(CAST(:people AS jsonb)))
        AND o.occurred_at IN
            (SELECT CAST(jsonb_array_elements_text(CAST(:times AS jsonb)) AS timestamptz));`,
    {
      replacements: {
        orgId,
        people: JSON.stringify([...new Set(looked.map(({ person }) => person))]),
        times: JSON.stringify([...new Set(looked.map(({ typedAt }) => typedAt))]),
      },
      type: QueryTypes.SELECT,
    },
  );

  const checkedOf = new Map(handled.map((row) => [row.interaction_hash, row.checked]));
  const keyOf = (person: string, id: string) => JSON.stringify([person, id]);
  const flaggedOf = new Map(
    flagged.map((row) => [keyOf(row.person_hash, decrypt(row.interaction_id_encrypted)), row]),
  );
  return looked.map(({ person, id, hash, createdAt }) => {
    const flag = flaggedOf.get(keyOf(person, id));
    if (flag) {
      return {
        status: flag.finding_id === null ? "possible" : "finding",
        purpose: flag.purpose_name,
      };
    }
    const checked = checkedOf.get(hash);
    if (checked === null) return { status: "unknown", purpose: null };
    if (checked !== undefined) {
      return { status: checked ? "checked" : "not_checked", purpose: null };
    }
    // A prompt is handled after it was typed, so the hash of a newer one would still be there.
    const kept = Date.parse(createdAt) > now.getTime() - KEPT_MS;
    return { status: kept ? "not_checked" : "unknown", purpose: null };
  });
}
