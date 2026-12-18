-- Sets up the database that keeps a copy of the AI Gateway's log seals
-- (LOG_SEAL_ANCHOR_DATABASE_URL). Run it on that database, never on the
-- VerifyWise one, as a role the gateway does not use:
--
--   psql "<owner connection>" -v anchor_role=gateway_anchor -f log_seal_anchor.sql
--
-- anchor_role is the role in LOG_SEAL_ANCHOR_DATABASE_URL. It must already
-- exist and must not own the table: it may only insert and read copies, so
-- the copies stay as they were written even when the gateway's own database
-- is changed. Keep the owner's credentials away from the gateway's operators.

CREATE TABLE IF NOT EXISTS log_seal_anchors (
    organization_id integer NOT NULL,
    log_type text NOT NULL,
    seq integer NOT NULL,
    seal_hash char(64) NOT NULL,
    last_created_at timestamptz NOT NULL,
    anchored_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, log_type, seq)
);

-- Refuses changes from every role but a superuser, as a second line behind
-- the grants below.
CREATE OR REPLACE FUNCTION log_seal_anchors_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'log_seal_anchors is append-only';
END
$$;

DROP TRIGGER IF EXISTS log_seal_anchors_no_change ON log_seal_anchors;
CREATE TRIGGER log_seal_anchors_no_change
BEFORE UPDATE OR DELETE ON log_seal_anchors
FOR EACH ROW EXECUTE FUNCTION log_seal_anchors_append_only();

DROP TRIGGER IF EXISTS log_seal_anchors_no_truncate ON log_seal_anchors;
CREATE TRIGGER log_seal_anchors_no_truncate
BEFORE TRUNCATE ON log_seal_anchors
FOR EACH STATEMENT EXECUTE FUNCTION log_seal_anchors_append_only();

REVOKE ALL ON log_seal_anchors FROM PUBLIC;
GRANT SELECT, INSERT ON log_seal_anchors TO :"anchor_role";
