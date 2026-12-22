-- Release preflight backup: run on production right before the deploy, after the check looked right.
-- 3. Backup so the alignment change can be undone per form (writes a table).
CREATE TABLE IF NOT EXISTS verifywise.intake_forms_design_backup_20261029 AS
SELECT id, organization_id, design_settings, now() AS backed_up_at
  FROM verifywise.intake_forms;

-- Restore one form later, if a customer wants left back:
-- UPDATE verifywise.intake_forms f
--    SET design_settings = b.design_settings
--   FROM verifywise.intake_forms_design_backup_20261029 b
--  WHERE f.id = b.id AND f.id = <form id>;
