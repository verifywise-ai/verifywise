/**
 * /api/v1/ai-gateway/raw-prompts: original prompts of the AI Gateway's restricted store.
 *
 *   GET  /            the stored prompts, without their text
 *   POST /:ref/read   one prompt; every reading leaves an audit ledger entry
 *
 * Only a custom role can hold the permission, and the controller checks it once more in the
 * database. No answer may be stored; app.ts sets the same header for the answers given before
 * this router is reached.
 */
import express from "express";
import { listRawPrompts, readRawPrompt } from "../../controllers/rawPrompts.ctrl";
import authorize from "../../middleware/accessControl.middleware";
import authenticateJWT from "../../middleware/auth.middleware";
import { noStore } from "../../middleware/noStore.middleware";

const router = express.Router();

router.use(noStore);

router.get("/", authenticateJWT, authorize("gatewayRawPrompts.read"), listRawPrompts);
router.post("/:ref/read", authenticateJWT, authorize("gatewayRawPrompts.read"), readRawPrompt);

export default router;
