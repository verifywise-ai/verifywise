/**
 * The signed-in user's notifications under /api/v1: one page per request with
 * the total. The legacy GET /api/notifications keeps its plain array (ADR
 * 0001); every other notification route stays on the legacy router.
 */
import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import { getNotificationsPage } from "../../controllers/notification.ctrl";

const router = express.Router();

router.get("/", authenticateJWT, getNotificationsPage);

export default router;
