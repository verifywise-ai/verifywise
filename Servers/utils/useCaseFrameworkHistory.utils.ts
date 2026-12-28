import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import {
  formatFieldValue,
  getFieldLabel,
  recordMultipleFieldChanges,
} from "./changeHistory.base.utils";
import { outermostTransaction } from "./transaction.utils";

/**
 * Makes changes to one use case's frameworks run one after the other: locks
 * the use case's projects row until the transaction ends. Take it before
 * reading or writing its projects_frameworks rows, so each history entry starts
 * from the list the one before ended with, and a framework removed twice at
 * once is recorded once. Another organization's id locks nothing.
 *
 * The row, not an advisory lock: a template push and a workflow change lock it
 * first, and a second lock taken after it would be taken in the other order
 * here. NO KEY UPDATE lets rows that reference the use case be inserted.
 *
 * Attaching EU AI Act (organization) does not lock the organizational project.
 * It already holds the use case's row, and a statement that updates both
 * projects (removing their owner, saving a vendor linked to both) can lock
 * them in the other order and deadlock. The cost: two framework changes on the
 * organizational project at the same moment may each be recorded without the
 * other's change in its lists.
 */
export const lockUseCaseForFrameworkChange = async (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `SELECT id FROM projects
      WHERE id = :projectId AND organization_id = :organizationId
      FOR NO KEY UPDATE;`,
    { replacements: { projectId, organizationId }, type: QueryTypes.SELECT, transaction },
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
