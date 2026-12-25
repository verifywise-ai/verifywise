import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../database/db";

/**
 * Whether the organization keeps original AI Gateway prompts in the restricted
 * store, read from the gateway's settings table (same database).
 *
 * False when the gateway has not created the table or the column yet. The
 * column is looked up in pg_attribute: information_schema leaves out what this
 * database role may not read, and that must not pass for "off". Every other
 * problem throws, and the caller decides what an unknown state means.
 *
 * Kept apart from services/rawPromptStore.service.ts, which needs the audit
 * ledger, which in turn needs the feature settings that ask this question.
 */
export async function isRawPromptStoreOn(
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  const [column] = await sequelize.query<{ present: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('ai_gateway_guardrail_settings')
          AND attname = 'store_raw_prompts' AND NOT attisdropped
     ) AS present`,
    { type: QueryTypes.SELECT, transaction },
  );
  if (!column.present) return false;

  const rows = await sequelize.query<{ on: boolean }>(
    `SELECT store_raw_prompts AS "on" FROM ai_gateway_guardrail_settings
      WHERE organization_id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0]?.on === true;
}
