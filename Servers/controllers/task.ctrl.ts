import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  createNewTaskQuery,
  getTasksQuery,
  getTaskByIdQuery,
  updateTaskByIdQuery,
  deleteTaskByIdQuery,
  lockTaskStatusQuery,
  restoreTaskByIdQuery,
  hardDeleteTaskByIdQuery,
  bulkMarkTasksCompleteQuery,
  bulkSetTasksCategoriesQuery,
} from "../utils/task.utils";
import { parseBulkIds, assertOrgOwnsIds, withBulkTransaction } from "../utils/bulkAction.utils";
import { sequelize } from "../database/db";
import { QueryTypes } from "sequelize";
import { ITask } from "../domain.layer/interfaces/i.task";
import { TaskPriority } from "../domain.layer/enums/task-priority.enum";
import { TaskStatus } from "../domain.layer/enums/task-status.enum";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";
import {
  ValidationException,
  BusinessLogicException,
  ForbiddenException,
} from "../domain.layer/exceptions/custom.exception";
import {
  notifyTaskAssigned,
  notifyTaskUpdated,
  ITaskEntityLinkForEmail,
} from "../services/inAppNotification.service";
import {
  ArchivedIncidentLinkError,
  getTaskEntityLinksQuery,
  isValidEntityType,
  persistTaskEntityLinks,
} from "../utils/taskEntityLink.utils";
import { translateError } from "../utils/i18n.utils";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import {
  recordEntityCreation,
  trackEntityChanges,
  recordMultipleFieldChanges,
  recordEntityChange,
  recordEntityDeletion,
  recordEntityRestoration,
} from "../utils/changeHistory.base.utils";
import { captureWebhookEvents } from "../services/webhooks/captureWebhookEvents";
import { frontendBaseUrl } from "../utils/frontendUrl.utils";

export async function createTask(req: Request, res: Response): Promise<any> {
  logProcessing({
    description: "starting createTask",
    functionName: "createTask",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  const transaction = await sequelize.transaction();
  try {
    const { userId, role } = req;
    if (!userId || !role) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const {
      title,
      description,
      due_date,
      priority,
      status,
      categories,
      assignees,
      entity_links, // Entity links: persisted with the task and used for notifications
    } = req.body;

    // Create task with current user as creator
    const taskData: ITask = {
      title,
      description,
      creator_id: userId,
      organization_id: req.organizationId,
      due_date: due_date ? new Date(due_date) : undefined,
      priority: priority || TaskPriority.MEDIUM,
      status: status || TaskStatus.OPEN,
      categories: categories || [],
    };

    const task = await createNewTaskQuery(taskData, req.organizationId!, transaction, assignees);

    // Record creation in change history
    if (task.id && userId) {
      await recordEntityCreation(
        "task",
        task.id,
        userId,
        req.organizationId!,
        taskData,
        transaction,
      );
    }

    // Persist entity links atomically with the task, so linked policies and
    // other entities survive even if a client skips the follow-up
    // POST /tasks/:id/entities calls.
    if (task.id && Array.isArray(entity_links) && entity_links.length > 0) {
      await persistTaskEntityLinks(
        task.id,
        entity_links,
        { userId, role },
        req.organizationId!,
        transaction,
      );
    }

    await transaction.commit();

    // Add assignees to response (manually from dataValues)
    const taskAssignees = (task.dataValues as any)["assignees"] || [];
    const taskResponse = {
      ...task.toJSON(),
      assignees: taskAssignees,
    };

    await logSuccess({
      eventType: "Create",
      description: `Created new task: ${title}`,
      functionName: "createTask",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    // Send notifications to assigned users (async, don't block response)
    if (taskAssignees.length > 0) {
      (async () => {
        try {
          // Get creator name
          const creatorResult = await sequelize.query<{ name: string; surname: string }>(
            `SELECT name, surname FROM users WHERE id = :userId`,
            { replacements: { userId }, type: QueryTypes.SELECT },
          );
          const creator = creatorResult[0];
          const creatorName = creator ? `${creator.name} ${creator.surname}`.trim() : "Someone";

          // Get base URL from env or default
          const baseUrl = frontendBaseUrl();

          // Use entity links from request body if provided (frontend knows the current state)
          let entityLinksForEmail: ITaskEntityLinkForEmail[] = [];
          if (entity_links && Array.isArray(entity_links) && entity_links.length > 0) {
            entityLinksForEmail = entity_links.map((link: any) => ({
              entity_id: link.entity_id,
              entity_type: link.entity_type,
              entity_name: link.entity_name || `${link.entity_type} #${link.entity_id}`,
            }));
          }

          // Notify each assignee
          for (const assigneeId of taskAssignees) {
            await notifyTaskAssigned(
              req.organizationId!,
              assigneeId,
              {
                id: task.id!,
                title: task.title,
                description: task.description || undefined,
                priority: task.priority || TaskPriority.MEDIUM,
                due_date: task.due_date?.toISOString(),
                entity_links: entityLinksForEmail,
              },
              creatorName,
              baseUrl,
            );
          }
        } catch (notifyError) {
          await logFailure({
            eventType: "Create",
            description: `Failed to send task assignment notifications: ${notifyError}`,
            functionName: "createTask",
            fileName: "task.ctrl.ts",
            error: notifyError as Error,
            userId: req.userId!,
            organizationId: req.organizationId!,
          });
        }
      })();
    }

    return res.status(201).json(STATUS_CODE[201](taskResponse));
  } catch (error) {
    await transaction.rollback();

    // A new link to an archived incident fails the whole save.
    if (error instanceof ArchivedIncidentLinkError) {
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("Restore this incident before linking it to a task.")));
    }

    if (error instanceof ValidationException) {
      await logFailure({
        eventType: "Create",
        description: `Validation failed: ${error.message}`,
        functionName: "createTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      await logFailure({
        eventType: "Create",
        description: `Business logic error: ${error.message}`,
        functionName: "createTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    await logFailure({
      eventType: "Create",
      description: "Failed to create task",
      functionName: "createTask",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getAllTasks(req: Request, res: Response): Promise<any> {
  logProcessing({
    description: "starting getAllTasks",
    functionName: "getAllTasks",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const { userId, role } = req;
    if (!userId || !role) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // Extract query parameters for filters, sorting, and pagination
    const {
      status,
      priority,
      due_date_start,
      due_date_end,
      category,
      assignee,
      search,
      include_archived,
      sort_by = "created_at",
      sort_order = "DESC",
    } = req.query;

    // Parse filters
    const filters: any = {};
    if (status) filters.status = Array.isArray(status) ? status : [status];
    if (priority) filters.priority = Array.isArray(priority) ? priority : [priority];
    if (due_date_start) filters.due_date_start = due_date_start as string;
    if (due_date_end) filters.due_date_end = due_date_end as string;
    if (category) filters.category = Array.isArray(category) ? category : [category];
    if (assignee)
      filters.assignee = Array.isArray(assignee) ? assignee.map(Number) : [Number(assignee)];
    if (search) filters.search = search as string;
    if (include_archived) filters.include_archived = include_archived === "true";
    filters.organization_id = Number(req.organizationId);

    // Parse sorting
    const sort = {
      sort_by: sort_by as "due_date" | "priority" | "created_at",
      sort_order: sort_order as "ASC" | "DESC",
    };

    // No limit/offset is passed: the query returns every task matching the
    // filters that this user may see in this organization. The /tasks page
    // and the sidebar's open-task count rely on that (they send page and
    // page_size, but filter and paginate client-side), so page and page_size
    // are ignored and the response is always one page holding every match.
    const tasks = await getTasksQuery({ userId, role }, req.organizationId!, filters, sort);

    const totalTasks = tasks.length;
    const pagination = {
      page: 1,
      pageSize: totalTasks,
      total: totalTasks,
      totalPages: totalTasks > 0 ? 1 : 0,
      hasNext: false,
      hasPrev: false,
    };

    // Add assignees and entity_links to each task response (manually from dataValues)
    const tasksWithAssignees = tasks.map((task) => ({
      ...task.toJSON(),
      assignees: (task.dataValues as any)["assignees"] || [],
      entity_links: (task.dataValues as any)["entity_links"] || [],
    }));

    await logSuccess({
      eventType: "Read",
      description: "Retrieved tasks list",
      functionName: "getAllTasks",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(200).json(
      STATUS_CODE[200]({
        tasks: tasksWithAssignees,
        pagination,
      }),
    );
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve tasks",
      functionName: "getAllTasks",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * GET /api/v1/tasks/linked/:entityType/:entityId
 * The tasks linked to one entity (task_entity_links) that the user can see,
 * archived tasks left out: the same visibility as GET /tasks.
 */
export async function getTasksLinkedToEntity(req: Request, res: Response): Promise<Response> {
  logProcessing({
    description: "starting getTasksLinkedToEntity",
    functionName: "getTasksLinkedToEntity",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const { userId, role } = req;
    if (!userId || !role) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const entityType = String(req.params.entityType ?? "");
    const rawEntityId = String(req.params.entityId ?? "");
    const entityId = Number(rawEntityId);
    if (
      !isValidEntityType(entityType) ||
      !/^[1-9]\d*$/.test(rawEntityId) ||
      !Number.isSafeInteger(entityId)
    ) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid entity type or ID")));
    }

    const tasks = await getTasksQuery({ userId, role }, req.organizationId!, {
      organization_id: Number(req.organizationId),
      linked_entity: { entity_type: entityType, entity_id: entityId },
    });

    await logSuccess({
      eventType: "Read",
      description: `Retrieved tasks linked to ${entityType} ${entityId}`,
      functionName: "getTasksLinkedToEntity",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(200).json(
      STATUS_CODE[200](
        tasks.map((task) => {
          const values = task.dataValues as unknown as Record<string, unknown>;
          return {
            ...task.toJSON(),
            assignees: values["assignees"] || [],
            entity_links: values["entity_links"] || [],
          };
        }),
      ),
    );
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve linked tasks",
      functionName: "getTasksLinkedToEntity",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getTaskById(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting getTaskById for ID ${taskId}`,
    functionName: "getTaskById",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const { userId, role } = req;
    if (!userId || !role) {
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const task = await getTaskByIdQuery(taskId, { userId, role }, req.organizationId!);

    if (task) {
      // Add assignees and entity_links to response (manually from dataValues)
      const taskResponse = {
        ...task.toJSON(),
        assignees: (task.dataValues as any)["assignees"] || [],
        entity_links: (task.dataValues as any)["entity_links"] || [],
      };

      await logSuccess({
        eventType: "Read",
        description: `Retrieved task ID ${taskId}`,
        functionName: "getTaskById",
        fileName: "task.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res.status(200).json(STATUS_CODE[200](taskResponse));
    }

    await logSuccess({
      eventType: "Read",
      description: `Task not found: ID ${taskId}`,
      functionName: "getTaskById",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve task by ID",
      functionName: "getTaskById",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function updateTask(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  // Get existing task and assignees for comparison after update
  let existingAssignees: number[] = [];
  let existingTaskData: any = null;
  try {
    const existingTask = await getTaskByIdQuery(
      taskId,
      { userId: req.userId!, role: req.role! },
      req.organizationId!,
    );
    if (existingTask) {
      existingAssignees = (existingTask.dataValues as any)["assignees"] || [];
      existingTaskData = existingTask.toJSON();
    }
  } catch (error) {
    // Continue without existing data if query fails
  }

  logProcessing({
    description: `starting updateTask for ID ${taskId}`,
    functionName: "updateTask",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  const transaction = await sequelize.transaction();
  try {
    const { userId, role } = req;
    if (!userId || !role) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const updateData: Partial<ITask> = {};
    const {
      title,
      description,
      due_date,
      priority,
      status,
      categories,
      assignees,
      entity_links, // Entity links: persisted with the task and used for notifications
    } = req.body;

    // Only include fields that are being updated
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (due_date !== undefined) updateData.due_date = due_date ? new Date(due_date) : undefined;
    if (priority !== undefined) updateData.priority = priority;
    if (status !== undefined) updateData.status = status;
    if (categories !== undefined) updateData.categories = categories;

    // Read-only roles may be assigned a task and edit its text, so the route has
    // no task.edit check; the permission only decides who may change assignees.
    const hasTaskEditPermission =
      assignees !== undefined && (await requestHasPermission(req, "task.edit"));

    const updatedTask = await updateTaskByIdQuery(
      {
        id: taskId,
        task: updateData,
        userId,
        role,
        hasTaskEditPermission,
        transaction,
      },
      req.organizationId!,
      assignees, // Pass assignees to the function
    );

    // Record changes in change history
    if (existingTaskData && userId) {
      const changes = await trackEntityChanges("task", existingTaskData, updateData);
      if (changes.length > 0) {
        await recordMultipleFieldChanges(
          "task",
          taskId,
          userId,
          req.organizationId!,
          changes,
          transaction,
        );
      }
    }
    // Setting Deleted is deleting. The history stays that of an update; the event
    // replaces the task.updated which that history has just stored.
    if (updateData.status === TaskStatus.DELETED) {
      await captureWebhookEvents(
        {
          entityType: "task",
          action: "deleted",
          changes: [{ recordId: taskId }],
          actor: { userId, system: false },
          organizationId: req.organizationId!,
        },
        transaction,
      );
    }

    // Persist any new entity links atomically with the task update (additive
    // only — removals continue to go through DELETE /tasks/:id/entities/:linkId).
    if (updatedTask.id && Array.isArray(entity_links) && entity_links.length > 0) {
      await persistTaskEntityLinks(
        updatedTask.id,
        entity_links,
        { userId, role },
        req.organizationId!,
        transaction,
      );
    }

    await transaction.commit();

    await logSuccess({
      eventType: "Update",
      description: `Updated task ID ${taskId}`,
      functionName: "updateTask",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    // Add assignees to response (manually from dataValues)
    const newAssignees = (updatedTask.dataValues as any)["assignees"] || [];
    const taskResponse = {
      ...updatedTask.toJSON(),
      assignees: newAssignees,
    };

    // Send notifications (async, don't block response)
    (async () => {
      try {
        // Get updater name
        const updaterResult = await sequelize.query<{ name: string; surname: string }>(
          `SELECT name, surname FROM users WHERE id = :userId`,
          { replacements: { userId }, type: QueryTypes.SELECT },
        );
        const updater = updaterResult[0];
        const updaterName = updater ? `${updater.name} ${updater.surname}`.trim() : "Someone";

        // Get base URL from env or default
        const baseUrl = frontendBaseUrl();

        // Use entity links from request body if provided (for immediate notification),
        // otherwise fall back to fetching from DB
        let entityLinksForEmail: ITaskEntityLinkForEmail[] = [];
        if (entity_links && Array.isArray(entity_links) && entity_links.length > 0) {
          // Use passed entity links (frontend knows the current state)
          entityLinksForEmail = entity_links.map((link: any) => ({
            entity_id: link.entity_id,
            entity_type: link.entity_type,
            entity_name: link.entity_name || `${link.entity_type} #${link.entity_id}`,
          }));
        } else {
          // Fall back to fetching from DB (for backwards compatibility)
          const dbEntityLinks = await getTaskEntityLinksQuery(updatedTask.id!, req.organizationId!);
          entityLinksForEmail = dbEntityLinks.map((link) => ({
            entity_id: link.entity_id,
            entity_type: link.entity_type,
            entity_name: link.entity_name || `${link.entity_type} #${link.entity_id}`,
          }));
        }

        // Determine newly assigned vs existing assignees
        // Ensure both arrays contain numbers for proper comparison
        const newAssigneesNumeric = newAssignees.map((id: any) => Number(id));
        const existingAssigneesNumeric = existingAssignees.map((id: any) => Number(id));

        const newlyAssigned = newAssigneesNumeric.filter(
          (id: number) => !existingAssigneesNumeric.includes(id),
        );
        const existingAssigneesStillAssigned = newAssigneesNumeric.filter((id: number) =>
          existingAssigneesNumeric.includes(id),
        );

        // Notify newly assigned users with TASK_ASSIGNED email
        for (const assigneeId of newlyAssigned) {
          await notifyTaskAssigned(
            req.organizationId!,
            assigneeId,
            {
              id: updatedTask.id!,
              title: updatedTask.title,
              description: updatedTask.description || undefined,
              priority: updatedTask.priority || TaskPriority.MEDIUM,
              due_date: updatedTask.due_date?.toISOString(),
              entity_links: entityLinksForEmail,
            },
            updaterName,
            baseUrl,
          );
        }

        // Notify existing assignees with TASK_UPDATED email
        for (const assigneeId of existingAssigneesStillAssigned) {
          await notifyTaskUpdated(
            req.organizationId!,
            assigneeId,
            {
              id: updatedTask.id!,
              title: updatedTask.title,
              description: updatedTask.description || undefined,
              priority: updatedTask.priority || TaskPriority.MEDIUM,
              status: updatedTask.status || TaskStatus.OPEN,
              due_date: updatedTask.due_date?.toISOString(),
              entity_links: entityLinksForEmail,
            },
            updaterName,
            baseUrl,
          );
        }
      } catch (notifyError) {
        await logFailure({
          eventType: "Update",
          description: `Failed to send task notifications: ${notifyError}`,
          functionName: "updateTaskById",
          fileName: "task.ctrl.ts",
          error: notifyError as Error,
          userId: req.userId!,
          organizationId: req.organizationId!,
        });
      }
    })();

    return res.status(200).json(STATUS_CODE[200](taskResponse));
  } catch (error) {
    await transaction.rollback();

    // A new link to an archived incident fails the whole save.
    if (error instanceof ArchivedIncidentLinkError) {
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("Restore this incident before linking it to a task.")));
    }

    if (error instanceof ValidationException) {
      await logFailure({
        eventType: "Update",
        description: `Validation failed: ${error.message}`,
        functionName: "updateTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof ForbiddenException) {
      await logFailure({
        eventType: "Update",
        description: `Permission denied: ${error.message}`,
        functionName: "updateTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      await logFailure({
        eventType: "Update",
        description: `Business logic error: ${error.message}`,
        functionName: "updateTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    await logFailure({
      eventType: "Update",
      description: "Failed to update task",
      functionName: "updateTask",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    const statusCode = (error as Error).message.includes("not found")
      ? 404
      : (error as Error).message.includes("Only")
        ? 403
        : 500;

    return res.status(statusCode).json(STATUS_CODE[statusCode]((error as Error).message));
  }
}

export async function deleteTask(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting deleteTask for ID ${taskId}`,
    functionName: "deleteTask",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  const transaction = await sequelize.transaction();
  try {
    const { userId, role } = req;
    if (!userId || !role) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    const statusBefore = await lockTaskStatusQuery(taskId, req.organizationId!, transaction);
    const deleted = await deleteTaskByIdQuery({
      id: taskId,
      userId,
      role,
      transaction,
      organizationId: req.organizationId!,
    });

    // Deleting an already deleted task succeeds, but changes nothing.
    if (deleted && statusBefore !== TaskStatus.DELETED) {
      await recordEntityDeletion("task", taskId, userId, req.organizationId!, transaction);
    }

    await transaction.commit();

    if (deleted) {
      await logSuccess({
        eventType: "Delete",
        description: `Deleted task ID ${taskId}`,
        functionName: "deleteTask",
        fileName: "task.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res
        .status(200)
        .json(STATUS_CODE[200]({ message: req.t!("Task deleted successfully") }));
    }

    await logSuccess({
      eventType: "Delete",
      description: `Task not found for deletion: ID ${taskId}`,
      functionName: "deleteTask",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await transaction.rollback();

    await logFailure({
      eventType: "Delete",
      description: "Failed to delete task",
      functionName: "deleteTask",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    const statusCode = (error as Error).message.includes("not found")
      ? 404
      : (error as Error).message.includes("Only")
        ? 403
        : 500;

    return res.status(statusCode).json(STATUS_CODE[statusCode]((error as Error).message));
  }
}

export async function restoreTask(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting restoreTask for ID ${taskId}`,
    functionName: "restoreTask",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  const transaction = await sequelize.transaction();
  try {
    const { userId, role } = req;
    if (!userId || !role) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // Of two simultaneous requests, the second waits here and finds the task restored.
    await lockTaskStatusQuery(taskId, req.organizationId!, transaction);
    const restoredTask = await restoreTaskByIdQuery({
      id: taskId,
      userId,
      role,
      transaction,
      organizationId: req.organizationId!,
    });

    if (restoredTask) {
      await recordEntityRestoration("task", taskId, userId, req.organizationId!, transaction);
    }

    await transaction.commit();

    if (restoredTask) {
      await logSuccess({
        eventType: "Update",
        description: `Restored task ID ${taskId}`,
        functionName: "restoreTask",
        fileName: "task.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      // Add assignees to response
      const taskResponse = {
        ...restoredTask,
        assignees: (restoredTask as any)["assignees"] || [],
      };

      return res.status(200).json(STATUS_CODE[200](taskResponse));
    }

    await logSuccess({
      eventType: "Update",
      description: `Task not found for restoration: ID ${taskId}`,
      functionName: "restoreTask",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await transaction.rollback();

    if (error instanceof ValidationException) {
      await logFailure({
        eventType: "Update",
        description: `Validation failed: ${error.message}`,
        functionName: "restoreTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      await logFailure({
        eventType: "Update",
        description: `Business logic error: ${error.message}`,
        functionName: "restoreTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    if (error instanceof ForbiddenException) {
      await logFailure({
        eventType: "Update",
        description: `Forbidden: ${error.message}`,
        functionName: "restoreTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    await logFailure({
      eventType: "Update",
      description: "Failed to restore task",
      functionName: "restoreTask",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    const statusCode = (error as Error).message.includes("not found")
      ? 404
      : (error as Error).message.includes("Only")
        ? 403
        : 500;

    return res.status(statusCode).json(STATUS_CODE[statusCode]((error as Error).message));
  }
}

export async function hardDeleteTask(req: Request, res: Response): Promise<any> {
  const taskId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting hardDeleteTask for ID ${taskId}`,
    functionName: "hardDeleteTask",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  const transaction = await sequelize.transaction();
  try {
    const { userId, role } = req;
    if (!userId || !role) {
      await transaction.rollback();
      return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    }

    // Of two simultaneous requests, the second waits here and finds no task.
    const statusBefore = await lockTaskStatusQuery(taskId, req.organizationId!, transaction);
    const deleted = await hardDeleteTaskByIdQuery({
      id: taskId,
      userId,
      role,
      transaction,
      organizationId: req.organizationId!,
    });

    if (deleted) {
      // Worded differently from recordEntityDeletion, which records an archive.
      await recordEntityChange(
        "task",
        taskId,
        "deleted",
        userId,
        req.organizationId!,
        "Task",
        "",
        "Permanently deleted",
        transaction,
        false,
        undefined,
        // Archiving it already sent the deletion.
        new Set(statusBefore === TaskStatus.DELETED ? [taskId] : []),
      );
    }

    await transaction.commit();

    if (deleted) {
      await logSuccess({
        eventType: "Delete",
        description: `Permanently deleted task ID ${taskId}`,
        functionName: "hardDeleteTask",
        fileName: "task.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res
        .status(200)
        .json(STATUS_CODE[200]({ message: req.t!("Task permanently deleted") }));
    }

    await logSuccess({
      eventType: "Delete",
      description: `Task not found for permanent deletion: ID ${taskId}`,
      functionName: "hardDeleteTask",
      fileName: "task.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await transaction.rollback();

    if (error instanceof ValidationException) {
      await logFailure({
        eventType: "Delete",
        description: `Validation failed: ${error.message}`,
        functionName: "hardDeleteTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }

    if (error instanceof BusinessLogicException) {
      await logFailure({
        eventType: "Delete",
        description: `Business logic error: ${error.message}`,
        functionName: "hardDeleteTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    if (error instanceof ForbiddenException) {
      await logFailure({
        eventType: "Delete",
        description: `Forbidden: ${error.message}`,
        functionName: "hardDeleteTask",
        fileName: "task.ctrl.ts",
        error: error as Error,
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](translateError(req, error)));
    }

    await logFailure({
      eventType: "Delete",
      description: "Failed to permanently delete task",
      functionName: "hardDeleteTask",
      fileName: "task.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    const statusCode = (error as Error).message.includes("not found")
      ? 404
      : (error as Error).message.includes("Only")
        ? 403
        : 500;

    return res.status(statusCode).json(STATUS_CODE[statusCode]((error as Error).message));
  }
}

type BulkTaskAction = "mark_complete" | "set_categories";

const MAX_TASK_CATEGORIES = 10;
const MAX_TASK_CATEGORY_LENGTH = 50;

function validateBulkCategories(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new ValidationException("categories must be an array", "categories", input);
  }
  if (input.length > MAX_TASK_CATEGORIES) {
    throw new ValidationException(
      `Maximum ${MAX_TASK_CATEGORIES} categories allowed`,
      "categories",
      input.length,
    );
  }
  for (const value of input) {
    if (typeof value !== "string" || value.length < 1 || value.length > MAX_TASK_CATEGORY_LENGTH) {
      throw new ValidationException(
        `Each category must be a string between 1 and ${MAX_TASK_CATEGORY_LENGTH} characters`,
        "categories",
        value,
      );
    }
  }
  return input as string[];
}

/**
 * PATCH /api/tasks/bulk
 *
 * Body: { ids: number[], action: 'mark_complete' | 'set_categories', categories?: string[] }
 *
 * Tenant-scoped bulk update of tasks. Authorized for Admin and Editor roles.
 */
export async function bulkUpdateTasks(req: Request, res: Response): Promise<any> {
  logProcessing({
    description: "starting bulkUpdateTasks",
    functionName: "bulkUpdateTasks",
    fileName: "task.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const ids = parseBulkIds(req.body?.ids);
    const action = req.body?.action as BulkTaskAction;

    if (action !== "mark_complete" && action !== "set_categories") {
      throw new ValidationException(
        "action must be 'mark_complete' or 'set_categories'",
        "action",
        req.body?.action,
      );
    }

    let categories: string[] | undefined;
    if (action === "set_categories") {
      categories = validateBulkCategories(req.body?.categories);
    }

    await withBulkTransaction(
      {
        audit: {
          action,
          ids,
          fileName: "task.ctrl.ts",
          functionName: "bulkUpdateTasks",
          userId: req.userId!,
          organizationId: req.organizationId!,
        },
      },
      async (transaction) => {
        await assertOrgOwnsIds({
          table: "tasks",
          ids,
          organizationId: req.organizationId!,
          transaction,
        });

        if (action === "mark_complete") {
          await bulkMarkTasksCompleteQuery(req.organizationId!, ids, req.userId!, transaction);
        } else {
          await bulkSetTasksCategoriesQuery(
            req.organizationId!,
            ids,
            categories!,
            req.userId!,
            transaction,
          );
        }
      },
    );

    return res.status(200).json(STATUS_CODE[200]({ updated: ids.length, action }));
  } catch (error) {
    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](error.message));
    }
    if (error instanceof ForbiddenException) {
      return res.status(403).json(STATUS_CODE[403](error.message));
    }
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}
