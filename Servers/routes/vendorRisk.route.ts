import express from "express";
const router = express.Router();

import {
  createVendorRisk,
  deleteVendorRiskById,
  getAllVendorRisks,
  getVendorRiskById,
  updateVendorRiskById,
  getAllVendorRisksAllProjects,
  getAllVendorRisksByVendorId,
  getVendorRisksByFrameworkId,
} from "../controllers/vendorRisk.ctrl";

import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import { requireProjectAccess } from "../middleware/projectAccess.middleware";

const useCaseReadGuard = requireProjectAccess("id");

/**
 * The vendor risks of a use case: for a user who may read that use case. An id
 * with no number in it (a plugin-sourced one) names no use case, and the
 * handler answers it with an empty list as before.
 */
const requireUseCaseReadAccess: express.RequestHandler = (req, res, next) =>
  Number.isNaN(parseInt(String(req.params.id), 10)) ? next() : useCaseReadGuard(req, res, next);

// GET requests
router.get("/by-projid/:id", authenticateJWT, requireUseCaseReadAccess, getAllVendorRisks);
router.get("/by-vendorid/:id", authenticateJWT, getAllVendorRisksByVendorId);
router.get("/by-frameworkid/:id", authenticateJWT, getVendorRisksByFrameworkId);
router.get("/all", authenticateJWT, getAllVendorRisksAllProjects);
router.get("/:id", authenticateJWT, getVendorRiskById);

// POST, PUT, DELETE requests
router.post("/", authenticateJWT, authorize("vendor.edit"), createVendorRisk);
router.patch("/:id", authenticateJWT, authorize("vendor.edit"), updateVendorRiskById);
router.delete("/:id", authenticateJWT, authorize("vendor.edit"), deleteVendorRiskById);

export default router;
