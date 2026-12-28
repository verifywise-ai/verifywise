import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  NOTIFICATIONS_MAX_ROWS,
  getNotificationsQuery,
  getNotificationSummaryQuery,
  markNotificationAsReadQuery,
  markAllNotificationsAsReadQuery,
  deleteNotificationQuery,
  getUnreadCountQuery,
} from "../utils/notification.utils";
import { INotificationFilters, NotificationType } from "../domain.layer/interfaces/i.notification";
import { logStructured } from "../utils/logger/fileLogger";
import { parseLimitOffset } from "../utils/pagination.utils";

// Store active SSE connections
// Key: `${organizationId}:${userId}`
// Value: Connection metadata with Response object
interface ConnectionData {
  response: Response;
  organizationId: number;
  userId: number;
  connectedAt: Date;
}

const connections = new Map<string, ConnectionData>();

/**
 * SSE endpoint - establishes persistent connection for real-time notifications
 * GET /api/notifications/stream
 */
export const streamNotifications = async (req: Request, res: Response): Promise<void> => {
  const { userId, organizationId } = req;

  if (!userId || !organizationId) {
    logStructured(
      "error",
      "Missing userId or organizationId for SSE connection",
      "streamNotifications",
      "notification.ctrl.ts",
    );
    res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
    return;
  }

  try {
    // Note: authenticateJWT already verified the user belongs to the organization,
    // so we can trust req.userId and req.organizationId here.

    const connectionKey = `${organizationId}:${userId}`;

    // Close existing connection for this user if any (prevents connection accumulation)
    const existingConnection = connections.get(connectionKey);
    if (existingConnection) {
      try {
        existingConnection.response.end();
      } catch {
        // Previous connection may already be closed
      }
      connections.delete(connectionKey);
    }

    // Setup SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no"); // Disable nginx buffering

    // SECURITY: Store connection with tenant validation data
    connections.set(connectionKey, {
      response: res,
      organizationId: organizationId,
      userId: userId,
      connectedAt: new Date(),
    });

    // Start cleanup interval on first connection
    startCleanupInterval();

    logStructured(
      "successful",
      `SSE connection established: ${connectionKey}`,
      "streamNotifications",
      "notification.ctrl.ts",
    );

    // Send initial connection success message
    res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

    // Send heartbeat every 30 seconds to keep connection alive
    const heartbeatInterval = setInterval(() => {
      try {
        res.write(`: heartbeat\n\n`);
      } catch (error) {
        clearInterval(heartbeatInterval);
      }
    }, 30000);

    // Cleanup on disconnect
    req.on("close", () => {
      clearInterval(heartbeatInterval);
      connections.delete(connectionKey);
      logStructured(
        "successful",
        `SSE connection closed: ${connectionKey}`,
        "streamNotifications",
        "notification.ctrl.ts",
      );
    });
  } catch (error) {
    logStructured(
      "error",
      `Error establishing SSE connection: ${error}`,
      "streamNotifications",
      "notification.ctrl.ts",
    );
    res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
};

/**
 * Get connection by key (used by Redis subscriber)
 */
export const getConnection = (key: string): ConnectionData | undefined => {
  return connections.get(key);
};

/**
 * Get all active connections (for debugging)
 */
export const getActiveConnections = (): number => {
  return connections.size;
};

/**
 * Periodic cleanup of stale connections (optional safety measure)
 * Only starts when first connection is made to avoid running during tests
 */
let cleanupIntervalStarted = false;

const startCleanupInterval = (): void => {
  if (cleanupIntervalStarted) return;
  cleanupIntervalStarted = true;

  setInterval(() => {
    const now = Date.now();
    const staleThreshold = 3600000; // 1 hour

    for (const [key, data] of connections.entries()) {
      if (now - data.connectedAt.getTime() > staleThreshold) {
        logStructured(
          "processing",
          `Cleaning up stale connection: ${key}`,
          "startCleanupInterval",
          "notification.ctrl.ts",
        );
        try {
          data.response.end();
        } catch {
          // Response may already be closed
        }
        connections.delete(key);
      }
    }
  }, 60000); // Check every minute
};

/**
 * Get notifications for the current user
 * GET /api/notifications
 */
const listNotifications = async (
  req: Request,
  res: Response,
  shape: "array" | "page",
): Promise<Response> => {
  const { userId, organizationId } = req;

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  try {
    const filters: INotificationFilters = {
      is_read:
        req.query.is_read === "true" ? true : req.query.is_read === "false" ? false : undefined,
      type: req.query.type as NotificationType | undefined,
      // The legacy list never capped limit; it now stops at the query's bound.
      ...parseLimitOffset(req.query, {
        defaultLimit: 50,
        maxLimit: shape === "page" ? 100 : NOTIFICATIONS_MAX_ROWS,
      }),
    };

    const result = await getNotificationsQuery(userId, organizationId, filters);
    return res.status(200).json(STATUS_CODE[200](shape === "page" ? result : result.notifications));
  } catch (error) {
    logStructured(
      "error",
      `Error fetching notifications: ${error}`,
      "getNotifications",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to fetch notifications")));
  }
};

/** GET /api/notifications: the legacy contract (ADR 0001), a plain array. */
export const getNotifications = (req: Request, res: Response): Promise<Response> =>
  listNotifications(req, res, "array");

/** GET /api/v1/notifications: the same list as one page with its total. */
export const getNotificationsPage = (req: Request, res: Response): Promise<Response> =>
  listNotifications(req, res, "page");

/**
 * Get notification summary (for bell icon)
 * GET /api/notifications/summary
 */
export const getNotificationSummary = async (req: Request, res: Response): Promise<Response> => {
  const { userId, organizationId } = req;

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  try {
    const summary = await getNotificationSummaryQuery(userId, organizationId);
    return res.status(200).json(STATUS_CODE[200](summary));
  } catch (error) {
    logStructured(
      "error",
      `Error fetching notification summary: ${error}`,
      "getNotificationSummary",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to fetch notification summary")));
  }
};

/**
 * Get unread count
 * GET /api/notifications/unread-count
 */
export const getUnreadCount = async (req: Request, res: Response): Promise<Response> => {
  const { userId, organizationId } = req;

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  try {
    const count = await getUnreadCountQuery(userId, organizationId);
    return res.status(200).json(STATUS_CODE[200]({ unread_count: count }));
  } catch (error) {
    logStructured(
      "error",
      `Error fetching unread count: ${error}`,
      "getUnreadCount",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to fetch unread count")));
  }
};

/**
 * Mark a notification as read
 * PATCH /api/notifications/:id/read
 */
export const markAsRead = async (req: Request, res: Response): Promise<Response> => {
  const { userId, organizationId } = req;
  const idParam = req.params.id;
  const notificationId = parseInt(Array.isArray(idParam) ? idParam[0] : idParam, 10);

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  if (isNaN(notificationId)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid notification ID")));
  }

  try {
    const notification = await markNotificationAsReadQuery(notificationId, userId, organizationId);

    if (!notification) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Notification not found")));
    }

    return res.status(200).json(STATUS_CODE[200](notification));
  } catch (error) {
    logStructured(
      "error",
      `Error marking notification as read: ${error}`,
      "markAsRead",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to mark notification as read")));
  }
};

/**
 * Mark all notifications as read
 * PATCH /api/notifications/read-all
 */
export const markAllAsRead = async (req: Request, res: Response): Promise<Response> => {
  const { userId, organizationId } = req;

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  try {
    const count = await markAllNotificationsAsReadQuery(userId, organizationId);
    return res.status(200).json(STATUS_CODE[200]({ marked_count: count }));
  } catch (error) {
    logStructured(
      "error",
      `Error marking all notifications as read: ${error}`,
      "markAllAsRead",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to mark notifications as read")));
  }
};

/**
 * Delete a notification
 * DELETE /api/notifications/:id
 */
export const deleteNotification = async (req: Request, res: Response): Promise<Response> => {
  const { userId, organizationId } = req;
  const idParam = req.params.id;
  const notificationId = parseInt(Array.isArray(idParam) ? idParam[0] : idParam, 10);

  if (!userId || !organizationId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthorized")));
  }

  if (isNaN(notificationId)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid notification ID")));
  }

  try {
    const deleted = await deleteNotificationQuery(notificationId, userId, organizationId);

    if (!deleted) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Notification not found")));
    }

    return res.status(200).json(STATUS_CODE[200]({ deleted: true }));
  } catch (error) {
    logStructured(
      "error",
      `Error deleting notification: ${error}`,
      "deleteNotification",
      "notification.ctrl.ts",
    );
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to delete notification")));
  }
};
