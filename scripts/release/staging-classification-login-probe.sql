-- Inspect the scoped login and its catalog grants. The adapter bodies have a separate release review.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '2500ms';
SET LOCAL lock_timeout = '500ms';
SET LOCAL search_path = pg_catalog;

WITH writer AS (
  SELECT * FROM pg_roles WHERE rolname = session_user
), scopes AS (
  SELECT to_regnamespace('freight_qa_rc20261110') AS data_schema,
         to_regnamespace('freight_qa_rc20261110_classification') AS classification_schema
), resources AS (
  SELECT c.oid, c.relkind, c.relowner, names.name
  FROM unnest(ARRAY[
    'freight_qa_rc20261110.accounts',
    'freight_qa_rc20261110.settings',
    'freight_qa_rc20261110.sessions',
    'freight_qa_rc20261110.owner_register_execution',
    'freight_qa_rc20261110.portal_feedback_requests',
    'freight_qa_rc20261110.portal_feedback_events'
  ]) AS names(name)
  LEFT JOIN pg_class c ON c.oid = to_regclass(names.name)
), routines AS (
  SELECT p.oid, p.proowner, p.prosecdef, p.proconfig, p.proacl, owner.rolcanlogin,
         owner.rolsuper, owner.rolbypassrls
  FROM unnest(ARRAY[
    'freight_qa_rc20261110_classification.authorize(text)',
    'freight_qa_rc20261110_classification.lock_execution(text,text)',
    'freight_qa_rc20261110_classification.read_policy(text,text)',
    'freight_qa_rc20261110_classification.save_and_audit(text,uuid,text,text,text)'
  ]) AS names(signature)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(names.signature)
  LEFT JOIN pg_roles owner ON owner.oid = p.proowner
)
SELECT
  session_user = 'fq_staging_classification_writer'
    AND current_user = session_user
    AND current_database() = 'postgres'
    AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
    AND current_setting('transaction_read_only') = 'on'
    AND writer.rolcanlogin AND NOT (
      writer.rolsuper OR writer.rolcreaterole OR writer.rolcreatedb OR
      writer.rolreplication OR writer.rolbypassrls OR writer.rolinherit
    )
    AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = writer.oid)
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members membership
      JOIN pg_roles member ON member.oid = membership.member
      WHERE membership.roleid = writer.oid
        AND (member.rolname <> 'postgres' OR membership.inherit_option OR membership.set_option)
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_shdepend dependency
      WHERE dependency.refclassid = 'pg_authid'::regclass AND dependency.refobjid = writer.oid
        AND dependency.deptype = 'o'
        AND (dependency.dbid = 0 OR dependency.dbid = (SELECT oid FROM pg_database WHERE datname = current_database()))
    ) AS login_ok,
  COALESCE(
    has_schema_privilege(writer.oid, scopes.data_schema, 'USAGE')
    AND NOT has_schema_privilege(writer.oid, scopes.data_schema, 'CREATE')
    AND has_schema_privilege(writer.oid, scopes.classification_schema, 'USAGE')
    AND NOT has_schema_privilege(writer.oid, scopes.classification_schema, 'CREATE')
    AND NOT has_database_privilege(writer.oid, current_database(), 'CREATE')
    AND (SELECT bool_and(COALESCE(
      resource.relkind = 'r' AND resource.relowner <> writer.oid
      AND NOT has_table_privilege(writer.oid, resource.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(writer.oid, resource.oid, 'INSERT,UPDATE,REFERENCES')
      AND (resource.name NOT IN ('freight_qa_rc20261110.sessions', 'freight_qa_rc20261110.settings')
        OR NOT has_any_column_privilege(writer.oid, resource.oid, 'SELECT')),
      false
    )) FROM resources resource), false
  ) AS resource_grants_ok,
  COALESCE((SELECT bool_and(COALESCE(
    routine.oid IS NOT NULL AND routine.proowner <> writer.oid AND routine.prosecdef
    AND NOT (routine.rolcanlogin OR routine.rolsuper OR routine.rolbypassrls)
    AND EXISTS (SELECT 1 FROM unnest(routine.proconfig) setting WHERE setting ~ '^search_path=pg_catalog, *pg_temp$')
    AND has_function_privilege(writer.oid, routine.oid, 'EXECUTE')
    AND NOT has_function_privilege(writer.oid, routine.oid, 'EXECUTE WITH GRANT OPTION')
    AND NOT EXISTS (
      SELECT 1 FROM aclexplode(COALESCE(routine.proacl, acldefault('f', routine.proowner))) grant_entry
      WHERE grant_entry.grantee = 0 AND grant_entry.privilege_type = 'EXECUTE'
    )
    AND NOT EXISTS (SELECT 1 FROM pg_roles role
      WHERE role.rolname IN ('anon', 'authenticated', 'service_role')
        AND has_function_privilege(role.oid, routine.oid, 'EXECUTE')),
    false
  )) FROM routines routine), false) AS adapter_grants_ok
FROM writer CROSS JOIN scopes \gset
ROLLBACK;

\if :login_ok
  \echo STAGING_CLASSIFICATION_LOGIN_VERIFIED
\else
  \echo STAGING_CLASSIFICATION_LOGIN_SCOPE_INVALID
  SELECT 1/0;
\endif
\if :resource_grants_ok
\else
  \echo STAGING_CLASSIFICATION_RESOURCE_GRANTS_INVALID
  SELECT 1/0;
\endif
\if :adapter_grants_ok
  \echo STAGING_CLASSIFICATION_CATALOG_GRANTS_VERIFIED
\else
  \echo STAGING_CLASSIFICATION_ADAPTER_GRANTS_INVALID
  SELECT 1/0;
\endif
