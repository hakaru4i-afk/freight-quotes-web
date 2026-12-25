-- Dedicated staging only. Run after exact project verification and independent
-- approval, in the protected window with no concurrent Task 2.5 jobs.
-- Gen only on the server. No secret value is returned or placed in logs.
BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '3s';
SET LOCAL ROLE freight_qa_task25dec10_runner;
-- Lock the dedicated rate ledger during initialization; never reset active counts.
LOCK TABLE freight_qa_task25dec10.support_requests IN SHARE ROW EXCLUSIVE MODE NOWAIT;
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM freight_qa_task25dec10.support_requests
      WHERE created_at > clock_timestamp() - interval '1 hour') THEN
    RAISE EXCEPTION 'TASK25_SUPPORT_SEED_ACTIVE_WINDOW';
  END IF;
  IF NOT has_schema_privilege(current_user, 'freight_qa_task25dec10', 'CREATE') THEN
    RAISE EXCEPTION 'TASK25_SUPPORT_SEED_CREATE_NOT_AUTHORIZED';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE
    rolname IN ('anon','authenticated','service_role','freight_qa_rc20261110_runner')
    AND pg_has_role(oid,current_user::regrole,'SET')) THEN
    RAISE EXCEPTION 'TASK25_SUPPORT_SEED_ROLE_NOT_ISOLATED';
  END IF;
END $guard$;
-- Intentionally no IF NOT EXISTS/UPSERT: an existing seed must never be rotated here.
CREATE TABLE freight_qa_task25dec10.task25_support_fingerprint_seed (
  singleton boolean PRIMARY KEY CHECK (singleton),
  seed text NOT NULL CHECK (seed ~ '^[0-9a-f]{64}$')
);
REVOKE ALL ON freight_qa_task25dec10.task25_support_fingerprint_seed
  FROM PUBLIC, anon, authenticated, service_role, freight_qa_rc20261110_runner;
INSERT INTO freight_qa_task25dec10.task25_support_fingerprint_seed (singleton,seed)
  VALUES (true,pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', ''));
ALTER TABLE freight_qa_task25dec10.task25_support_fingerprint_seed ENABLE ROW LEVEL SECURITY;
ALTER TABLE freight_qa_task25dec10.task25_support_fingerprint_seed FORCE ROW LEVEL SECURITY;
CREATE POLICY task25_seed_runtime_read ON freight_qa_task25dec10.task25_support_fingerprint_seed
  FOR SELECT TO freight_qa_task25dec10_runner USING (current_user='freight_qa_task25dec10_runner');
DO $guard$
BEGIN
  IF (SELECT count(*) FROM freight_qa_task25dec10.task25_support_fingerprint_seed) <> 1
     OR EXISTS (SELECT 1 FROM pg_roles WHERE
       rolname IN ('anon','authenticated','service_role','freight_qa_rc20261110_runner')
       AND has_table_privilege(oid,'freight_qa_task25dec10.task25_support_fingerprint_seed','SELECT,INSERT,UPDATE,DELETE')) THEN
    RAISE EXCEPTION 'TASK25_SUPPORT_SEED_ACL_MISMATCH';
  END IF;
END $guard$;
RESET ROLE;
COMMIT;
