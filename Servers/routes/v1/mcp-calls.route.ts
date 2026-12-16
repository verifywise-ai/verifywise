import express from "express";
import authenticateJWT from "../../middleware/auth.middleware";
import { listMcpCalls } from "../../controllers/mcpCallLog.ctrl";

const router = express.Router();

// The MCP call log (mcp/callLog.ts). Who may read which calls is decided in
// the controller from the scope asked for: an organization's Admins, or super
// admins for the deployment-wide calls.
router.get("/", authenticateJWT, listMcpCalls);

export default router;
