import { sequelize } from "../database/db";
import { QueryTypes, Transaction } from "sequelize";
import {
  INotification,
  INotificationJSON,
  ICreateNotification,
  INotificationFilters,
  INotificationSummary,
  IBulkNotification,
  NotificationEntityType,
} from "../domain.layer/interfaces/i.notification";
import { recordNotificationSent } from "./notificationAudit.utils";
import { asyncLocalStorage } from "./context/context";

/**
 * Record created in-app notifications in the audit ledger. Metadata only (no
 * message body). Never throws or blocks; recordNotificationSent queues the
 * appends per organization, so a bulk send cannot starve the pool.
 *
 * The entries are written after commit of the caller's transaction, or, with
 * none passed, of the request's RLS transaction (RLS enforcement on), so a
 * rolled-back insert leaves none. With no transaction at all the entries are
 * written at once.
 */
const recordInAppNotifications = (
  rows: INotificationJSON[],
  organizationId: number,
  transaction?: Transaction,
): void => {
  const record = () => {
    for (const row of rows) {
      void recordNotificationSent({
        organizationId,
        channel: "in_app",
        recipient: `user ${row.user_id}`,
        subject: row.title,
        entityType: row.entity_type,
        entityId: row.entity_id,
        ok: true,
      });
    }
  };
  const owner =
    transaction ?? (asyncLocalStorage.getStore()?.transaction as Transaction | undefined);
  if (owner) {
    owner.afterCommit(record);
  } else {
    record();
  }
};

/**
 * Convert a notification record to JSON format
 */
const toJSON = (notification: INotification): INotificationJSON => ({
  id: notification.id!,
  user_id: notification.user_id,
  type: notification.type,
  title: notification.title,
  message: notification.message,
  entity_type: notification.entity_type,
  entity_id: notification.entity_id,
  entity_name: notification.entity_name,
  action_url: notification.action_url,
  is_read: notification.is_read,
  read_at: notification.read_at ? notification.read_at.toISOString() : null,
  created_at: notification.created_at
    ? notification.created_at.toISOString()
    : new Date().toISOString(),
  created_by: notification.created_by,
  metadata: notification.metadata,
});

/**
 * Create a new notification
 */
export const createNotificationQuery = async (
  notification: ICreateNotification,
  organizationId: number,
  transaction?: Transaction,
): Promise<INotificationJSON> => {
  const result = await sequelize.query<INotification>(
    `INSERT INTO notifications (
      organization_id, user_id, type, title, message, entity_type, entity_id,
      entity_name, action_url, created_by, metadata
    ) VALUES (
      :organization_id, :user_id, :type, :title, :message, :entity_type, :entity_id,
      :entity_name, :action_url, :created_by, :metadata
    ) RETURNING *`,
    {
      replacements: {
        organization_id: organizationId,
        user_id: notification.user_id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        entity_type: notification.entity_type || null,
        entity_id: notification.entity_id || null,
        entity_name: notification.entity_name || null,
        action_url: notification.action_url || null,
        created_by: notification.created_by || null,
        metadata: notification.metadata ? JSON.stringify(notification.metadata) : null,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  const created = toJSON(result[0]);
  recordInAppNotifications([created], organizationId, transaction);
  return created;
};

/**
 * Has THIS user already been told about a model's candidates for THIS risk?
 *
 * The F6 notifier is trigger-driven and writes no `risk_links` row, so the
 * link-based NOT EXISTS in the candidate query cannot dedup repeated triggers —
 * a model gaining a second project re-fires it. This notification row is the
 * sent-record, keyed on metadata.model_inventory_id and org-scoped.
 */
export const hasModelRiskCandidateNoticeQuery = async (
  organizationId: number,
  userId: number,
  riskId: number,
  modelInventoryId: number,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `SELECT EXISTS (
       SELECT 1 FROM notifications
        WHERE organization_id = :organizationId
          AND user_id = :userId
          AND type = 'model_risk_candidates'
          AND entity_type = 'risk'
          AND entity_id = :riskId
          AND metadata->>'model_inventory_id' = :modelInventoryId::text
     ) AS notified`,
    {
      replacements: { organizationId, userId, riskId, modelInventoryId },
      type: QueryTypes.SELECT,
    },
  )) as { notified: boolean }[];
  return rows[0]?.notified === true;
};

/**
 * Model-risk ids already announced to THIS user for THIS risk and model.
 *
 * The model-risk-create trigger announces new model risks; a prior
 * model-level notice must not suppress them. Announced ids accumulate in
 * metadata.model_risk_ids (array); the legacy scalar metadata.model_risk_id
 * is also honored. Compared in JS — the row set per (user, risk, model) is
 * tiny, and this avoids fragile JSONB casts in SQL.
 */
export const getAnnouncedModelRiskIdsQuery = async (
  organizationId: number,
  userId: number,
  riskId: number,
  modelInventoryId: number,
): Promise<number[]> => {
  const rows = (await sequelize.query(
    `SELECT metadata
       FROM notifications
      WHERE organization_id = :organizationId
        AND user_id = :userId
        AND type = 'model_risk_candidates'
        AND entity_type = 'risk'
        AND entity_id = :riskId
        AND metadata->>'model_inventory_id' = :modelInventoryId::text`,
    {
      replacements: { organizationId, userId, riskId, modelInventoryId },
      type: QueryTypes.SELECT,
    },
  )) as { metadata: unknown }[];
  const announced = new Set<number>();
  for (const row of rows) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    const scalar = metadata["model_risk_id"];
    if (typeof scalar === "number" && Number.isInteger(scalar)) announced.add(scalar);
    const list = metadata["model_risk_ids"];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item === "number" && Number.isInteger(item)) announced.add(item);
      }
    }
  }
  return [...announced];
};

/**
 * Vendor counterpart of hasModelRiskCandidateNoticeQuery: has THIS user
 * already been told that THIS risk could inherit from THIS vendor's risks?
 * The notification row is the sent-record, keyed on metadata.vendor_id.
 */
export const hasVendorRiskCandidateNoticeQuery = async (
  organizationId: number,
  userId: number,
  riskId: number,
  vendorId: number,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `SELECT EXISTS (
       SELECT 1 FROM notifications
        WHERE organization_id = :organizationId
          AND user_id = :userId
          AND type = 'vendor_risk_candidates'
          AND entity_type = 'risk'
          AND entity_id = :riskId
          AND metadata->>'vendor_id' = :vendorId::text
     ) AS notified`,
    {
      replacements: { organizationId, userId, riskId, vendorId },
      type: QueryTypes.SELECT,
    },
  )) as { notified: boolean }[];
  return rows[0]?.notified === true;
};

/**
 * Vendor risk ids already announced to THIS user for THIS risk and vendor, so
 * a new vendor risk is announced even after a vendor-level notice went out.
 * Compared in JS, like getAnnouncedModelRiskIdsQuery.
 */
export const getAnnouncedVendorRiskIdsQuery = async (
  organizationId: number,
  userId: number,
  riskId: number,
  vendorId: number,
): Promise<number[]> => {
  const rows = (await sequelize.query(
    `SELECT metadata
       FROM notifications
      WHERE organization_id = :organizationId
        AND user_id = :userId
        AND type = 'vendor_risk_candidates'
        AND entity_type = 'risk'
        AND entity_id = :riskId
        AND metadata->>'vendor_id' = :vendorId::text`,
    {
      replacements: { organizationId, userId, riskId, vendorId },
      type: QueryTypes.SELECT,
    },
  )) as { metadata: unknown }[];
  const announced = new Set<number>();
  for (const row of rows) {
    const list = ((row.metadata ?? {}) as Record<string, unknown>)["vendor_risk_ids"];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item === "number" && Number.isInteger(item)) announced.add(item);
      }
    }
  }
  return [...announced];
};

/**
 * Create notifications for multiple users (bulk)
 */
export const createBulkNotificationsQuery = async (
  bulk: IBulkNotification,
  organizationId: number,
  transaction?: Transaction,
): Promise<INotificationJSON[]> => {
  if (bulk.user_ids.length === 0) {
    return [];
  }

  // Build values for multi-row insert
  const values = bulk.user_ids
    .map(
      (_, i) =>
        `(:organization_id, :user_id_${i}, :type, :title, :message, :entity_type, :entity_id, :entity_name, :action_url, :created_by, :metadata)`,
    )
    .join(", ");

  const replacements: Record<string, any> = {
    organization_id: organizationId,
    type: bulk.type,
    title: bulk.title,
    message: bulk.message,
    entity_type: bulk.entity_type || null,
    entity_id: bulk.entity_id || null,
    entity_name: bulk.entity_name || null,
    action_url: bulk.action_url || null,
    created_by: bulk.created_by || null,
    metadata: bulk.metadata ? JSON.stringify(bulk.metadata) : null,
  };

  bulk.user_ids.forEach((userId, i) => {
    replacements[`user_id_${i}`] = userId;
  });

  const result = await sequelize.query<INotification>(
    `INSERT INTO notifications (
      organization_id, user_id, type, title, message, entity_type, entity_id,
      entity_name, action_url, created_by, metadata
    ) VALUES ${values} RETURNING *`,
    {
      replacements,
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  const created = result.map(toJSON);
  recordInAppNotifications(created, organizationId, transaction);
  return created;
};

/** The most notifications one query returns, whatever the caller asks for. */
export const NOTIFICATIONS_MAX_ROWS = 1000;

/**
 * Get notifications for a user with filters
 */
export const getNotificationsQuery = async (
  userId: number,
  organizationId: number,
  filters: INotificationFilters = {},
): Promise<{
  notifications: INotificationJSON[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}> => {
  const extraConditions: string[] = [];
  const replacements: Record<string, any> = { organizationId, userId };

  if (filters.type) {
    if (Array.isArray(filters.type)) {
      const typeList = filters.type.map((_, i) => `:type_${i}`).join(", ");
      extraConditions.push(`type IN (${typeList})`);
      filters.type.forEach((t, i) => {
        replacements[`type_${i}`] = t;
      });
    } else {
      extraConditions.push("type = :type");
      replacements.type = filters.type;
    }
  }

  if (filters.entity_type) {
    extraConditions.push("entity_type = :entity_type");
    replacements.entity_type = filters.entity_type;
  }

  if (filters.entity_id) {
    extraConditions.push("entity_id = :entity_id");
    replacements.entity_id = filters.entity_id;
  }

  if (filters.is_read !== undefined) {
    extraConditions.push("is_read = :is_read");
    replacements.is_read = filters.is_read;
  }

  if (filters.from_date) {
    extraConditions.push("created_at >= :from_date");
    replacements.from_date = filters.from_date;
  }

  if (filters.to_date) {
    extraConditions.push("created_at <= :to_date");
    replacements.to_date = filters.to_date;
  }

  const limit = Math.min(Math.max(filters.limit || 50, 1), NOTIFICATIONS_MAX_ROWS);
  const offset = Math.max(filters.offset || 0, 0);
  replacements.limit = limit;
  replacements.offset = offset;

  const result = await sequelize.query<INotification & { total_count: string }>(
    `SELECT *, COUNT(*) OVER()::text AS total_count FROM notifications
     WHERE organization_id = :organizationId AND user_id = :userId
       ${extraConditions.length > 0 ? `AND ${extraConditions.join(" AND ")}` : ""}
     ORDER BY created_at DESC, id DESC
     LIMIT :limit OFFSET :offset`,
    {
      replacements,
      type: QueryTypes.SELECT,
    },
  );

  // The window count rides on the rows, so a page past the end has none.
  let total = parseInt(result[0]?.total_count ?? "0", 10);
  if (result.length === 0 && offset > 0) {
    const [countRow] = await sequelize.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notifications
       WHERE organization_id = :organizationId AND user_id = :userId
         ${extraConditions.length > 0 ? `AND ${extraConditions.join(" AND ")}` : ""}`,
      { replacements, type: QueryTypes.SELECT },
    );
    total = parseInt(countRow?.count ?? "0", 10);
  }
  const notifications = result.map((row) => {
    const { total_count: _totalCount, ...notification } = row;
    return toJSON(notification as INotification);
  });
  return {
    notifications,
    total,
    limit,
    offset,
    hasMore: offset + notifications.length < total,
  };
};

/**
 * Get notification summary for bell icon
 * Uses a single query to avoid race conditions between count and recent list
 */
export const getNotificationSummaryQuery = async (
  userId: number,
  organizationId: number,
): Promise<INotificationSummary> => {
  // Single query with CTE to get both counts and recent notifications atomically
  const result = await sequelize.query<
    INotification & { unread_count: string; total_count: string }
  >(
    `WITH counts AS (
      SELECT
        COUNT(*) FILTER (WHERE is_read = FALSE) AS unread_count,
        COUNT(*) AS total_count
      FROM notifications
      WHERE organization_id = :organizationId AND user_id = :userId
    ),
    recent AS (
      SELECT * FROM notifications
      WHERE organization_id = :organizationId AND user_id = :userId
      ORDER BY created_at DESC
      LIMIT 10
    )
    SELECT r.*, c.unread_count, c.total_count
    FROM recent r
    CROSS JOIN counts c`,
    {
      replacements: { organizationId, userId },
      type: QueryTypes.SELECT,
    },
  );

  // Extract counts from first row (all rows have same counts due to CROSS JOIN)
  const unreadCount = parseInt(result[0]?.unread_count || "0", 10);
  const totalCount = parseInt(result[0]?.total_count || "0", 10);

  // Map notifications (exclude the count fields from the notification objects)
  const recentNotifications = result.map((row) => {
    const { unread_count, total_count, ...notification } = row;
    return toJSON(notification as INotification);
  });

  return {
    unread_count: unreadCount,
    total_count: totalCount,
    recent_notifications: recentNotifications,
  };
};

/**
 * Get a single notification by ID
 */
export const getNotificationByIdQuery = async (
  notificationId: number,
  userId: number,
  organizationId: number,
): Promise<INotificationJSON | null> => {
  const result = await sequelize.query<INotification>(
    `SELECT * FROM notifications
     WHERE organization_id = :organizationId AND id = :notificationId AND user_id = :userId`,
    {
      replacements: { organizationId, notificationId, userId },
      type: QueryTypes.SELECT,
    },
  );

  if (result.length === 0) {
    return null;
  }

  return toJSON(result[0]);
};

/**
 * Mark a notification as read
 */
export const markNotificationAsReadQuery = async (
  notificationId: number,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<INotificationJSON | null> => {
  const result = await sequelize.query<INotification>(
    `UPDATE notifications
     SET is_read = TRUE, read_at = NOW()
     WHERE organization_id = :organizationId AND id = :notificationId AND user_id = :userId
     RETURNING *`,
    {
      replacements: { organizationId, notificationId, userId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  if (result.length === 0) {
    return null;
  }

  return toJSON(result[0]);
};

/**
 * Mark all notifications as read for a user
 */
export const markAllNotificationsAsReadQuery = async (
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  // Use RETURNING to count affected rows reliably across PostgreSQL
  const result = await sequelize.query<{ id: number }>(
    `UPDATE notifications
     SET is_read = TRUE, read_at = NOW()
     WHERE organization_id = :organizationId AND user_id = :userId AND is_read = FALSE
     RETURNING id`,
    {
      replacements: { organizationId, userId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.length;
};

/**
 * Delete a notification
 */
export const deleteNotificationQuery = async (
  notificationId: number,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  // Use RETURNING to check if row was deleted
  const result = await sequelize.query<{ id: number }>(
    `DELETE FROM notifications
     WHERE organization_id = :organizationId AND id = :notificationId AND user_id = :userId
     RETURNING id`,
    {
      replacements: { organizationId, notificationId, userId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.length > 0;
};

/**
 * Delete all read notifications older than a certain date
 * Used for cleanup
 */
export const deleteOldNotificationsQuery = async (
  userId: number,
  olderThan: Date,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  // Use RETURNING to count deleted rows
  const result = await sequelize.query<{ id: number }>(
    `DELETE FROM notifications
     WHERE organization_id = :organizationId
     AND user_id = :userId
     AND is_read = TRUE
     AND created_at < :olderThan
     RETURNING id`,
    {
      replacements: { organizationId, userId, olderThan },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.length;
};

/**
 * Get unread count for a user
 */
export const getUnreadCountQuery = async (
  userId: number,
  organizationId: number,
): Promise<number> => {
  const result = await sequelize.query<{ count: string }>(
    `SELECT COUNT(*) as count FROM notifications
     WHERE organization_id = :organizationId AND user_id = :userId AND is_read = FALSE`,
    {
      replacements: { organizationId, userId },
      type: QueryTypes.SELECT,
    },
  );

  return parseInt(result[0]?.count || "0", 10);
};

/**
 * Delete notifications by entity (when entity is deleted)
 */
export const deleteNotificationsByEntityQuery = async (
  entityType: NotificationEntityType,
  entityId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  // Use RETURNING to count deleted rows
  const result = await sequelize.query<{ id: number }>(
    `DELETE FROM notifications
     WHERE organization_id = :organizationId AND entity_type = :entityType AND entity_id = :entityId
     RETURNING id`,
    {
      replacements: { organizationId, entityType, entityId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.length;
};

/**
 * Batched deleteNotificationsByEntityQuery: one org-scoped DELETE for many
 * entities of one type.
 */
export const deleteNotificationsByEntitiesQuery = async (
  entityType: NotificationEntityType,
  entityIds: number[],
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  if (entityIds.length === 0) return;
  await sequelize.query(
    `DELETE FROM notifications
     WHERE organization_id = :organizationId AND entity_type = :entityType AND entity_id IN (:entityIds)`,
    {
      replacements: { organizationId, entityType, entityIds },
      transaction,
    },
  );
};
