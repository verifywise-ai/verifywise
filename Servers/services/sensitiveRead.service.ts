import {
  appendToAuditLedger,
  isAuditLedgerEnabled,
  type AuditLedgerEntry,
} from "../utils/auditLedger.utils";

/**
 * Reads sensitive content and answers it only once the audit ledger holds an entry for the
 * read. An organization can turn its ledger off, which is refused before anything is read, and
 * once more when the entry turns out not to have been written. An entry that fails to be
 * written throws, so there is no answer then either.
 */
export async function readWithLedgerRecord<T>(options: {
  organizationId: number;
  /** Thrown when the ledger is off, before the read or when the entry was not written. */
  ledgerOff: () => Error;
  read: () => Promise<T>;
  /** The entry for what was read. Never put the content in it. */
  entry: (value: T) => Omit<AuditLedgerEntry, "organizationId">;
}): Promise<T> {
  const { organizationId, ledgerOff, read, entry } = options;
  if (!(await isAuditLedgerEnabled(organizationId))) throw ledgerOff();
  const value = await read();
  const recorded = await appendToAuditLedger({ ...entry(value), organizationId });
  if (!recorded) throw ledgerOff();
  return value;
}
