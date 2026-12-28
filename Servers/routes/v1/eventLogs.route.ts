/**
 * Event logs under /api/v1: one page per request, with the total and a
 * server-side sort. The legacy GET /api/logger/events keeps its plain array
 * (ADR 0001). Open to every member, like the legacy route.
 */
import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import { getEventsPage } from "../../controllers/logger.ctrl";

const router = express.Router();

router.get("/", authenticateJWT, getEventsPage);

export default router;
