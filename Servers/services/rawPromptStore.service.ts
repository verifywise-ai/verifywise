/**
 * The switch of the restricted store of original AI Gateway prompts.
 *
 * The gateway owns the setting and saves it; this backend records every change
 * in the audit ledger, before it is saved. The other half of the rule, that the
 * ledger stays on while the store is on, is in updateFeatureSettingsQuery and,
 * under the same database lock, in the gateway's own save.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { ROLE_PERMISSIONS } from "../config/rolePermissions.config";
import { CustomException } from "../domain.layer/exceptions/custom.exception";
import { AiGatewayError } from "../utils/aiGatewayInternal.utils";
import { appendToAuditLedger } from "../utils/auditLedger.utils";
import { logFailure } from "../utils/logger/logHelper";
import logger from "../utils/logger/fileLogger";
import { isRawPromptStoreOn } from "../utils/rawPromptStoreState.utils";
import { getCustomRolesHoldingQuery } from "../utils/rolePermissions.utils";

export { isRawPromptStoreOn };

const FILE_NAME = "rawPromptStore.service.ts";
const STORE_LABEL = '"Keep original prompts in a restricted store"';
const READ_PERMISSION = "gatewayRawPrompts.read";

export interface RawPromptStoreChange {
  organizationId: number;
  userId: number;
  role: string | undefined;
  /** The value the request asks for. */
  on: boolean;
}

/**
 * Switches one backend process carries out at a time, for all organizations.
 * Each keeps a database connection until the gateway has answered.
 */
const MAX_SWITCHES = 2;
let switches = 0;

/** A change that was refused before anything was saved. */
function refusal(statusCode: number, code: string, message: string, cause?: unknown) {
  return new CustomException(message, { statusCode, code, cause: cause as Error });
}

function busy() {
  return refusal(
    409,
    "raw_prompt_store_busy",
    "Another change of the restricted prompt store is being saved. Try again in a moment",
  );
}

async function savedState(organizationId: number, transaction?: Transaction): Promise<boolean> {
  try {
    return await isRawPromptStoreOn(organizationId, transaction);
  } catch (error) {
    throw refusal(
      503,
      "raw_prompt_store_unknown",
      "Could not check whether the restricted prompt store is on, so nothing was changed. Try again",
      error,
    );
  }
}

/**
 * Save gateway settings that name the store's switch. `save` is told whether
 * the switch is part of the save: a value equal to the saved one has to be left
 * out, since another Admin may change it meanwhile and it would then be a
 * change without an entry.
 *
 * A changed value needs the Admin role and is written to the ledger first.
 * Throws a CustomException when nothing was saved, and the error of `save` when
 * that fails; a second entry then says what is known, unless the change was
 * saved all the same.
 *
 * `ignored` is true when the gateway saved the request without the switch.
 */
export async function saveWithRawPromptStore<
  T extends { settings?: { store_raw_prompts?: unknown } },
>(
  change: RawPromptStoreChange,
  save: (withSwitch: boolean) => Promise<T>,
): Promise<{ saved: T; ignored: boolean }> {
  const { organizationId, on } = change;
  if ((await savedState(organizationId)) === on) {
    return { saved: await save(false), ignored: false };
  }
  if (change.role !== "Admin") {
    throw refusal(
      403,
      "raw_prompt_store_admin_only",
      "Only an Admin can switch the restricted prompt store on or off",
    );
  }

  if (switches >= MAX_SWITCHES) throw busy();
  switches++;
  try {
    return await switchStore(change, save);
  } finally {
    switches--;
  }
}

async function switchStore<T extends { settings?: { store_raw_prompts?: unknown } }>(
  change: RawPromptStoreChange,
  save: (withSwitch: boolean) => Promise<T>,
): Promise<{ saved: T; ignored: boolean }> {
  const { organizationId, on } = change;
  // One change at a time per organization, from the entry to the end of the
  // save, or the last entry could differ from the last save. Held on its own
  // connection, because the entry has to be committed before the save. Not
  // waited for: that would keep a connection for every waiting request. It is
  // not the lock of the feature settings, which the gateway takes in its save.
  const lock = await sequelize.transaction();
  try {
    const [{ locked }] = await sequelize.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_xact_lock(hashtext('raw_prompt_store_switch'), :organizationId) AS locked`,
      { replacements: { organizationId }, type: QueryTypes.SELECT, transaction: lock },
    );
    if (!locked) {
      throw busy();
    }
    if ((await savedState(organizationId, lock)) === on) {
      return { saved: await save(false), ignored: false };
    }

    await recordSwitch(change);
    let saved: T;
    try {
      saved = await save(true);
    } catch (error) {
      // A save that timed out may have been carried out.
      const state = await isRawPromptStoreOn(organizationId, lock).catch(() => undefined);
      if (state !== on) {
        await recordFailedSwitch(change, error as Error, isKnownToHaveFailed(error, state));
      }
      throw error;
    }
    // A gateway from before the store does not know the setting.
    const ignored = saved?.settings?.store_raw_prompts !== on;
    if (ignored) {
      await recordFailedSwitch(change, new Error("The AI Gateway did not save the setting"), true);
    }
    return { saved, ignored };
  } finally {
    // It wrote nothing, so a lost connection changes nothing about the answer.
    await lock.commit().catch((error) => {
      logger.warn(`Releasing the raw prompt store lock failed: ${(error as Error)?.message}`);
    });
  }
}

/**
 * Whether a save that ended in `error` is over and changed nothing, given that
 * the value read afterwards is not the requested one (undefined: unreadable).
 * Without the gateway's own answer the save may still be running, and be
 * committed after that read.
 */
function isKnownToHaveFailed(error: unknown, state: boolean | undefined): boolean {
  if (!(error instanceof AiGatewayError)) return false;
  const { body, status } = error;
  // The gateway's refusals, all of them given before it saves.
  if (typeof body === "object" && body !== null && "detail" in body) return true;
  // Without a detail these come from a server in between.
  if ([502, 503, 504].includes(status)) return false;
  // Its error may have come after the save.
  return state !== undefined;
}

/** The switch's entry, as part of `transaction`. Answers false when the ledger is off. */
function appendSwitchEntry(
  { organizationId, userId }: RawPromptStoreChange,
  description: string,
  transaction: Transaction,
) {
  return appendToAuditLedger(
    {
      organizationId,
      entryType: "event_log",
      userId,
      eventType: "Update",
      entityType: "raw_prompt_store",
      description,
    },
    transaction,
  );
}

/**
 * Commit the entry for the change. Switching on also records who can already
 * read originals: a role given that permission while the ledger was off left no
 * entry. All of them or none; throws when they cannot be written.
 */
async function recordSwitch(change: RawPromptStoreChange): Promise<void> {
  const { organizationId, userId, on } = change;
  const description = `Switched ${on ? "on" : "off"} ${STORE_LABEL}`;
  const ledgerOff = () =>
    refusal(
      409,
      "audit_ledger_off",
      "The organization's audit ledger is off. Every read of an original prompt is recorded in it, so turn it on first",
    );
  try {
    await sequelize.transaction(async (transaction) => {
      // Before the first entry: that locks the ledger, and a change of a role
      // takes these two locks in this order.
      const roles = on
        ? await getCustomRolesHoldingQuery(organizationId, READ_PERMISSION, transaction)
        : [];
      if (!(await appendSwitchEntry(change, description, transaction))) throw ledgerOff();
      for (const role of roles) {
        const written = await appendToAuditLedger(
          {
            organizationId,
            entryType: "event_log",
            userId,
            eventType: "Update",
            entityType: "role",
            entityId: role.id,
            description: `Role ${role.name} can "${ROLE_PERMISSIONS[READ_PERMISSION].description}"`,
          },
          transaction,
        );
        if (!written) throw ledgerOff();
      }
    });
  } catch (error) {
    if (error instanceof CustomException) throw error;
    await logFailure({
      eventType: "Update",
      description: `${description} was refused: the audit ledger entry could not be written (organization ${organizationId})`,
      functionName: "recordSwitch",
      fileName: FILE_NAME,
      userId,
      organizationId,
      error: error as Error,
    });
    throw refusal(
      503,
      "audit_ledger_unavailable",
      "The change could not be recorded in the audit ledger, so nothing was saved. Try again",
      error,
    );
  }
}

/**
 * The entry after a save that failed, or whose end is not known. A missing one
 * is logged and never thrown.
 */
async function recordFailedSwitch(
  change: RawPromptStoreChange,
  saveError: Error,
  known: boolean,
): Promise<void> {
  const { organizationId, userId, on } = change;
  const description = `Switching ${on ? "on" : "off"} ${STORE_LABEL} ${known ? "failed" : "could not be confirmed"}`;
  try {
    const written = await sequelize.transaction((t) => appendSwitchEntry(change, description, t));
    if (!written) throw new Error("the audit ledger is off");
  } catch (error) {
    await logFailure({
      eventType: "Update",
      description: `${description} (${saveError?.message}) but the audit ledger entry could not be written (organization ${organizationId}): ${(error as Error)?.message ?? error}`,
      functionName: "recordFailedSwitch",
      fileName: FILE_NAME,
      userId,
      organizationId,
      error: error as Error,
    });
  }
}
