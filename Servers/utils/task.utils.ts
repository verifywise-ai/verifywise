import { TasksModel } from "../domain.layer/models/tasks/tasks.model";
import { TaskAssigneesModel } from "../domain.layer/models/taskAssignees/taskAssignees.model";
import { sequelize } from "../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { ITask } from "../domain.layer/interfaces/i.task";
import { TaskStatus } from "../domain.layer/enums/task-status.enum";
import { TaskPriority } from "../domain.layer/enums/task-priority.enum";
import { IRoleAttributes } from "../domain.layer/interfaces/i.role";
import {
  NotFoundException,
  ForbiddenException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import {
  deleteAllCustomFieldValuesForEntityQuery,
  fetchCustomFieldsForEntities,
} from "./customField.utils";
import {
  buildTaskReplacements,
  buildTaskUpdateReplacements,
} from "./automation/task.automation.utils";
import {
  enqueueAutomationActions,
  getEventAutomationActionsQuery,
  runEventAutomations,
} from "./automation/automationActions.utils";
import { insertRows } from "./insertRows.utils";
import { recordFieldChangesBulk, trackEntityChanges } from "./changeHistory.base.utils";
import {
  EntityType,
  getEntityLinksForTasksQuery,
  getTaskEntityLinksQuery,
} from "./taskEntityLink.utils";

interface GetTasksOptions {
  userId: number;
  role: IRoleAttributes["name"];
  transaction?: Transaction;
}

interface TaskFilters {
  status?: string[];
  priority?: string[];
  due_date_start?: string;
  due_date_end?: string;
  category?: string[];
  assignee?: number[];
  organization_id?: number;
  search?: string;
  include_archived?: boolean;
  /** Only tasks linked to this entity (task_entity_links). */
  linked_entity?: { entity_type: EntityType; entity_id: number };
}

interface TaskSortOptions {
  sort_by?: "due_date" | "priority" | "created_at";
  sort_order?: "ASC" | "DESC";
}

interface QueryReplacements {
  [key: string]: any;
}

// Helper function for DRY visibility logic - adds JOIN and WHERE conditions for non-Admin users
const addVisibilityLogic = (
  baseQueryParts: string[],
  whereConditions: string[],
  replacements: QueryReplacements,
  { userId, role }: GetTasksOptions,
  organizationId: number,
  joinAlias: string = "ta",
): void => {
  // SECURITY: Always filter by organization_id to prevent cross-organization access
  whereConditions.push("t.organization_id = :organizationId");
  replacements.organizationId = organizationId;

  if (role !== "Admin" && role !== "SuperAdmin") {
    baseQueryParts.push(
      `LEFT JOIN task_assignees ${joinAlias} ON ${joinAlias}.task_id = t.id AND ${joinAlias}.organization_id = :organizationId AND ${joinAlias}.user_id = :userId`,
    );
    whereConditions.push(`(t.creator_id = :userId OR ${joinAlias}.user_id IS NOT NULL)`);
    replacements.userId = userId;
  }
};

/**
 * The creator's and assignees' names a task automation's email shows
 * (`assignees` is the id list the task queries attach to the row).
 */
const taskPeopleNames = async (
  task: { creator_id?: number | null; assignees?: number[] },
  transaction?: Transaction,
): Promise<{ creator_name: string; assignee_names: string }> => {
  const creator = (await sequelize.query(
    `SELECT name || ' ' || surname AS full_name FROM users WHERE id = :creator_id;`,
    { replacements: { creator_id: task.creator_id }, transaction },
  )) as [{ full_name: string }[], number];
  const assigneeIds = task.assignees;
  const assignees: [{ full_name: string }[], number] =
    assigneeIds && assigneeIds.length > 0
      ? ((await sequelize.query(
          `SELECT name || ' ' || surname AS full_name FROM users WHERE id = ANY(ARRAY[:assignee_ids]::INTEGER[]);`,
          { replacements: { assignee_ids: assigneeIds }, transaction },
        )) as [{ full_name: string }[], number])
      : [[], 0];
  return {
    creator_name: creator[0][0]?.full_name ?? "",
    assignee_names: assignees[0].map((a) => a.full_name).join(", "),
  };
};

/**
 * The ids, among those given, of users who are members of the organization:
 * positive integers only, without duplicates, in the order given. Every task
 * write assigns only these, so a task (and its assignment email) never reaches
 * another organization's user.
 */
export const filterOrganizationMemberIds = async (
  userIds: unknown[],
  organizationId: number,
  transaction?: Transaction,
): Promise<number[]> => {
  const candidates = [
    ...new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)),
  ];
  if (candidates.length === 0) return [];
  const rows = (await sequelize.query(
    `SELECT user_id FROM organization_members
      WHERE organization_id = :organizationId AND user_id IN (:candidates)`,
    { replacements: { organizationId, candidates }, type: QueryTypes.SELECT, transaction },
  )) as { user_id: number }[];
  const members = new Set(rows.map((row) => Number(row.user_id)));
  return candidates.filter((id) => members.has(id));
};

/**
 * Creates many tasks, each with its assignees, as createNewTaskQuery does one
 * by one, in a fixed number of statements: their ids are taken from the
 * sequence first so each assignee and automation event matches its task.
 * An assignee who is not a member of the organization is left out.
 * Each task's task_added automations are enqueued in the order given.
 * Returns the new ids in the order given.
 */
export const createNewTasksQuery = async (
  tasks: Array<{ task: ITask; assigneeIds: number[] }>,
  organizationId: number,
  transaction: Transaction,
): Promise<number[]> => {
  if (tasks.length === 0) return [];
  const idRows = (await sequelize.query(
    `SELECT nextval(pg_get_serial_sequence('tasks', 'id'))::int AS id
       FROM generate_series(1, :count)`,
    { replacements: { count: tasks.length }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  const ids = idRows.map((r) => r.id);

  const created = (await insertRows(
    "tasks",
    tasks.map(({ task }, i) => ({
      id: ids[i],
      organization_id: organizationId,
      title: task.title,
      description: task.description || null,
      creator_id: task.creator_id,
      due_date: task.due_date || null,
      priority: task.priority || TaskPriority.MEDIUM,
      status: task.status || TaskStatus.OPEN,
      categories: JSON.stringify(task.categories || []),
      is_demo: task.is_demo || false,
    })),
    { transaction, returning: ["*"], model: TasksModel },
  )) as TasksModel[];
  const byId = new Map(created.map((t) => [Number(t.id), t]));

  // Only members of the organization are assigned, read in one query.
  const requested = tasks.map(({ assigneeIds }) => [
    ...new Set(assigneeIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)),
  ]);
  const members = new Set(
    await filterOrganizationMemberIds(requested.flat(), organizationId, transaction),
  );
  const assignees = requested.map((userIds) => userIds.filter((id) => members.has(id)));
  await insertRows(
    "task_assignees",
    assignees.flatMap((userIds, i) =>
      userIds.map((user_id) => ({ organization_id: organizationId, task_id: ids[i], user_id })),
    ),
    { transaction },
  );

  const actions = await getEventAutomationActionsQuery(organizationId, "task_added", transaction);
  if (actions.length > 0) {
    const userIds = [
      ...new Set([
        ...tasks.map(({ task }) => task.creator_id).filter((id): id is number => !!id),
        ...assignees.flat(),
      ]),
    ];
    const names = new Map<number, string | null>();
    if (userIds.length > 0) {
      const rows = (await sequelize.query(
        `SELECT id, name || ' ' || surname AS full_name FROM users WHERE id IN (:userIds)`,
        { replacements: { userIds }, type: QueryTypes.SELECT, transaction },
      )) as { id: number; full_name: string | null }[];
      for (const row of rows) names.set(row.id, row.full_name);
    }
    for (let i = 0; i < ids.length; i++) {
      const task = byId.get(ids[i])!;
      const creatorId = task.creator_id;
      const replacements = buildTaskReplacements({
        ...task.dataValues,
        assignees: assignees[i],
        creator_name: (creatorId ? names.get(creatorId) : null) ?? "",
        assignee_names: assignees[i]
          .filter((id) => names.has(id))
          .map((id) => names.get(id))
          .join(", "),
      });
      await enqueueAutomationActions(
        actions,
        replacements,
        organizationId,
        transaction,
        `task_added, task ${ids[i]}`,
      );
    }
  }

  return ids;
};

// Create a new task
export const createNewTaskQuery = async (
  task: ITask,
  organizationId: number,
  transaction: Transaction,
  assignees?: Array<{ user_id: number }>,
): Promise<TasksModel> => {
  const result = await sequelize.query(
    `INSERT INTO tasks (
        organization_id, title, description, creator_id, due_date, priority, status, categories, is_demo
      ) VALUES (
        :organization_id, :title, :description, :creator_id, :due_date, :priority, :status, :categories, :is_demo
      ) RETURNING *`,
    {
      replacements: {
        organization_id: organizationId,
        title: task.title,
        description: task.description || null,
        creator_id: task.creator_id,
        due_date: task.due_date || null,
        priority: task.priority || TaskPriority.MEDIUM,
        status: task.status || TaskStatus.OPEN,
        categories: JSON.stringify(task.categories || []),
        is_demo: task.is_demo || false,
      },
      model: TasksModel,
      mapToModel: true,
      transaction,
    },
  );

  const createdTask = result[0] as TasksModel;

  // Handle assignees following the project members pattern
  (createdTask.dataValues as any)["assignees"] = [];

  if (assignees && assignees.length > 0) {
    // Handle both formats: string/number directly, or object with user_id property.
    // Only members of the organization are assigned.
    const validUserIds = await filterOrganizationMemberIds(
      assignees.map((assignee) =>
        typeof assignee === "string" || typeof assignee === "number" ? assignee : assignee.user_id,
      ),
      organizationId,
      transaction,
    );

    if (validUserIds.length > 0) {
      const replacements: Record<string, any> = {
        organization_id: organizationId,
        task_id: createdTask.id,
      };
      const valueClauses = validUserIds.map((userId, i) => {
        replacements[`user_id_${i}`] = userId;
        return `(:organization_id, :task_id, :user_id_${i})`;
      });
      await sequelize.query(
        `INSERT INTO task_assignees (organization_id, task_id, user_id) VALUES ${valueClauses.join(", ")} RETURNING *`,
        {
          replacements,
          transaction,
        },
      );
      (createdTask.dataValues as any)["assignees"].push(...validUserIds);
    }
  }

  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. Enqueued once the transaction commits.
  await runEventAutomations(
    organizationId,
    "task_added",
    async () =>
      buildTaskReplacements({
        ...createdTask.dataValues,
        ...(await taskPeopleNames(createdTask.dataValues, transaction)),
      }),
    { transaction, logContext: `task_added, task ${createdTask.id}` },
  );

  return createdTask;
};

// GET /tasks: Fetch list with filters (status, due_date range, category, assignee) and sorts (due_date, priority, created_at). Apply pagination (25 items per page, server-side). Enforce visibility rules.
export const getTasksQuery = async (
  { userId, role }: GetTasksOptions,
  organizationId: number,
  filters: TaskFilters = {},
  sort: TaskSortOptions = {},
  options?: { limit?: number; offset?: number },
): Promise<TasksModel[]> => {
  const { limit, offset } = options ?? {};
  const { sort_by = "created_at", sort_order = "DESC" } = sort;

  // Build base query parts following project utils pattern
  const baseQueryParts: string[] = [`SELECT DISTINCT t.*`, `FROM tasks t`];

  // Build pagination clause
  const paginationClause =
    limit !== undefined && offset !== undefined
      ? "LIMIT :limit OFFSET :offset"
      : limit !== undefined
        ? "LIMIT :limit"
        : "";

  const whereConditions: string[] = [];
  const replacements: QueryReplacements = {};

  // Only exclude deleted tasks if include_archived is not true
  if (!filters.include_archived) {
    whereConditions.push("t.status != :deletedStatus");
    replacements.deletedStatus = TaskStatus.DELETED;
  }

  // Enforce visibility rules: admins see all, others see tasks where they're creator or assignee
  addVisibilityLogic(
    baseQueryParts,
    whereConditions,
    replacements,
    { userId, role },
    organizationId,
  );

  // Apply filters
  if (filters.status && filters.status.length > 0) {
    const statusList = filters.status.map((_s, i) => `:status${i}`).join(", ");
    whereConditions.push(`t.status IN (${statusList})`);
    filters.status.forEach((status, i) => {
      replacements[`status${i}`] = status;
    });
  }

  if (filters.priority && filters.priority.length > 0) {
    const priorityList = filters.priority.map((_p, i) => `:priority${i}`).join(", ");
    whereConditions.push(`t.priority IN (${priorityList})`);
    filters.priority.forEach((priority, i) => {
      replacements[`priority${i}`] = priority;
    });
  }

  if (filters.due_date_start) {
    whereConditions.push(`t.due_date >= :due_date_start`);
    replacements.due_date_start = filters.due_date_start;
  }

  if (filters.due_date_end) {
    whereConditions.push(`t.due_date <= :due_date_end`);
    replacements.due_date_end = filters.due_date_end;
  }

  if (filters.category && filters.category.length > 0) {
    // For JSONB array contains any of the categories
    const categoryConditions = filters.category
      .map((_j, i) => `t.categories::jsonb ? :category${i}`)
      .join(" OR ");
    whereConditions.push(`(${categoryConditions})`);
    filters.category.forEach((cat, i) => {
      replacements[`category${i}`] = cat;
    });
  }

  if (filters.assignee && filters.assignee.length > 0) {
    // Add LEFT JOIN for assignee filter if not already added
    if (role === "Admin" || role === "SuperAdmin") {
      baseQueryParts.push(
        `LEFT JOIN task_assignees ta_filter ON ta_filter.task_id = t.id AND ta_filter.organization_id = :organizationId`,
      );
    }
    const assigneeList = filters.assignee.map((_, i) => `:assignee${i}`).join(", ");
    const joinAlias = role === "Admin" || role === "SuperAdmin" ? "ta_filter" : "ta";
    whereConditions.push(`${joinAlias}.user_id IN (${assigneeList})`);
    filters.assignee.forEach((assignee, i) => {
      replacements[`assignee${i}`] = assignee;
    });
  }

  if (filters.search) {
    whereConditions.push(`(t.title ILIKE :search OR t.description ILIKE :search)`);
    replacements.search = `%${filters.search}%`;
  }

  if (filters.linked_entity) {
    whereConditions.push(`EXISTS (
      SELECT 1 FROM task_entity_links tel_filter
       WHERE tel_filter.organization_id = :organizationId
         AND tel_filter.task_id = t.id
         AND tel_filter.entity_type = :linkedEntityType
         AND tel_filter.entity_id = :linkedEntityId)`);
    replacements.linkedEntityType = filters.linked_entity.entity_type;
    replacements.linkedEntityId = filters.linked_entity.entity_id;
  }

  // Add WHERE conditions
  if (whereConditions.length > 0) {
    baseQueryParts.push("WHERE " + whereConditions.join(" AND "));
  }

  // Validate sort_order first to ensure we have a valid sortOrder for both cases
  const sortOrders = {
    ASC: "ASC",
    DESC: "DESC",
  } as const;

  if (!(sort_order in sortOrders)) {
    throw new ValidationException("Invalid sort order provided", "sort_order", sort_order);
  }

  const sortOrder = sortOrders[sort_order as keyof typeof sortOrders];

  // Build ORDER clause for sorts (due_date, priority, created_at)
  if (sort_by === "priority") {
    // Custom priority ordering: High=1, Medium=2, Low=3
    baseQueryParts.push(`ORDER BY CASE
      WHEN t.priority = :priorityHigh THEN 1
      WHEN t.priority = :priorityMedium THEN 2
      WHEN t.priority = :priorityLow THEN 3
      END ${sortOrder}, t.created_at DESC`);
    replacements.priorityHigh = TaskPriority.HIGH;
    replacements.priorityMedium = TaskPriority.MEDIUM;
    replacements.priorityLow = TaskPriority.LOW;
  } else {
    // Use hardcoded mapping for sort fields to avoid SQL injection
    const allowedSortFields = {
      due_date: "due_date",
      created_at: "created_at",
    } as const;

    if (!(sort_by in allowedSortFields)) {
      throw new ValidationException("Invalid sort field provided", "sort_by", sort_by);
    }

    // We can safely interpolate these as they come strictly from the defined mappings
    const safeSortBy = allowedSortFields[sort_by as keyof typeof allowedSortFields];
    const orderClause = `ORDER BY t.${safeSortBy} ${sortOrder}`;

    if (safeSortBy !== "created_at") {
      baseQueryParts.push(orderClause + ", t.created_at DESC");
    } else {
      baseQueryParts.push(orderClause);
    }
  }

  // Add pagination
  if (paginationClause) {
    baseQueryParts.push(paginationClause);
  }

  // Add pagination parameters to replacements
  if (limit !== undefined) replacements.limit = limit;
  if (offset !== undefined) replacements.offset = offset;

  const finalQuery = baseQueryParts.join("\n");

  // Get tasks with pagination
  const tasks = await sequelize.query(finalQuery, {
    replacements,
    mapToModel: true,
    model: TasksModel,
    type: QueryTypes.SELECT,
  });

  const taskIds = (tasks as TasksModel[])
    .map((t) => t.id)
    .filter((id): id is number => typeof id === "number");
  const customFieldsByTask = await fetchCustomFieldsForEntities("task", taskIds, organizationId);
  // Every task's links in one read (incident names in one more), not per task.
  const linksByTask = await getEntityLinksForTasksQuery(taskIds, organizationId);

  // Every task's assignees in one read, not per task.
  const assigneeRows = (
    taskIds.length > 0
      ? await sequelize.query(
          `SELECT task_id, user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id IN (:taskIds)`,
          {
            replacements: { organizationId, taskIds },
            type: QueryTypes.SELECT,
          },
        )
      : []
  ) as { task_id: number; user_id: number }[];
  const assigneesByTask = new Map<number, number[]>();
  for (const row of assigneeRows) {
    const bucket = assigneesByTask.get(row.task_id);
    if (bucket) {
      bucket.push(row.user_id);
    } else {
      assigneesByTask.set(row.task_id, [row.user_id]);
    }
  }

  // Add assignees and entity links to each task following the project members pattern
  for (const task of tasks) {
    (task.dataValues as any)["assignees"] = assigneesByTask.get(task.id!) ?? [];

    const entityLinks = linksByTask.get(task.id!) ?? [];
    (task.dataValues as any)["entity_links"] = entityLinks.map((link) => ({
      id: link.id,
      entity_id: link.entity_id,
      entity_type: link.entity_type,
      entity_name: link.entity_name,
    }));

    (task.dataValues as any)["custom_fields"] = customFieldsByTask.get(task.id!) ?? [];
  }

  return tasks as TasksModel[];
};

// Get task by ID with role-based visibility
export const getTaskByIdQuery = async (
  taskId: number,
  { userId, role }: GetTasksOptions,
  organizationId: number,
): Promise<TasksModel | null> => {
  const baseQueryParts: string[] = [`SELECT DISTINCT t.*`, `FROM tasks t`];
  const whereConditions: string[] = ["t.id = :taskId", "t.status != :deletedStatus"];
  const replacements: QueryReplacements = {
    taskId,
    deletedStatus: TaskStatus.DELETED,
  };

  // Role-based visibility rules
  addVisibilityLogic(
    baseQueryParts,
    whereConditions,
    replacements,
    { userId, role },
    organizationId,
  );

  baseQueryParts.push("WHERE " + whereConditions.join(" AND "));
  const finalQuery = baseQueryParts.join("\n");

  const tasks = await sequelize.query(finalQuery, {
    replacements,
    mapToModel: true,
    model: TasksModel,
    type: QueryTypes.SELECT,
  });

  if (tasks.length > 0) {
    const task = tasks[0] as TasksModel;

    // Add assignees following the project members pattern
    const assignees = await sequelize.query(
      `SELECT user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id = :task_id`,
      {
        replacements: { organizationId, task_id: task.id },
        mapToModel: true,
        model: TaskAssigneesModel,
      },
    );
    (task.dataValues as any)["assignees"] = assignees.map((a: any) => a.user_id);

    const creator_name = (await sequelize.query(
      `SELECT name || ' ' || surname AS full_name FROM users WHERE id = :creator_id;`,
      {
        replacements: { creator_id: task.dataValues.creator_id },
      },
    )) as [{ full_name: string }[], number];
    (task.dataValues as any)["creator_name"] = creator_name[0][0]?.full_name ?? "";
    const assigneeIds = (task.dataValues as any)["assignees"] as number[];
    const assignee_names: [{ full_name: string }[], number] =
      assigneeIds && assigneeIds.length > 0
        ? ((await sequelize.query(
            `SELECT name || ' ' || surname AS full_name FROM users WHERE id = ANY(ARRAY[:assignee_ids]::INTEGER[]);`,
            {
              replacements: { assignee_ids: assigneeIds },
            },
          )) as [{ full_name: string }[], number])
        : [[], 0];
    (task.dataValues as any)["assignee_names"] = assignee_names[0].map((a) => a.full_name);

    // Fetch entity links for this task
    const entityLinks = await getTaskEntityLinksQuery(task.id!, organizationId);
    (task.dataValues as any)["entity_links"] = entityLinks.map((link) => ({
      id: link.id,
      entity_id: link.entity_id,
      entity_type: link.entity_type,
      entity_name: link.entity_name,
    }));

    return task;
  }

  return null;
};

// Whether the user may see the task at all. A deleted task counts, so its
// creator and assignees can still read its history.
export const isTaskVisibleQuery = async (
  taskId: number,
  viewer: GetTasksOptions,
  organizationId: number,
): Promise<boolean> => {
  // Admins need no row: history outlives a permanently deleted task.
  if (viewer.role === "Admin" || viewer.role === "SuperAdmin") return true;
  const baseQueryParts: string[] = [`SELECT t.id`, `FROM tasks t`];
  const whereConditions: string[] = ["t.id = :taskId"];
  const replacements: QueryReplacements = { taskId };
  addVisibilityLogic(baseQueryParts, whereConditions, replacements, viewer, organizationId);
  baseQueryParts.push("WHERE " + whereConditions.join(" AND "));
  const rows = await sequelize.query(baseQueryParts.join("\n"), {
    replacements,
    type: QueryTypes.SELECT,
    transaction: viewer.transaction,
  });
  return rows.length > 0;
};

export interface TaskInvolvement {
  isCreator: boolean;
  isAdmin: boolean;
  isAssignee: boolean;
}

// How a user relates to a task: creator, assignee (task_assignees) or admin.
// Shared by the task change rules, the custom field write gate and the
// Advisor's task tools.
export const getTaskInvolvement = async (
  task: { id?: number; creator_id?: number | null },
  userId: number,
  role: string,
  organizationId: number,
  transaction?: Transaction,
): Promise<TaskInvolvement> => {
  const assigneeCheck = await sequelize.query(
    `SELECT 1 FROM task_assignees WHERE organization_id = :organizationId AND task_id = :taskId AND user_id = :userId`,
    {
      replacements: { organizationId, taskId: task.id, userId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return {
    isCreator: task.creator_id === userId,
    isAdmin: role === "Admin" || role === "SuperAdmin",
    isAssignee: assigneeCheck.length > 0,
  };
};

// True when the task is visible to the user and they are one of the people who
// may change its status: its creator, an assignee or an admin. Callers add
// task.edit. PUT /tasks/:id has no such route permission: it lets the same
// people, read-only roles included, change the title, description, categories
// and status, and limits the other fields (see updateTaskByIdQuery).
export const canUserEditTaskQuery = async (
  taskId: number,
  { userId, role }: { userId: number; role: string },
  organizationId: number,
): Promise<boolean> => {
  const task = await getTaskByIdQuery(taskId, { userId, role }, organizationId);
  if (!task) return false;
  const { isCreator, isAdmin, isAssignee } = await getTaskInvolvement(
    task,
    userId,
    role,
    organizationId,
  );
  return isCreator || isAdmin || isAssignee;
};

// Whether a requested assignee list names the same users as the current one,
// whatever the order, duplicates or id type (some clients send strings).
const isSameAssigneeSet = (requested: unknown, current: unknown[]): boolean => {
  const requestedIds = new Set(Array.isArray(requested) ? requested.map(Number) : []);
  const currentIds = new Set(current.map(Number));
  return (
    requestedIds.size === currentIds.size && [...requestedIds].every((id) => currentIds.has(id))
  );
};

export type TaskChange =
  | {
      action: "update";
      task: Partial<ITask>;
      /** Whether the assignees would differ afterwards. */
      changesAssignees?: boolean;
      hasTaskEditPermission?: boolean;
    }
  | { action: "delete" }
  | { action: "restore" };

// Being assigned is not enough to change who is assigned.
const canChangeTaskAssignees = (
  { isCreator, isAdmin }: TaskInvolvement,
  hasTaskEditPermission: boolean,
): boolean => isCreator || isAdmin || hasTaskEditPermission;

/**
 * Who may change what on a task they can see: the rules of PUT and DELETE
 * /tasks/:id and PUT /tasks/:id/restore, also applied by the Advisor's task
 * tools. Throws when the change is not allowed.
 */
export const assertTaskChangeAllowed = (involvement: TaskInvolvement, change: TaskChange): void => {
  const { isCreator, isAdmin, isAssignee } = involvement;

  if (change.action === "delete") {
    if (!isCreator && !isAdmin) {
      throw new ForbiddenException("Only task creator or admin can delete tasks", "task", "delete");
    }
    return;
  }

  if (change.action === "restore") {
    if (!isCreator && !isAdmin) {
      throw new ForbiddenException(
        "Only task creator or admin can restore tasks",
        "task",
        "restore",
      );
    }
    return;
  }

  const { task, changesAssignees = false, hasTaskEditPermission = false } = change;

  // Restrict who can update certain fields - only admin and creator can edit due_date and priority
  if ((task.due_date !== undefined || task.priority !== undefined) && !isAdmin && !isCreator) {
    throw new ForbiddenException(
      "Only admin and creator can update due_date and priority",
      "task",
      "update_schedule_priority",
    );
  }

  // An array such as ["Deleted"] would pass the check below and be stored as its element.
  if (task.status !== undefined && !Object.values(TaskStatus).includes(task.status)) {
    throw new ValidationException("Invalid status", "status", task.status);
  }

  // Setting Deleted is deleting: same rule as DELETE.
  if (task.status === TaskStatus.DELETED) {
    assertTaskChangeAllowed(involvement, { action: "delete" });
  }

  // Anyone involved (creator, assignee, admin) can update status
  if (task.status !== undefined && !isCreator && !isAssignee && !isAdmin) {
    throw new ForbiddenException(
      "Only task creator, assignee, or admin can update status",
      "task",
      "update_status",
    );
  }

  // Anyone involved (creator, assignee, admin) can update the content fields
  if (
    (task.title !== undefined || task.description !== undefined || task.categories !== undefined) &&
    !isCreator &&
    !isAssignee &&
    !isAdmin
  ) {
    throw new ForbiddenException(
      "Only task creator, assignee, or admin can update title, description, and categories",
      "task",
      "update_content",
    );
  }

  if (changesAssignees && !canChangeTaskAssignees(involvement, hasTaskEditPermission)) {
    throw new ForbiddenException(
      "Only task creator, admin, or a user with task edit permission can change assignees",
      "task",
      "update_assignees",
    );
  }
};

// Update task with permission checks. `hasTaskEditPermission` is the caller's
// answer for task.edit: a role name alone cannot resolve a custom role here.
export const updateTaskByIdQuery = async (
  {
    id,
    task,
    userId,
    role,
    hasTaskEditPermission = false,
    transaction,
  }: {
    id: number;
    task: Partial<ITask>;
    userId: number;
    role: string;
    hasTaskEditPermission?: boolean;
    transaction: Transaction;
  },
  organizationId: number,
  assignees?: number[],
): Promise<TasksModel> => {
  // First, get the task to check permissions
  const existingTask = await getTaskByIdQuery(id, { userId, role }, organizationId);

  if (!existingTask) {
    throw new NotFoundException("Task not found or access denied", "task", id);
  }

  const involvement = await getTaskInvolvement(existingTask, userId, role, organizationId);
  // An unchanged list is accepted, since a client may send the full task on
  // every save.
  assertTaskChangeAllowed(involvement, {
    action: "update",
    task,
    changesAssignees:
      assignees !== undefined &&
      !isSameAssigneeSet(assignees, (existingTask.dataValues as any)["assignees"] ?? []),
    hasTaskEditPermission,
  });

  const updateTask: QueryReplacements = {};
  const setClause = ["title", "description", "due_date", "priority", "status", "categories"]
    .filter((f) => {
      if (task[f as keyof ITask] !== undefined) {
        updateTask[f as keyof ITask] =
          f === "categories" ? JSON.stringify(task[f as keyof ITask]) : task[f as keyof ITask];
        return true;
      }
      return false;
    })
    .map((f) => `${f} = :${f}`)
    .join(", ");

  if (!setClause) {
    throw new ValidationException("No valid fields provided for update", "task", "update_fields");
  }

  const query = `UPDATE tasks SET ${setClause} WHERE organization_id = :organizationId AND id = :id RETURNING *;`;

  updateTask.id = id;
  updateTask.organizationId = organizationId;

  const result: TasksModel[] = await sequelize.query(query, {
    replacements: updateTask,
    model: TasksModel,
    mapToModel: true,
    type: QueryTypes.SELECT,
    transaction,
  });

  const updatedTask = result[0];

  // Handle assignees update if provided. An accepted list from someone who may
  // not change assignees is not written, so it cannot undo a concurrent change.
  if (assignees !== undefined && canChangeTaskAssignees(involvement, hasTaskEditPermission)) {
    // Remove existing assignees
    await sequelize.query(
      `DELETE FROM task_assignees WHERE organization_id = :organizationId AND task_id = :taskId`,
      {
        replacements: { organizationId, taskId: id },
        type: QueryTypes.DELETE,
        transaction,
      },
    );

    // Add new assignees if any; only members of the organization are assigned.
    const memberIds = assignees
      ? await filterOrganizationMemberIds(assignees, organizationId, transaction)
      : [];
    if (memberIds.length > 0) {
      const assigneeValues = memberIds
        .map((_assigneeId, index) => `(:organizationId, :taskId, :assignee${index})`)
        .join(", ");

      const assigneeReplacements: any = { organizationId, taskId: id };
      memberIds.forEach((assigneeId, index) => {
        assigneeReplacements[`assignee${index}`] = assigneeId;
      });

      await sequelize.query(
        `INSERT INTO task_assignees (organization_id, task_id, user_id) VALUES ${assigneeValues}`,
        {
          replacements: assigneeReplacements,
          type: QueryTypes.INSERT,
          transaction,
        },
      );
    }

    // Add assignees to the response
    (updatedTask.dataValues as any)["assignees"] = memberIds;
  } else {
    // Retain existing assignees in the response
    const existingAssignees = await sequelize.query(
      `SELECT user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id = :task_id`,
      {
        replacements: { organizationId, task_id: updatedTask.id },
        mapToModel: true,
        model: TaskAssigneesModel,
      },
    );
    (updatedTask.dataValues as any)["assignees"] = existingAssignees.map((a: any) => a.user_id);
  }
  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. Enqueued once the transaction commits.
  await runEventAutomations(
    organizationId,
    "task_updated",
    async () =>
      buildTaskUpdateReplacements(existingTask, {
        ...updatedTask.dataValues,
        ...(await taskPeopleNames(updatedTask.dataValues, transaction)),
      }),
    { transaction, logContext: `task_updated, task ${id}` },
  );

  return updatedTask;
};

// Helper function to get task by ID including archived (for restore/hard delete operations)
const getTaskByIdIncludingArchivedQuery = async (
  taskId: number,
  { userId, role }: GetTasksOptions,
  organizationId: number,
): Promise<TasksModel | null> => {
  const baseQueryParts: string[] = [`SELECT DISTINCT t.*`, `FROM tasks t`];
  const whereConditions: string[] = ["t.id = :taskId"];
  const replacements: QueryReplacements = { taskId };

  // Role-based visibility rules (without excluding deleted tasks)
  addVisibilityLogic(
    baseQueryParts,
    whereConditions,
    replacements,
    { userId, role },
    organizationId,
  );

  baseQueryParts.push("WHERE " + whereConditions.join(" AND "));
  const finalQuery = baseQueryParts.join("\n");

  const tasks = await sequelize.query(finalQuery, {
    replacements,
    mapToModel: true,
    model: TasksModel,
    type: QueryTypes.SELECT,
  });

  if (tasks.length > 0) {
    const task = tasks[0] as TasksModel;

    // Add assignees following the project members pattern
    const assignees = await sequelize.query(
      `SELECT user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id = :task_id`,
      {
        replacements: { organizationId, task_id: task.id },
        mapToModel: true,
        model: TaskAssigneesModel,
      },
    );
    (task.dataValues as any)["assignees"] = assignees.map((a: any) => a.user_id);

    return task;
  }

  return null;
};

/** A task's stored row, locked so an update can record the values it replaces. */
export const lockTaskQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<Record<string, unknown> | undefined> => {
  const [task] = await sequelize.query<Record<string, unknown>>(
    `SELECT * FROM tasks WHERE organization_id = :organizationId AND id = :id FOR UPDATE`,
    {
      replacements: { organizationId, id },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return task;
};

/**
 * The task's status, read with a row lock, or undefined when it is not in the
 * organization. Callers take it before a delete or restore to know whether
 * that changes anything, also when the same request is sent twice at once.
 */
export const lockTaskStatusQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<string | undefined> => {
  const [task] = await sequelize.query<{ status: string }>(
    `SELECT status FROM tasks WHERE organization_id = :organizationId AND id = :id FOR UPDATE`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  return task?.status;
};

// Soft delete task (only creator or admin)
export const deleteTaskByIdQuery = async ({
  id,
  userId,
  role,
  transaction,
  organizationId,
}: {
  id: number;
  userId: number;
  role: string;
  transaction: Transaction;
  organizationId: number;
}): Promise<boolean> => {
  // Use helper that includes archived tasks to fix 404 bug when archiving already-archived task
  const task = await getTaskByIdIncludingArchivedQuery(id, { userId, role }, organizationId);

  if (!task) {
    return false;
  }

  assertTaskChangeAllowed(await getTaskInvolvement(task, userId, role, organizationId), {
    action: "delete",
  });

  await deleteAllCustomFieldValuesForEntityQuery("task", id, organizationId, transaction);

  // Soft delete by setting status to DELETED
  const result = (await sequelize.query(
    `UPDATE tasks SET status = :status WHERE organization_id = :organizationId AND id = :id RETURNING *;`,
    {
      replacements: {
        organizationId,
        status: TaskStatus.DELETED,
        id: id,
      },
      // type: QueryTypes.UPDATE,
      transaction,
    },
  )) as [TasksModel[], number];
  const deletedTask = result[0][0];
  const existingAssignees = await sequelize.query(
    `SELECT user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id = :task_id`,
    {
      replacements: { organizationId, task_id: id },
      mapToModel: true,
      model: TaskAssigneesModel,
    },
  );
  (deletedTask as any)["assignees"] = existingAssignees.map((a: any) => a.user_id);
  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. Enqueued once the transaction commits.
  await runEventAutomations(
    organizationId,
    "task_deleted",
    async () =>
      buildTaskReplacements({
        ...deletedTask,
        ...(await taskPeopleNames(deletedTask, transaction)),
      }),
    { transaction, logContext: `task_deleted, task ${id}` },
  );

  return true;
};

// Restore archived task (only creator or admin)
export const restoreTaskByIdQuery = async ({
  id,
  userId,
  role,
  transaction,
  organizationId,
}: {
  id: number;
  userId: number;
  role: string;
  transaction: Transaction;
  organizationId: number;
}): Promise<TasksModel | null> => {
  // Use helper that includes archived tasks
  const task = await getTaskByIdIncludingArchivedQuery(id, { userId, role }, organizationId);

  if (!task) {
    return null;
  }

  // Check if task is actually archived
  if (task.status !== TaskStatus.DELETED) {
    throw new ValidationException("Task is not archived", "task", "restore");
  }

  assertTaskChangeAllowed(await getTaskInvolvement(task, userId, role, organizationId), {
    action: "restore",
  });

  // Restore by setting status back to OPEN
  const result = (await sequelize.query(
    `UPDATE tasks SET status = :status WHERE organization_id = :organizationId AND id = :id RETURNING *;`,
    {
      replacements: {
        organizationId,
        status: TaskStatus.OPEN,
        id: id,
      },
      transaction,
    },
  )) as [TasksModel[], number];

  const restoredTask = result[0][0];

  // Add assignees to the response
  const existingAssignees = await sequelize.query(
    `SELECT user_id FROM task_assignees WHERE organization_id = :organizationId AND task_id = :task_id`,
    {
      replacements: { organizationId, task_id: id },
      mapToModel: true,
      model: TaskAssigneesModel,
    },
  );
  (restoredTask as any)["assignees"] = existingAssignees.map((a: any) => a.user_id);

  return restoredTask;
};

// Hard delete task - permanently removes from database (only creator or admin)
export const hardDeleteTaskByIdQuery = async ({
  id,
  userId,
  role,
  transaction,
  organizationId,
}: {
  id: number;
  userId: number;
  role: string;
  transaction: Transaction;
  organizationId: number;
}): Promise<boolean> => {
  // Use helper that includes archived tasks
  const task = await getTaskByIdIncludingArchivedQuery(id, { userId, role }, organizationId);

  if (!task) {
    return false;
  }

  // Only creator or admin can hard delete
  const isCreator = task.creator_id === userId;
  const isAdmin = role === "Admin" || role === "SuperAdmin";

  if (!isCreator && !isAdmin) {
    throw new ForbiddenException(
      "Only task creator or admin can permanently delete tasks",
      "task",
      "hard_delete",
    );
  }

  // First delete task assignees
  await sequelize.query(
    `DELETE FROM task_assignees WHERE organization_id = :organizationId AND task_id = :id`,
    {
      replacements: { organizationId, id },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  await deleteAllCustomFieldValuesForEntityQuery("task", id, organizationId, transaction);

  // Then hard delete the task
  await sequelize.query(
    `DELETE FROM tasks WHERE organization_id = :organizationId AND id = :id RETURNING id;`,
    {
      replacements: { organizationId, id },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  return true;
};

type BulkTaskRow = { id: number; status: string; categories: string[] | null };

/** The tasks a bulk edit writes, locked so the recorded old values are the replaced ones. */
const lockTasksForBulkEdit = (
  organizationId: number,
  ids: number[],
  transaction: Transaction,
  { skipDeleted }: { skipDeleted: boolean },
): Promise<BulkTaskRow[]> =>
  sequelize.query<BulkTaskRow>(
    `SELECT id, status, categories FROM tasks
      WHERE organization_id = :organizationId
        AND id IN (:ids)${skipDeleted ? " AND status != :deleted" : ""}
      ORDER BY id
      FOR UPDATE`,
    {
      replacements: { organizationId, ids, deleted: TaskStatus.DELETED },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

/** One history row per task whose value differs from `change`, in one statement. */
const recordBulkTaskChanges = async (
  before: BulkTaskRow[],
  change: { status: TaskStatus } | { categories: string[] },
  userId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const history: Parameters<typeof recordFieldChangesBulk>[1] = [];
  for (const task of before) {
    for (const fieldChange of await trackEntityChanges("task", task, change)) {
      history.push({ entityId: task.id, ...fieldChange });
    }
  }
  const deleted = before.filter((task) => task.status === TaskStatus.DELETED);
  await recordFieldChangesBulk(
    "task",
    history,
    userId,
    organizationId,
    transaction,
    false,
    new Set(deleted.map((task) => task.id)),
  );
};

/**
 * Bulk mark tasks as Completed for the given organization, and record the
 * change under `userId`. Deleted tasks are left alone.
 * Caller must validate org ownership beforehand (e.g. via assertOrgOwnsIds).
 */
export const bulkMarkTasksCompleteQuery = async (
  organizationId: number,
  ids: number[],
  userId: number,
  transaction: Transaction,
): Promise<void> => {
  if (ids.length === 0) return;

  const before = await lockTasksForBulkEdit(organizationId, ids, transaction, {
    skipDeleted: true,
  });
  if (before.length === 0) return;

  const status = TaskStatus.COMPLETED;
  await sequelize.query(
    `UPDATE tasks
       SET status = :status
     WHERE organization_id = :organizationId
       AND id IN (:ids)`,
    {
      replacements: { organizationId, ids: before.map((task) => task.id), status },
      transaction,
    },
  );
  await recordBulkTaskChanges(before, { status }, userId, organizationId, transaction);
};

/**
 * Bulk set the `categories` column for the given tasks, and record the change
 * under `userId`. Caller must validate org ownership and category constraints
 * (max 10, each 1-50 chars) beforehand.
 */
export const bulkSetTasksCategoriesQuery = async (
  organizationId: number,
  ids: number[],
  categories: string[],
  userId: number,
  transaction: Transaction,
): Promise<void> => {
  if (ids.length === 0) return;

  const before = await lockTasksForBulkEdit(organizationId, ids, transaction, {
    skipDeleted: false,
  });
  if (before.length === 0) return;

  await sequelize.query(
    `UPDATE tasks
       SET categories = :categories
     WHERE organization_id = :organizationId
       AND id IN (:ids)`,
    {
      replacements: {
        organizationId,
        ids: before.map((task) => task.id),
        categories: JSON.stringify(categories),
      },
      transaction,
    },
  );
  await recordBulkTaskChanges(before, { categories }, userId, organizationId, transaction);
};
