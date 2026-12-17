import express from "express";
import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import {
  checkSSOStatus,
  disableSSO,
  discoverSSO,
  sendSSOOptions,
  enableSSO,
  getSSOConfig,
  getSSOFeatureStatus,
  getSSOLoginMode,
  saveSSOConfig,
} from "../controllers/ssoConfig.ctrl";
import {
  addSsoDomain,
  deleteSsoDomain,
  listSsoDomains,
  verifySsoDomainHandler,
} from "../controllers/ssoDomain.ctrl";
import {
  ssoDiscoveryLimiter,
  ssoDomainVerifyLimiter,
  ssoSendOptionsLimiter,
} from "../middleware/rateLimit.middleware";
import { isSSOFeatureEnabled } from "../utils/ssoConfig.utils";

const router = express.Router();

router.get("/feature", getSSOFeatureStatus);

router.use((_req, res, next) => {
  if (!isSSOFeatureEnabled()) {
    return res.status(404).json({ message: "SSO feature is not enabled" });
  }
  return next();
});

router.get("/check-status", checkSSOStatus);
router.get("/login-mode", getSSOLoginMode);
router.post("/discover", ssoDiscoveryLimiter, discoverSSO);
router.post("/send-options", ssoSendOptionsLimiter, sendSSOOptions);

router.get("/domains", authenticateJWT, authorize("ssoConfig.admin"), listSsoDomains);
router.post("/domains", authenticateJWT, authorize("ssoConfig.admin"), addSsoDomain);
router.post(
  "/domains/:id/verify",
  authenticateJWT,
  authorize("ssoConfig.admin"),
  ssoDomainVerifyLimiter,
  verifySsoDomainHandler,
);
router.delete("/domains/:id", authenticateJWT, authorize("ssoConfig.admin"), deleteSsoDomain);

router.get("/", authenticateJWT, authorize("ssoConfig.admin"), getSSOConfig);
router.put("/", authenticateJWT, authorize("ssoConfig.admin"), saveSSOConfig);
router.put("/enable", authenticateJWT, authorize("ssoConfig.admin"), enableSSO);
router.put("/disable", authenticateJWT, authorize("ssoConfig.admin"), disableSSO);

export default router;
