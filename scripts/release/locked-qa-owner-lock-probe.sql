-- One-time Staging-only proof. Install only on ibclzdkxiozbzmniiygv.
-- No DML, role membership, new credentials or grants on the target schema/table.
BEGIN;
SET LOCAL lock_timeout='150ms';
SET LOCAL statement_timeout='5s';
CREATE SCHEMA fq_owner_init_probe_20261222 AUTHORIZATION freight_qa_rc20261110_runner;
SET LOCAL ROLE freight_qa_rc20261110_runner;
REVOKE ALL ON SCHEMA fq_owner_init_probe_20261222 FROM PUBLIC;
CREATE FUNCTION fq_owner_init_probe_20261222.lock_probe(mode text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $probe$
DECLARE holder_pid integer; holder_count integer;
BEGIN
  IF session_user <> 'fq_staging_qa_lock'
     OR current_user <> 'freight_qa_rc20261110_runner'
     OR current_database() <> 'postgres'
     OR current_setting('transaction_read_only') <> 'off' THEN
    RAISE EXCEPTION 'OWNER_LOCK_PROBE_SCOPE_DENIED';
  END IF;
  IF mode='holder' THEN
    IF NOT pg_try_advisory_xact_lock(hashtextextended('freight:backup:maintenance:v1:freight_qa_rc20261110',0)) THEN
      RAISE EXCEPTION 'OWNER_LOCK_PROBE_MAINTENANCE_BUSY';
    END IF;
    LOCK TABLE freight_qa_rc20261110.settings IN SHARE ROW EXCLUSIVE MODE NOWAIT;
    PERFORM pg_sleep(12);
    RETURN 'HOLDER:' || pg_backend_pid()::text;
  ELSIF mode='challenger' THEN
    SELECT count(*)::integer, min(pid) INTO holder_count, holder_pid
    FROM pg_locks
    WHERE relation='freight_qa_rc20261110.settings'::regclass
      AND locktype='relation' AND granted AND pg_locks.mode='ShareRowExclusiveLock'
      AND pid<>pg_backend_pid();
    IF holder_count=0 THEN RETURN 'WAIT'; END IF;
    IF holder_count<>1 THEN RAISE EXCEPTION 'OWNER_LOCK_PROBE_HOLDER_AMBIGUOUS'; END IF;
    BEGIN
      LOCK TABLE freight_qa_rc20261110.settings IN ROW EXCLUSIVE MODE NOWAIT;
      RAISE EXCEPTION 'OWNER_LOCK_PROBE_CHALLENGER_UNEXPECTEDLY_ADMITTED';
    EXCEPTION WHEN lock_not_available THEN
      RETURN 'CONFLICT:' || holder_pid::text || ':' || pg_backend_pid()::text || ':55P03';
    END;
  END IF;
  RAISE EXCEPTION 'OWNER_LOCK_PROBE_INVALID_MODE';
END
$probe$;
REVOKE ALL ON FUNCTION fq_owner_init_probe_20261222.lock_probe(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA fq_owner_init_probe_20261222 TO fq_staging_qa_lock;
GRANT EXECUTE ON FUNCTION fq_owner_init_probe_20261222.lock_probe(text) TO fq_staging_qa_lock;
COMMIT;
