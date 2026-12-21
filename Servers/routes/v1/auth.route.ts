import express from "express";
const router = express.Router();
import authenticateJWT from "../../middleware/auth.middleware";
import { getAuthSession, logoutUser } from "../../controllers/user.ctrl";

// Browser session bootstrap: the SPA reads its identity from here because the
// access token is an httpOnly cookie. Deleting the session logs the user out.
router.get("/session", authenticateJWT, getAuthSession);
router.delete("/session", logoutUser);

export default router;
