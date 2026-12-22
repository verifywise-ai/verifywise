-- Release preflight (v2.6.4 -> develop): run on production BEFORE deploying.
-- Read-only. The backup is in release-preflight-backup-2026-10-29.sql.

-- 1. Migration 20261024110000 (intake forms left -> center).
--    Every form counted here will be re-aligned to center; there is no undo.
SELECT organization_id, count(*) AS left_aligned_forms
  FROM verifywise.intake_forms
 WHERE design_settings->>'alignment' = 'left'
 GROUP BY organization_id
 ORDER BY organization_id;

-- 2. Migration 20261024001244 (remove seeded Data Governance from demo projects).
--    Same filter as the migration. Expect only demo organizations here.
WITH seeded AS (
  SELECT pf.id, pf.project_id, p.organization_id
    FROM verifywise.projects_frameworks pf
    JOIN verifywise.projects p ON p.id = pf.project_id
   WHERE pf.framework_id = 16
     AND pf.is_demo IS TRUE
     AND p.is_demo IS TRUE
     AND EXISTS (
       SELECT 1 FROM verifywise.data_governance_practices dp
        WHERE dp.projects_frameworks_id = pf.id)
     AND NOT EXISTS (
       SELECT 1 FROM verifywise.data_governance_practices dp
        WHERE dp.projects_frameworks_id = pf.id
          AND dp.created_at IS DISTINCT FROM p.created_at)
     AND NOT EXISTS (
       SELECT 1 FROM verifywise.data_governance_practices dp
         JOIN verifywise.data_governance_practices__risks r ON r.practice_id = dp.id
        WHERE dp.projects_frameworks_id = pf.id)
     AND NOT EXISTS (
       SELECT 1 FROM verifywise.data_governance_practices dp
         JOIN verifywise.file_entity_links fel
           ON fel.entity_id = dp.id
          AND fel.framework_type = 'data_governance'
          AND fel.entity_type = 'practice'
        WHERE dp.projects_frameworks_id = pf.id)
)
SELECT organization_id, count(*) AS demo_projects_losing_data_governance
  FROM seeded
 GROUP BY organization_id
 ORDER BY organization_id;

