import { Request, Response } from "express";
import { getEntityChangeHistory } from "../utils/changeHistory.base.utils";
import { isTaskVisibleQuery } from "../utils/task.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";

/**
 * Get change history for a specific task with pagination support
 */
export async function getTaskChangeHistoryById(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  if (isNaN(taskId) || taskId <= 0) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid task ID")));
  }

  const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 500);
  const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);

  logProcessing({
    description: `fetching change history for task id: ${taskId} (limit: ${limit}, offset: ${offset})`,
    functionName: "getTaskChangeHistoryById",
    fileName: "taskChangeHistory.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    // A task the viewer cannot see answers like a missing one: no history.
    const visible = await isTaskVisibleQuery(
      taskId,
      { userId: req.userId!, role: req.role! },
      req.organizationId!,
    );
    const result = visible
      ? await getEntityChangeHistory("task", taskId, req.organizationId!, limit, offset)
      : { data: [], hasMore: false, total: 0 };

    await logSuccess({
      eventType: "Read",
      description: `change history retrieved for task id: ${taskId} (${result.data.length} entries, hasMore: ${result.hasMore})`,
      functionName: "getTaskChangeHistoryById",
      fileName: "taskChangeHistory.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "failed to retrieve change history",
      functionName: "getTaskChangeHistoryById",
      fileName: "taskChangeHistory.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to retrieve change history")));
  }
}
