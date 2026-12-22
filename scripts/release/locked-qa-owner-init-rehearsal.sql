-- Run exclusively in Supabase freight-quotes-staging (ibclzdkxiozbzmniiygv).
-- Empty, unreleased QA namespace only. Rehearsal always rolls back.
BEGIN;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '150ms';
SET LOCAL idle_in_transaction_session_timeout = '5s';
SET LOCAL ROLE freight_qa_rc20261110_runner;
SET LOCAL search_path=pg_catalog;
LOCK TABLE freight_qa_rc20261110.settings IN SHARE ROW EXCLUSIVE MODE NOWAIT;
DO $owner_stage_rehearsal$
DECLARE
  marker constant text := 'task-classification-storage-version';
  before_hash text;
  after_hash text;
  changed bigint;
BEGIN
  IF current_user <> 'freight_qa_rc20261110_runner'
     OR COALESCE(has_table_privilege(current_user,
       (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='freight' AND c.relname='settings'),'INSERT,UPDATE,DELETE'),true) THEN
    RAISE EXCEPTION 'FQ_STAGE_ROLE_SCOPE_UNVERIFIED';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('freight:backup:maintenance:v1:freight_qa_rc20261110',0)) THEN
    RAISE EXCEPTION 'FQ_STAGE_MAINTENANCE_BUSY';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid()
     AND locktype='relation' AND granted AND mode='ShareRowExclusiveLock'
     AND relation='freight_qa_rc20261110.settings'::regclass) THEN
    RAISE EXCEPTION 'FQ_STAGE_TABLE_LOCK_UNVERIFIED';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='freight_qa_rc20261110.settings'::regclass
             AND NOT tgisinternal AND tgenabled<>'D') THEN
    RAISE EXCEPTION 'FQ_STAGE_SETTINGS_HAS_ENABLED_TRIGGER';
  END IF;
  IF row_security_active('freight_qa_rc20261110.settings'::regclass)
     OR EXISTS (SELECT 1 FROM pg_class WHERE oid='freight_qa_rc20261110.settings'::regclass
             AND (relkind<>'r' OR relforcerowsecurity OR pg_get_userbyid(relowner)<>current_user))
     OR EXISTS (SELECT 1 FROM pg_rewrite WHERE ev_class='freight_qa_rc20261110.settings'::regclass AND rulename<>'_RETURN')
     OR EXISTS (SELECT 1 FROM pg_inherits
             WHERE inhparent='freight_qa_rc20261110.settings'::regclass
                OR inhrelid='freight_qa_rc20261110.settings'::regclass) THEN
    RAISE EXCEPTION 'FQ_STAGE_SETTINGS_VISIBILITY_UNVERIFIED';
  END IF;
  IF EXISTS (SELECT 1 FROM freight_qa_rc20261110.settings WHERE key=marker
      OR left(key,length('fast-release-policy:'))='fast-release-policy:'
      OR left(key,length('task-classification:'))='task-classification:'
      OR left(key,length('owner-dispatch-journal:v1:'))='owner-dispatch-journal:v1:') THEN
    RAISE EXCEPTION 'FQ_STAGE_CLASSIFICATION_NAMESPACE_NOT_EMPTY';
  END IF;
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(key,value)
    ORDER BY key)::text,'[]'),'UTF8')),'hex') INTO before_hash
    FROM freight_qa_rc20261110.settings;
  INSERT INTO freight_qa_rc20261110.settings(key,value) VALUES(marker,'legacy');
  UPDATE freight_qa_rc20261110.settings SET value='frozen-legacy' WHERE key=marker AND value='legacy';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>1 THEN RAISE EXCEPTION 'FQ_STAGE_FREEZE_MISMATCH'; END IF;
  -- The independently checked source, target and dispatch namespaces are
  -- empty and cannot change under the same lock. Move thus relocates 0 rows.
  UPDATE freight_qa_rc20261110.settings SET value='frozen-standard' WHERE key=marker AND value='frozen-legacy';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>1 THEN RAISE EXCEPTION 'FQ_STAGE_MOVE_MISMATCH'; END IF;
  UPDATE freight_qa_rc20261110.settings SET value='1' WHERE key=marker AND value='frozen-standard';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>1 THEN RAISE EXCEPTION 'FQ_STAGE_ACTIVATION_MISMATCH'; END IF;
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(key,value)
    ORDER BY key)::text,'[]'),'UTF8')),'hex') INTO after_hash
    FROM freight_qa_rc20261110.settings WHERE key<>marker;
  IF after_hash IS DISTINCT FROM before_hash THEN RAISE EXCEPTION 'FQ_STAGE_NON_MARKER_ROWS_CHANGED'; END IF;
END
$owner_stage_rehearsal$;
SELECT 'FQ_STAGE_OWNER_ROLLBACK_REHEARSAL' AS proof,
       count(*) FILTER (WHERE value='1') AS exact_marker_inside_transaction
FROM freight_qa_rc20261110.settings
WHERE key='task-classification-storage-version';
ROLLBACK;
