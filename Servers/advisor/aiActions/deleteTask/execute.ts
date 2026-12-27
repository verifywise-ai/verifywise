/**
 * Post-approval executor for `agent_delete_task`.
 * Soft delete — sets status to "Deleted" via deleteTaskByIdQuery.
 */

import { TaskStatus } from "../../../domain.layer/enums/task-status.enum";
import { recordEntityDeletion } from "../../../utils/changeHistory.base.utils";
import { deleteTaskByIdQuery, lockTaskStatusQuery } from "../../../utils/task.utils";
import type { AiActionExecuteContext, AiActionExecuteResult } from "../types";
import type { AgentDeleteTaskInput } from "./schema";

export async function executeDeleteTask(
  ctx: AiActionExecuteContext<AgentDeleteTaskInput>,
): Promise<AiActionExecuteResult> {
  const input = ctx.inputParams;

  const statusBefore = await lockTaskStatusQuery(
    input.task_id,
    ctx.organizationId,
    ctx.transaction,
  );

  const success = await deleteTaskByIdQuery({
    id: input.task_id,
    userId: ctx.requesterId,
    role: "Admin",
    transaction: ctx.transaction,
    organizationId: ctx.organizationId,
  });

  if (!success) {
    throw new Error(
      `Task #${input.task_id} could not be deleted — it may already be deleted or not found.`,
    );
  }

  // Deleting an already deleted task succeeds, but changes nothing.
  if (statusBefore !== TaskStatus.DELETED) {
    await recordEntityDeletion(
      "task",
      input.task_id,
      ctx.requesterId,
      ctx.organizationId,
      ctx.transaction,
    );
  }

  return { entityId: input.task_id };
}
