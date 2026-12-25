import express from "express";
import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import {
  getApps,
  getApp,
  getTracked,
  trackApp,
  trackAppsBulk,
  untrackApp,
  getSettings,
  updateSettings,
} from "../controllers/aiTrustIndex.ctrl";

const router = express.Router();

router.get("/apps", authenticateJWT, getApps);
router.get("/apps/:slug", authenticateJWT, getApp);
router.get("/tracked", authenticateJWT, getTracked);
router.post("/tracked/bulk", authenticateJWT, authorize("vendor.edit"), trackAppsBulk);
router.post("/tracked", authenticateJWT, authorize("vendor.edit"), trackApp);
router.delete("/tracked/:slug", authenticateJWT, authorize("vendor.edit"), untrackApp);
router.get("/settings", authenticateJWT, authorize("aiTrustIndex.admin"), getSettings);
router.put("/settings", authenticateJWT, authorize("aiTrustIndex.admin"), updateSettings);

export default router;
