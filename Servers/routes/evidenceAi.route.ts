import express from "express";
import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import { requireFileAccess } from "../middleware/fileAccess.middleware";
import {
  analyzeFile,
  getAnalysis,
  getQualityScores,
  getGaps,
  getSuggestions,
  applySuggestions,
} from "../controllers/evidenceAi.ctrl";

const router = express.Router();

// POST trigger AI analysis for a file
// Analysis spends AI credits and stores a result, so it needs write access to
// files (the File Manager's contribute permission) as well as file access.
router.post(
  "/analyze/:fileId",
  authenticateJWT,
  authorize("fileManager.contribute"),
  requireFileAccess("fileId"),
  analyzeFile,
);

// GET analysis results for a file
router.get("/analysis/:fileId", authenticateJWT, requireFileAccess("fileId"), getAnalysis);

// GET quality scores dashboard
router.get("/quality-scores", authenticateJWT, getQualityScores);

// GET evidence gap analysis
router.get("/gaps", authenticateJWT, getGaps);

// GET suggested control links for a file
router.get("/suggestions/:fileId", authenticateJWT, requireFileAccess("fileId"), getSuggestions);

// POST apply suggested control links
// Links count as evidence for the control, so this also takes the permission
// that attaching evidence takes.
router.post(
  "/suggestions/:fileId/apply",
  authenticateJWT,
  authorize("fileManager.contribute"),
  authorize("framework.edit"),
  requireFileAccess("fileId"),
  applySuggestions,
);

export default router;
