import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import {
  formatFieldValue,
  getFieldLabel,
  recordMultipleFieldChanges,
} from "./changeHistory.base.utils";
import { outermostTransaction } from "./transaction.utils";

/**
 * Records frameworks added to and removed from a use case as one "Frameworks"
 * entry with the list before and after. Call it after the write, as the last
 * step: it reads the current list and works out the one before. A null actor
 * is the system. Errors propagate, so the change rolls back with its history.
 * Name only frameworks whose projects_frameworks row this transaction itself
 * inserted or deleted.
 *
 * Nothing is locked: two changes to one use case's frameworks at the same
 * moment may each be recorded without the other's change in its lists. The
 * frameworks themselves are right. A lock here deadlocks with the other paths
 * that write the use case and its framework rows (template push, control save).
 *
 * The ledger entry waits for the outermost transaction. A caller with a step
 * left that can fail inside a savepoint passes `deferLedger`, and registers
 * the append itself once nothing can fail.
 */
export const recordUseCaseFrameworksChanged = async (
  {
    projectId,
    added = [],
    removed = [],
    actorUserId,
    organizationId,
  }: {
    projectId: number;
    added?: number[];
    removed?: number[];
    actorUserId: number | null;
    organizationId: number;
  },
  transaction: Transaction,
  deferLedger?: (append: () => void) => void,
): Promise<void> => {
  if (added.length === 0 && removed.length === 0) return;

  const frameworks = await sequelize.query<{ id: number; name: string; attached: boolean }>(
    `SELECT f.id, f.name, pf.id IS NOT NULL AS attached
       FROM frameworks f
       LEFT JOIN projects_frameworks pf
         ON pf.framework_id = f.id
        AND pf.project_id = :projectId
        AND pf.organization_id = :organizationId
      WHERE pf.id IS NOT NULL OR f.id = ANY(ARRAY[:removed]::int[])
      ORDER BY f.id;`,
    {
      replacements: { projectId, organizationId, removed: removed.length > 0 ? removed : [null] },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  const after = frameworks.filter((framework) => framework.attached);
  const before = frameworks.filter(
    ({ id, attached }) => removed.includes(id) || (attached && !added.includes(id)),
  );

  await recordMultipleFieldChanges(
    "use_case",
    projectId,
    actorUserId,
    organizationId,
    [
      {
        fieldName: getFieldLabel("use_case", "framework"),
        oldValue: await formatFieldValue("use_case", "framework", before),
        newValue: await formatFieldValue("use_case", "framework", after),
      },
    ],
    outermostTransaction(transaction),
    actorUserId === null,
    deferLedger,
  );
};
