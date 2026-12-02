-- Removes the role backup-role.sql created, and every grant it was given. No table, row or function changes.
-- Run as the same role that created it. Edit only the two settings lines, to the values used at creation.
--
-- It revokes exactly what backup-role.sql grants and then drops the role. PostgreSQL refuses to drop a role that
-- still holds a privilege or owns an object, so anything given to the role by other means stops this script, and
-- nothing is changed.
BEGIN;
SELECT set_config('backup.role', 'pool_platform_backup', true);
SELECT set_config('backup.only_on_neon_branch', '', true);

DO $drop$
DECLARE
  v_role constant text := current_setting('backup.role');
  v_branch constant text := current_setting('backup.only_on_neon_branch');
  v_schema text;
BEGIN
  IF v_role !~ '^pool_platform_[a-z0-9_]{1,40}$' THEN
    RAISE EXCEPTION 'backup role name not accepted: %', v_role;
  END IF;
  IF v_branch <> '' AND current_setting('neon.branch_id', true) IS DISTINCT FROM v_branch THEN
    RAISE EXCEPTION 'wrong database: this is branch %, not %',
      coalesce(nullif(current_setting('neon.branch_id', true), ''), '(not Neon)'), v_branch;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = v_role) THEN
    RAISE EXCEPTION 'role % does not exist: nothing to remove', v_role;
  END IF;
  -- Only a role shaped like the one backup-role.sql creates is removed.
  IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = v_role AND r.rolbypassrls
                   AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = v_role::regrole) THEN
    RAISE EXCEPTION 'role % is not a backup role as backup-role.sql creates it: look before removing it', v_role;
  END IF;

  FOREACH v_schema IN ARRAY ARRAY['public', 'pool_platform_private', 'pool_platform_alerts'] LOOP
    CONTINUE WHEN to_regnamespace(v_schema) IS NULL;
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', v_schema, v_role);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', v_schema, v_role);
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', v_schema, v_role);
  END LOOP;
  IF to_regclass('neon_auth."user"') IS NOT NULL THEN
    EXECUTE format('REVOKE SELECT (id, email, "emailVerified", name, "createdAt", banned) ON neon_auth."user" FROM %I', v_role);
    EXECUTE format('REVOKE ALL ON SCHEMA neon_auth FROM %I', v_role);
  END IF;
  EXECUTE format('DROP ROLE %I', v_role);
  RAISE NOTICE 'backup role % and its grants removed', v_role;
END;
$drop$;
COMMIT;
