/**
 * /api/v1/webhook-settings: webhooks on or off for the whole organization.
 *
 *   GET    /    `{ enabled }`; off until an Admin turns them on
 *   PATCH  /    `{ enabled }`; turning off cancels what waits to be sent
 */
import express from "express";
import { getWebhookSettings, updateWebhookSettings } from "../../controllers/webhookEndpoint.ctrl";
import authorize from "../../middleware/accessControl.middleware";
import authenticateJWT from "../../middleware/auth.middleware";
import { noStore } from "../../middleware/noStore.middleware";

const router = express.Router();

router.use(noStore);

router.get("/", authenticateJWT, authorize("webhooks.admin"), getWebhookSettings);
router.patch("/", authenticateJWT, authorize("webhooks.admin"), updateWebhookSettings);

export default router;
