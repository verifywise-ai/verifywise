import express from "express";
const router = express.Router();
import authenticateJWT from "../../middleware/auth.middleware";
import { getAuthSession } from "../../controllers/user.ctrl";

// Browser session bootstrap: the SPA reads its identity from here because the
// access token is an httpOnly cookie. Logging out stays on POST
// /api/users/logout: the refresh_token cookie is only sent under /api/users,
// so a logout here could not revoke it.
router.get("/session", authenticateJWT, getAuthSession);

export default router;
