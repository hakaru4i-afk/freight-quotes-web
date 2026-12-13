-- Exact staging project only, after independently approved seed provisioning.
-- Use the authorized SQL connection, never place the returned secret in output.
BEGIN READ ONLY;
SET LOCAL ROLE freight_qa_task25dec10_runner;
SELECT count(*) = 1 AND coalesce(bool_and(seed ~ '^[0-9a-f]{64}$'), false) AS seed_ready
FROM freight_qa_task25dec10.task25_support_fingerprint_seed
WHERE singleton;
ROLLBACK;
