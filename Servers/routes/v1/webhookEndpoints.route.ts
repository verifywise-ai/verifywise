/**
 * /api/v1/webhook-endpoints: the addresses an organization's events are sent to.
 *
 *   GET    /                     the endpoints
 *   GET    /event-types          the events an endpoint can pick
 *   GET    /:id                  one endpoint
 *   POST   /                     adds one; the answer holds its secret, which is not shown again
 *   PATCH  /:id                  changes the fields sent; `status` pauses it or turns it on
 *   DELETE /:id                  deletes it with its deliveries
 *   POST   /:id/secret           replaces the secret; the old one stays valid for 24 hours
 *   DELETE /:id/previous-secret  ends the old secret now
 *   POST   /:id/test             sends a test message, also while the endpoint is off
 *   GET    /:id/deliveries       the delivery log
 *   GET    /:id/deliveries/:deliveryId         one delivery with its body and attempts
 *   POST   /:id/deliveries/:deliveryId/resend  sends it again, with the same id and body
 *   POST   /:id/deliveries/resend-failed       sends again what failed in the last `days` days
 *
 * While webhooks are off for the organization (webhookSettings.route.ts), adding, turning on,
 * testing and resending answer 409 with `webhooks_off`.
 *
 * Header values are never returned. No answer may be stored, as two of them hold a secret.
 */
import express from "express";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookDelivery,
  getWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  listWebhookEventTypes,
  replaceWebhookSecret,
  resendFailedWebhookDeliveries,
  resendWebhookDelivery,
  sendWebhookTest,
  stopPreviousWebhookSecret,
  updateWebhookEndpoint,
} from "../../controllers/webhookEndpoint.ctrl";
import authorize from "../../middleware/accessControl.middleware";
import authenticateJWT from "../../middleware/auth.middleware";
import { noStore } from "../../middleware/noStore.middleware";
import { webhookResendLimiter, webhookTestLimiter } from "../../middleware/rateLimit.middleware";

const router = express.Router();

router.use(noStore);

router.get("/", authenticateJWT, authorize("webhooks.admin"), listWebhookEndpoints);
router.get("/event-types", authenticateJWT, authorize("webhooks.admin"), listWebhookEventTypes);
router.get("/:id", authenticateJWT, authorize("webhooks.admin"), getWebhookEndpoint);
router.post("/", authenticateJWT, authorize("webhooks.admin"), createWebhookEndpoint);
router.patch("/:id", authenticateJWT, authorize("webhooks.admin"), updateWebhookEndpoint);
router.delete("/:id", authenticateJWT, authorize("webhooks.admin"), deleteWebhookEndpoint);
router.post("/:id/secret", authenticateJWT, authorize("webhooks.admin"), replaceWebhookSecret);
router.delete(
  "/:id/previous-secret",
  authenticateJWT,
  authorize("webhooks.admin"),
  stopPreviousWebhookSecret,
);
router.post(
  "/:id/test",
  authenticateJWT,
  authorize("webhooks.admin"),
  webhookTestLimiter,
  sendWebhookTest,
);
router.get("/:id/deliveries", authenticateJWT, authorize("webhooks.admin"), listWebhookDeliveries);
router.get(
  "/:id/deliveries/:deliveryId",
  authenticateJWT,
  authorize("webhooks.admin"),
  getWebhookDelivery,
);
router.post(
  "/:id/deliveries/resend-failed",
  authenticateJWT,
  authorize("webhooks.admin"),
  webhookResendLimiter,
  resendFailedWebhookDeliveries,
);
router.post(
  "/:id/deliveries/:deliveryId/resend",
  authenticateJWT,
  authorize("webhooks.admin"),
  webhookResendLimiter,
  resendWebhookDelivery,
);

export default router;
