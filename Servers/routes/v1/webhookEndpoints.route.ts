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
 *
 * Header values are never returned. No answer may be stored, as two of them hold a secret.
 */
import express from "express";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookEndpoint,
  listWebhookEndpoints,
  listWebhookEventTypes,
  replaceWebhookSecret,
  stopPreviousWebhookSecret,
  updateWebhookEndpoint,
} from "../../controllers/webhookEndpoint.ctrl";
import authorize from "../../middleware/accessControl.middleware";
import authenticateJWT from "../../middleware/auth.middleware";
import { noStore } from "../../middleware/noStore.middleware";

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

export default router;
