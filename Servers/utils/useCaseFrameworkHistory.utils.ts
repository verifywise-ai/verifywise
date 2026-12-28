import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import {
  formatFieldValue,
  getFieldLabel,
  recordMultipleFieldChanges,
} from "./changeHistory.base.utils";
import { outermostTransaction } from "./transaction.utils";

/**
 * Makes changes to one use case's frameworks run one after the other: held
 * until the transaction ends. Take it before reading or writing the use case's
 * projects_frameworks rows, so each history entry starts from the list the one
 * before ended with, and a framework removed twice at once is recorded once.
 */
export const lockUseCaseFrameworks = async (
  projectId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `SELECT pg_advisory_xact_lock(hashtext('use_case_frameworks'), :projectId);`,
    { replacements: { projectId }, transaction },
  );
};

/**
 * Records frameworks added to and removed from a use case as one "Frameworks"
 * entry with the list before and after. Call it after the write, as the last
 * step: it reads the current list and works out the one before. A null actor
 * is the system. Errors propagate, so the change rolls back with its history.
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
