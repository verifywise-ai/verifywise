/**
 * Internal API routes — receives callbacks from Python services (AIGateway).
 *
 * These routes are NOT exposed to the browser. They are called by the
 * AIGateway FastAPI service using the shared internal API key.
 */

import { Router, Request, Response } from "express";
import crypto from "crypto";
import logger from "../utils/logger/fileLogger";
import {
  notifyConfigChange,
  notifyBudgetWarning,
  notifyBudgetExhausted,
  notifyGuardrailSpike,
  notifyVirtualKeyBudgetExhausted,
  notifyApprovalPending,
  notifyToolDefinitionsChanged,
} from "../services/aiGateway/aiGatewayNotifications";
import { getMonitoringConfig } from "../utils/monitoringConfig.utils";
import { getGatewayInternalKey } from "../utils/aiGatewayConfig";

const router = Router();

/**
 * Verify the request comes from an authorized internal service.
 */
function verifyInternalKey(req: Request, res: Response, next: () => void): void {
  const key = req.headers["x-internal-key"] as string;
  const internalKey = getGatewayInternalKey();
  const provided = Buffer.from(key || "", "utf8");
  const expected = Buffer.from(internalKey, "utf8");
  if (
    !internalKey ||
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(provided, expected)
  ) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

router.use(verifyInternalKey);

/**
 * POST /api/internal/ai-gateway/notify
 *
 * Dispatches notifications from the AIGateway service using the existing
 * Express notification + email infrastructure.
 */
router.post("/ai-gateway/notify", async (req: Request, res: Response) => {
  try {
    const { type, organization_id } = req.body;

    if (!type || !organization_id) {
      return res.status(400).json({ error: "type and organization_id required" });
    }

    switch (type) {
      case "config_change":
        await notifyConfigChange(organization_id, req.body.changed_by_user_id, req.body.event);
        break;

      case "budget_warning":
        await notifyBudgetWarning(organization_id, req.body.budget);
        break;

      case "budget_exhausted":
        await notifyBudgetExhausted(organization_id, req.body.budget);
        break;

      case "guardrail_spike":
        await notifyGuardrailSpike(organization_id, req.body.stats);
        break;

      case "approval_pending":
        await notifyApprovalPending(organization_id, req.body.approval);
        break;

      case "tool_definitions_changed":
        await notifyToolDefinitionsChanged(organization_id, req.body.exclude_user_id, {
          server_id: req.body.server_id,
          server_name: req.body.server_name,
          tools: req.body.tools,
          more: req.body.more,
        });
        break;

      case "virtual_key_budget_exhausted":
        await notifyVirtualKeyBudgetExhausted(
          organization_id,
          req.body.key_name,
          req.body.spend,
          req.body.limit,
        );
        break;

      default:
        return res.status(400).json({ error: `Unknown notification type: ${type}` });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error("Internal notification dispatch error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/internal/observability-config
 *
 * Returns the instance-level observability config (including the auth_header
 * secret, which is safe here because the route is guarded by the internal key).
 * Python services (EvalServer, AIGateway) call this at startup to self-configure
 * their OpenTelemetry exporters.
 */
router.get("/observability-config", async (_req: Request, res: Response) => {
  try {
    const config = await getMonitoringConfig();
    return res.status(200).json({
      enabled: config.enabled,
      otlp_endpoint: config.otlp_endpoint,
      deployment_name: config.deployment_name,
      auth_header: config.auth_header,
    });
  } catch (error) {
    logger.error("Internal observability-config error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
