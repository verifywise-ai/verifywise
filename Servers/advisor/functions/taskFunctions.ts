import { TaskStatus } from "../../domain.layer/enums/task-status.enum";
import { TaskPriority } from "../../domain.layer/enums/task-priority.enum";
import { TasksModel } from "../../domain.layer/models/tasks/tasks.model";
import { sequelize } from "../../database/db";
import { QueryTypes, type Transaction } from "sequelize";
import logger from "../../utils/logger/fileLogger";

export interface FetchTasksParams {
  status?: "Open" | "In Progress" | "Completed";
  priority?: "Low" | "Medium" | "High";
  category?: string;
  overdue_only?: boolean;
  limit?: number;
}

interface TaskWithAssignees extends TasksModel {
  assignees?: number[];
  assignee_names?: string[];
  creator_name?: string;
}

const getAllTasksQuery = async (organizationId: number): Promise<TaskWithAssignees[]> => {
  try {
    const tasks = await sequelize.query(
      `SELECT t.*,
        COALESCE(
          (SELECT json_agg(ta.user_id) FROM task_assignees ta WHERE ta.task_id = t.id AND ta.organization_id = :organizationId),
          '[]'::json
        ) as assignees
       FROM tasks t
       WHERE t.organization_id = :organizationId AND t.status != :deletedStatus
       ORDER BY t.created_at DESC`,
      {
        replacements: { organizationId, deletedStatus: TaskStatus.DELETED },
        type: QueryTypes.SELECT,
      },
    );
    return tasks as TaskWithAssignees[];
  } catch (error) {
    logger.error("Error fetching all tasks:", error);
    throw new Error(
      `Failed to fetch tasks: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const fetchTasks = async (
  params: FetchTasksParams,
  organizationId: number,
): Promise<Partial<TaskWithAssignees>[]> => {
  let tasks: TaskWithAssignees[] = [];

  try {
    tasks = await getAllTasksQuery(organizationId);

    // Apply filters
    if (params.status) {
      tasks = tasks.filter((t) => t.status === params.status);
    }
    if (params.priority) {
      tasks = tasks.filter((t) => t.priority === params.priority);
    }
    if (params.category) {
      tasks = tasks.filter((t) => {
        const categories = t.categories || [];
        return categories.some((cat: string) =>
          cat.toLowerCase().includes(params.category!.toLowerCase()),
        );
      });
    }
    if (params.overdue_only) {
      const now = new Date();
      tasks = tasks.filter((t) => {
        if (!t.due_date) return false;
        const dueDate = new Date(t.due_date);
        return dueDate < now && t.status !== TaskStatus.COMPLETED;
      });
    }

    // Limit results
    if (params.limit && params.limit > 0) {
      tasks = tasks.slice(0, params.limit);
    }

    // Return lightweight projections — exclude verbose description
    return tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      due_date: t.due_date,
      categories: t.categories,
      assignees: t.assignees,
      creator_name: t.creator_name,
      created_at: t.created_at,
    }));
  } catch (error) {
    logger.error("Error fetching tasks:", error);
    throw new Error(
      `Failed to fetch tasks: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface TaskAnalytics {
  statusDistribution: {
    [status: string]: number;
  };
  priorityDistribution: {
    [priority: string]: number;
  };
  categoryDistribution: Array<{
    category: string;
    count: number;
    percentage: number;
  }>;
  assigneeWorkload: Array<{
    assigneeId: number;
    count: number;
    openCount: number;
    overdueCount: number;
  }>;
  overdueAnalysis: {
    totalOverdue: number;
    overdueByPriority: {
      High: number;
      Medium: number;
      Low: number;
    };
    oldestOverdueDays: number;
  };
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
}

const getTaskAnalytics = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<TaskAnalytics> => {
  try {
    const tasks = await getAllTasksQuery(organizationId);
    const totalTasks = tasks.length;
    const now = new Date();

    // 1. Status Distribution
    const statusDistribution: { [status: string]: number } = {};
    Object.values(TaskStatus)
      .filter((s) => s !== TaskStatus.DELETED)
      .forEach((status) => {
        statusDistribution[status] = 0;
      });

    tasks.forEach((task) => {
      if (task.status && task.status !== TaskStatus.DELETED) {
        statusDistribution[task.status] = (statusDistribution[task.status] || 0) + 1;
      }
    });

    // 2. Priority Distribution
    const priorityDistribution: { [priority: string]: number } = {};
    Object.values(TaskPriority).forEach((priority) => {
      priorityDistribution[priority] = 0;
    });

    tasks.forEach((task) => {
      if (task.priority) {
        priorityDistribution[task.priority] = (priorityDistribution[task.priority] || 0) + 1;
      }
    });

    // 3. Category Distribution
    const categoryMap = new Map<string, number>();
    tasks.forEach((task) => {
      if (task.categories && Array.isArray(task.categories)) {
        task.categories.forEach((category: string) => {
          categoryMap.set(category, (categoryMap.get(category) || 0) + 1);
        });
      }
    });

    const categoryDistribution = Array.from(categoryMap.entries())
      .map(([category, count]) => ({
        category,
        count,
        percentage: totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    // 4. Assignee Workload
    const assigneeMap = new Map<
      number,
      { count: number; openCount: number; overdueCount: number }
    >();
    tasks.forEach((task) => {
      const assignees = task.assignees || [];
      assignees.forEach((assigneeId: number) => {
        const existing = assigneeMap.get(assigneeId) || {
          count: 0,
          openCount: 0,
          overdueCount: 0,
        };
        existing.count++;
        if (task.status === TaskStatus.OPEN || task.status === TaskStatus.IN_PROGRESS) {
          existing.openCount++;
        }
        if (
          task.due_date &&
          new Date(task.due_date) < now &&
          task.status !== TaskStatus.COMPLETED
        ) {
          existing.overdueCount++;
        }
        assigneeMap.set(assigneeId, existing);
      });
    });

    const assigneeWorkload = Array.from(assigneeMap.entries())
      .map(([assigneeId, data]) => ({
        assigneeId,
        count: data.count,
        openCount: data.openCount,
        overdueCount: data.overdueCount,
      }))
      .sort((a, b) => b.count - a.count);

    // 5. Overdue Analysis
    const overdueTasks = tasks.filter((task) => {
      if (!task.due_date) return false;
      const dueDate = new Date(task.due_date);
      return dueDate < now && task.status !== TaskStatus.COMPLETED;
    });

    const overdueByPriority = {
      High: overdueTasks.filter((t) => t.priority === TaskPriority.HIGH).length,
      Medium: overdueTasks.filter((t) => t.priority === TaskPriority.MEDIUM).length,
      Low: overdueTasks.filter((t) => t.priority === TaskPriority.LOW).length,
    };

    let oldestOverdueDays = 0;
    overdueTasks.forEach((task) => {
      if (task.due_date) {
        const dueDate = new Date(task.due_date);
        const daysDiff = Math.floor((now.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysDiff > oldestOverdueDays) {
          oldestOverdueDays = daysDiff;
        }
      }
    });

    const completedTasks = tasks.filter((t) => t.status === TaskStatus.COMPLETED).length;
    const activeTasks = tasks.filter(
      (t) => t.status === TaskStatus.OPEN || t.status === TaskStatus.IN_PROGRESS,
    ).length;

    return {
      statusDistribution,
      priorityDistribution,
      categoryDistribution,
      assigneeWorkload,
      overdueAnalysis: {
        totalOverdue: overdueTasks.length,
        overdueByPriority,
        oldestOverdueDays,
      },
      totalTasks,
      completedTasks,
      activeTasks,
    };
  } catch (error) {
    logger.error("Error getting task analytics:", error);
    throw new Error(
      `Failed to get task analytics: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface TaskExecutiveSummary {
  totalTasks: number;
  openTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  overdueTasks: number;
  highPriorityTasks: number;
  mediumPriorityTasks: number;
  lowPriorityTasks: number;
  tasksNeedingAttention: Array<{
    id: number;
    title: string;
    priority: string;
    status: string;
    due_date: Date | string | null;
    daysOverdue: number;
  }>;
  topCategories: Array<{
    category: string;
    count: number;
  }>;
  completionProgress: {
    completed: number;
    total: number;
    percentage: number;
  };
  recentTasks: Array<{
    id: number;
    title: string;
    priority: string;
    status: string;
    created_at: Date | string;
  }>;
}

const getTaskExecutiveSummary = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<TaskExecutiveSummary> => {
  try {
    const tasks = await getAllTasksQuery(organizationId);
    const totalTasks = tasks.length;
    const now = new Date();

    // Count by status
    const openTasks = tasks.filter((t) => t.status === TaskStatus.OPEN).length;
    const inProgressTasks = tasks.filter((t) => t.status === TaskStatus.IN_PROGRESS).length;
    const completedTasks = tasks.filter((t) => t.status === TaskStatus.COMPLETED).length;

    // Count overdue
    const overdueTasks = tasks.filter((t) => {
      if (!t.due_date) return false;
      const dueDate = new Date(t.due_date);
      return dueDate < now && t.status !== TaskStatus.COMPLETED;
    }).length;

    // Count by priority
    const highPriorityTasks = tasks.filter((t) => t.priority === TaskPriority.HIGH).length;
    const mediumPriorityTasks = tasks.filter((t) => t.priority === TaskPriority.MEDIUM).length;
    const lowPriorityTasks = tasks.filter((t) => t.priority === TaskPriority.LOW).length;

    // Tasks needing attention (overdue or high priority and not completed)
    const tasksNeedingAttention = tasks
      .filter((t) => {
        const isOverdue =
          t.due_date && new Date(t.due_date) < now && t.status !== TaskStatus.COMPLETED;
        const isHighPriorityActive =
          t.priority === TaskPriority.HIGH && t.status !== TaskStatus.COMPLETED;
        return isOverdue || isHighPriorityActive;
      })
      .map((t) => {
        let daysOverdue = 0;
        if (t.due_date && new Date(t.due_date) < now && t.status !== TaskStatus.COMPLETED) {
          daysOverdue = Math.floor(
            (now.getTime() - new Date(t.due_date).getTime()) / (1000 * 60 * 60 * 24),
          );
        }
        return {
          id: t.id || 0,
          title: t.title,
          priority: t.priority,
          status: t.status,
          due_date: t.due_date || null,
          daysOverdue,
        };
      })
      .sort((a, b) => b.daysOverdue - a.daysOverdue)
      .slice(0, 5);

    // Top categories
    const categoryMap = new Map<string, number>();
    tasks.forEach((task) => {
      if (task.categories && Array.isArray(task.categories)) {
        task.categories.forEach((category: string) => {
          categoryMap.set(category, (categoryMap.get(category) || 0) + 1);
        });
      }
    });

    const topCategories = Array.from(categoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Completion progress
    const completionProgress = {
      completed: completedTasks,
      total: totalTasks,
      percentage: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
    };

    // Recent tasks (last 5)
    const recentTasks = tasks
      .sort((a, b) => {
        const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return dateB - dateA;
      })
      .slice(0, 5)
      .map((t) => ({
        id: t.id || 0,
        title: t.title,
        priority: t.priority,
        status: t.status,
        created_at: t.created_at || new Date(),
      }));

    return {
      totalTasks,
      openTasks,
      inProgressTasks,
      completedTasks,
      overdueTasks,
      highPriorityTasks,
      mediumPriorityTasks,
      lowPriorityTasks,
      tasksNeedingAttention,
      topCategories,
      completionProgress,
      recentTasks,
    };
  } catch (error) {
    logger.error("Error getting task executive summary:", error);
    throw new Error(
      `Failed to get task executive summary: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// ── Write Tools (Human Confirmation Flow) ──────────────────────────────

import { createWriteToolFn } from "../confirmation/createWriteTool";
import {
  assertTaskChangeAllowed,
  filterOrganizationMemberIds,
  getTaskInvolvement,
  isTaskVisibleQuery,
  lockTaskQuery,
  type TaskChange,
} from "../../utils/task.utils";
import { getUserRoleInOrganization } from "../../utils/userPermission.utils";
import { roleInfoHasPermission } from "../../utils/rolePermissions.utils";
import type { RoleInfo } from "../../utils/roleMap";
import type { ITask } from "../../domain.layer/interfaces/i.task";
import {
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  recordEntityCreation,
  recordEntityDeletion,
  recordEntityRestoration,
  recordUpdateChanges,
  writtenValues,
} from "../../utils/changeHistory.base.utils";
import { actingRequesterId } from "./actingRequester";
import { refusalFrom, refusalMessageOf } from "./modelWriteScope";

// Each tool applies the task screen's rules to the person who asked, never to
// the approver: before anything is submitted for approval, and again when it
// runs, on the locked task and before the first write, since roles, creators
// and assignees can change while an approval waits.

const notAMember = (assignee: unknown) => `User #${assignee} is not a member of this organization`;

/** Refuses an assignee who is not a member of the organization. */
const assertAssigneeInOrganization = async (
  assignee: unknown,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  const [memberId] = await filterOrganizationMemberIds([assignee], organizationId, transaction);
  if (memberId === undefined) {
    throw new Error(notAMember(assignee));
  }
  return memberId;
};

/** The same check for a precheckFn: the refusal's message, or null for a member. */
const assigneeRefusal = async (
  assignee: unknown,
  organizationId: number,
): Promise<string | null> => {
  const members = await filterOrganizationMemberIds([assignee], organizationId);
  return members.length > 0 ? null : notAMember(assignee);
};

interface TaskRequester {
  userId: number;
  role: RoleInfo;
}

/** The person who asked, with their current role in the organization, if they have one. */
const taskRequester = async (
  params: Record<string, unknown>,
  organizationId: number,
  transaction?: Transaction,
): Promise<TaskRequester | undefined> => {
  const userId = actingRequesterId(params);
  const role = await getUserRoleInOrganization(organizationId, userId, transaction);
  return userId && role ? { userId, role } : undefined;
};

/** Whether the status column would store this value as Deleted: an array is written as its elements. */
const isStoredAsDeleted = (status: unknown): boolean =>
  [status].flat(Infinity).includes(TaskStatus.DELETED);

/**
 * POST /tasks asks for task.edit, and a new task is not a deleted one. Returns
 * the person who asked, the task's creator.
 */
const assertMayCreateTask = async (
  params: Record<string, unknown>,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  const requester = await taskRequester(params, organizationId, transaction);
  if (!requester || !(await roleInfoHasPermission(organizationId, requester.role, "task.edit"))) {
    throw new ForbiddenException("Not done: your role does not allow creating tasks.");
  }
  if (isStoredAsDeleted(params.status)) {
    throw new ValidationException("A new task cannot be created as deleted.", "status");
  }
  return requester.userId;
};

/** A change to an existing task; `assign` adds one assignee. */
type TaskToolChange = TaskChange | { action: "assign"; assignee: unknown };

const NOT_FOUND_SUFFIX: Record<TaskToolChange["action"], string> = {
  update: "not found",
  assign: "not found",
  delete: "not found or already deleted",
  restore: "not found or is not archived",
};

const readTaskRow = async (
  taskId: number,
  organizationId: number,
): Promise<Record<string, unknown> | undefined> => {
  const [task] = await sequelize.query<Record<string, unknown>>(
    `SELECT * FROM tasks WHERE organization_id = :organizationId AND id = :taskId`,
    { replacements: { organizationId, taskId }, type: QueryTypes.SELECT },
  );
  return task;
};

/**
 * Throws unless the person who asked may make this change to the task. With a
 * transaction, the task is locked first and the check is made on that row.
 * Returns the task and who asked. A task they cannot see reads as missing.
 */
const assertMayChangeTask = async (
  taskId: number,
  change: TaskToolChange,
  params: Record<string, unknown>,
  organizationId: number,
  transaction?: Transaction,
): Promise<{ task: Record<string, unknown>; requesterId: number }> => {
  const task = transaction
    ? await lockTaskQuery(taskId, organizationId, transaction)
    : await readTaskRow(taskId, organizationId);

  // Before the task is looked at, so a non-member learns nothing about it.
  const requester = await taskRequester(params, organizationId, transaction);
  if (!requester) {
    throw new ForbiddenException("Not done: your role does not allow changing tasks.");
  }
  const { userId, role } = requester;

  if (
    !task ||
    (task.status === TaskStatus.DELETED) !== (change.action === "restore") ||
    !(await isTaskVisibleQuery(taskId, { userId, role: role.name, transaction }, organizationId))
  ) {
    throw new NotFoundException(
      `Task #${taskId} ${NOT_FOUND_SUFFIX[change.action]}`,
      "task",
      taskId,
    );
  }

  // On the screen, setting Deleted follows the delete rule. Here the approval
  // rules would treat it as an update, so deleting has only its own tool.
  if (change.action === "update" && isStoredAsDeleted(change.task.status)) {
    throw new ValidationException("To delete a task, use the delete task tool.", "status");
  }

  const involvementOf = (user: number, roleName: string) =>
    getTaskInvolvement(
      { id: taskId, creator_id: task.creator_id as number | null },
      user,
      roleName,
      organizationId,
      transaction,
    );
  const involvement = await involvementOf(userId, role.name);
  if (change.action === "assign") {
    // A value that is no user id is assigned to nobody; the membership check refuses it.
    const assigneeId = Number(change.assignee);
    const alreadyAssigned =
      Number.isInteger(assigneeId) &&
      assigneeId > 0 &&
      (await involvementOf(assigneeId, "")).isAssignee;
    assertTaskChangeAllowed(involvement, {
      action: "update",
      task: {},
      changesAssignees: !alreadyAssigned,
      hasTaskEditPermission: await roleInfoHasPermission(organizationId, role, "task.edit"),
    });
  } else {
    assertTaskChangeAllowed(involvement, change);
  }
  return { task, requesterId: userId };
};

/** A tool's precheckFn: the refusal's message, or null when the call may go ahead. */
const precheckTaskChange =
  (changeOf: (params: Record<string, unknown>) => TaskToolChange) =>
  (params: Record<string, unknown>, organizationId: number): Promise<string | null> =>
    refusalMessageOf(() =>
      assertMayChangeTask(params.task_id as number, changeOf(params), params, organizationId),
    );

/**
 * Runs a write in one transaction. A change the person who asked may not make
 * is the tool's failure message; a missing task is thrown, like other errors.
 */
const writeTask = async <T>(write: (transaction: Transaction) => Promise<T>) => {
  try {
    return await sequelize.transaction(write);
  } catch (error) {
    if (error instanceof NotFoundException) throw error;
    return refusalFrom(error);
  }
};

/** The task fields an update tool's params set; validated by assertTaskChangeAllowed. */
const requestedTaskFields = (params: Record<string, unknown>): Partial<ITask> => {
  const fields: Record<string, unknown> = {};
  for (const field of ["title", "description", "status", "priority", "due_date"]) {
    if (params[field] !== undefined) fields[field] = params[field];
  }
  if (params.category !== undefined) fields.categories = [params.category];
  return fields;
};

/** Updates a task that is not deleted and records what changed. */
const updateTaskWithHistory = async (
  taskId: number,
  fields: Partial<ITask>,
  params: Record<string, unknown>,
  organizationId: number,
) => {
  if (Object.keys(fields).length === 0) {
    throw new Error("No valid fields provided for update");
  }
  return writeTask(async (transaction) => {
    const { task: before, requesterId } = await assertMayChangeTask(
      taskId,
      { action: "update", task: fields },
      params,
      organizationId,
      transaction,
    );

    const values: Record<string, unknown> = { ...fields };
    if (fields.categories) values.categories = JSON.stringify(fields.categories);
    // The column names are requestedTaskFields' own, never input.
    const setClause = Object.keys(values)
      .map((column) => `${column} = :${column}`)
      .join(", ");
    const [updated] = await sequelize.query<Record<string, unknown>>(
      `UPDATE tasks SET ${setClause} WHERE organization_id = :organizationId AND id = :id AND status != :deletedStatus RETURNING *`,
      {
        replacements: {
          ...values,
          organizationId,
          id: taskId,
          deletedStatus: TaskStatus.DELETED,
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    await recordUpdateChanges(
      "task",
      taskId,
      before,
      writtenValues(updated, values),
      requesterId,
      organizationId,
      transaction,
    );
    return updated;
  });
};

const agentCreateTask = createWriteToolFn({
  toolName: "agent_create_task",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Create task "${params.title}"${params.priority ? ` with ${params.priority} priority` : ""}${params.assigned_to ? ` assigned to user #${params.assigned_to}` : ""}`,
  precheckFn: async (params, organizationId) =>
    (await refusalMessageOf(() => assertMayCreateTask(params, organizationId))) ??
    (params.assigned_to ? assigneeRefusal(params.assigned_to, organizationId) : null),
  executeFn: async (params, organizationId) => {
    const categories = params.category ? [params.category as string] : [];
    const assigneeId = params.assigned_to
      ? await assertAssigneeInOrganization(params.assigned_to, organizationId)
      : undefined;

    return writeTask(async (transaction) => {
      const requesterId = await assertMayCreateTask(params, organizationId, transaction);
      const taskData = {
        title: params.title as string,
        description: (params.description as string) || null,
        creator_id: requesterId,
        due_date: params.due_date ? new Date(params.due_date as string) : null,
        priority: (params.priority as string) || TaskPriority.MEDIUM,
        status: (params.status as string) || TaskStatus.OPEN,
        categories,
        is_demo: false,
      };

      const [created] = await sequelize.query(
        `INSERT INTO tasks (organization_id, title, description, creator_id, due_date, priority, status, categories, is_demo)
         VALUES (:organization_id, :title, :description, :creator_id, :due_date, :priority, :status, :categories, :is_demo)
         RETURNING *`,
        {
          replacements: {
            organization_id: organizationId,
            title: taskData.title,
            description: taskData.description,
            creator_id: taskData.creator_id,
            due_date: taskData.due_date,
            priority: taskData.priority,
            status: taskData.status,
            categories: JSON.stringify(categories),
            is_demo: false,
          },
          type: QueryTypes.SELECT,
          transaction,
        },
      );

      // Handle assignee (checked above to be a member of the organization)
      if (assigneeId !== undefined) {
        await sequelize.query(
          `INSERT INTO task_assignees (organization_id, task_id, user_id) VALUES (:organization_id, :task_id, :user_id)`,
          {
            replacements: {
              organization_id: organizationId,
              task_id: (created as any).id,
              user_id: assigneeId,
            },
            transaction,
          },
        );
      }

      await recordEntityCreation(
        "task",
        (created as any).id,
        requesterId,
        organizationId,
        created,
        transaction,
      );

      return created;
    });
  },
});

const agentUpdateTask = createWriteToolFn({
  toolName: "agent_update_task",
  warningLevel: "warning",
  descriptionFn: (params) => {
    const fields = Object.keys(params).filter(
      (k) => k !== "task_id" && k !== "_userId" && k !== "_organizationId",
    );
    return `Update task #${params.task_id} — fields: ${fields.join(", ")}`;
  },
  precheckFn: precheckTaskChange((params) => ({
    action: "update",
    task: requestedTaskFields(params),
  })),
  executeFn: async (params, organizationId) =>
    updateTaskWithHistory(
      params.task_id as number,
      requestedTaskFields(params),
      params,
      organizationId,
    ),
});

const precheckAssignment = precheckTaskChange((params) => ({
  action: "assign",
  assignee: params.assigned_to,
}));

const agentAssignTask = createWriteToolFn({
  toolName: "agent_assign_task",
  warningLevel: "warning",
  descriptionFn: (params) => `Assign task #${params.task_id} to user #${params.assigned_to}`,
  precheckFn: async (params, organizationId) =>
    (await precheckAssignment(params, organizationId)) ??
    assigneeRefusal(params.assigned_to, organizationId),
  executeFn: async (params, organizationId) => {
    const taskId = params.task_id as number;

    return writeTask(async (transaction) => {
      await assertMayChangeTask(
        taskId,
        { action: "assign", assignee: params.assigned_to },
        params,
        organizationId,
        transaction,
      );
      const userId = await assertAssigneeInOrganization(
        params.assigned_to,
        organizationId,
        transaction,
      );
      await sequelize.query(
        `INSERT INTO task_assignees (organization_id, task_id, user_id)
         VALUES (:organizationId, :taskId, :userId)
         ON CONFLICT (task_id, user_id) DO NOTHING`,
        { replacements: { organizationId, taskId, userId }, transaction },
      );

      return { task_id: taskId, assigned_to: userId, success: true };
    });
  },
});

const agentUpdateTaskStatus = createWriteToolFn({
  toolName: "agent_update_task_status",
  warningLevel: "warning",
  descriptionFn: (params) => `Change status of task #${params.task_id} to "${params.status}"`,
  precheckFn: precheckTaskChange(({ status }) => ({
    action: "update",
    task: requestedTaskFields({ status }),
  })),
  executeFn: async (params, organizationId) =>
    updateTaskWithHistory(
      params.task_id as number,
      requestedTaskFields({ status: params.status }),
      params,
      organizationId,
    ),
});

const agentSetTaskPriority = createWriteToolFn({
  toolName: "agent_set_task_priority",
  warningLevel: "warning",
  descriptionFn: (params) => `Set priority of task #${params.task_id} to "${params.priority}"`,
  precheckFn: precheckTaskChange(({ priority }) => ({
    action: "update",
    task: requestedTaskFields({ priority }),
  })),
  executeFn: async (params, organizationId) =>
    updateTaskWithHistory(
      params.task_id as number,
      requestedTaskFields({ priority: params.priority }),
      params,
      organizationId,
    ),
});

const agentDeleteTask = createWriteToolFn({
  toolName: "agent_delete_task",
  warningLevel: "danger",
  descriptionFn: (params) => `Delete (archive) task #${params.task_id}`,
  precheckFn: precheckTaskChange(() => ({ action: "delete" })),
  executeFn: async (params, organizationId) => {
    const taskId = params.task_id as number;

    return writeTask(async (transaction) => {
      const { requesterId } = await assertMayChangeTask(
        taskId,
        { action: "delete" },
        params,
        organizationId,
        transaction,
      );
      await sequelize.query(
        `UPDATE tasks SET status = :deletedStatus WHERE organization_id = :organizationId AND id = :id`,
        {
          replacements: { organizationId, id: taskId, deletedStatus: TaskStatus.DELETED },
          transaction,
        },
      );
      await recordEntityDeletion("task", taskId, requesterId, organizationId, transaction);

      return { task_id: taskId, deleted: true };
    });
  },
});

const agentRestoreTask = createWriteToolFn({
  toolName: "agent_restore_task",
  warningLevel: "warning",
  descriptionFn: (params) => `Restore archived task #${params.task_id} back to Open status`,
  precheckFn: precheckTaskChange(() => ({ action: "restore" })),
  executeFn: async (params, organizationId) => {
    const taskId = params.task_id as number;

    return writeTask(async (transaction) => {
      const { requesterId } = await assertMayChangeTask(
        taskId,
        { action: "restore" },
        params,
        organizationId,
        transaction,
      );
      const [restored] = await sequelize.query(
        `UPDATE tasks SET status = :openStatus WHERE organization_id = :organizationId AND id = :id RETURNING *`,
        {
          replacements: { organizationId, id: taskId, openStatus: TaskStatus.OPEN },
          type: QueryTypes.SELECT,
          transaction,
        },
      );
      await recordEntityRestoration("task", taskId, requesterId, organizationId, transaction);

      return restored;
    });
  },
});

const availableTaskTools: Record<string, Function> = {
  fetch_tasks: fetchTasks,
  get_task_analytics: getTaskAnalytics,
  get_task_executive_summary: getTaskExecutiveSummary,
  agent_create_task: agentCreateTask,
  agent_update_task: agentUpdateTask,
  agent_assign_task: agentAssignTask,
  agent_update_task_status: agentUpdateTaskStatus,
  agent_set_task_priority: agentSetTaskPriority,
  agent_delete_task: agentDeleteTask,
  agent_restore_task: agentRestoreTask,
};

export { availableTaskTools };
