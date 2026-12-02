-- The role portable-backup.mjs connects as: it reads what a backup holds, and can do nothing else.
--
-- Run as the role that owns the application tables (on Neon: neondb_owner), with psql or in an SQL editor.
-- Plain SQL, one transaction. Edit only the two settings lines below.
--
-- Safe to run again, and meant to be: it CREATES the role when it does not exist, and otherwise BRINGS IT UP TO
-- DATE, granting read access to what a release has added since (the Workspace tables of W3, the Pool Alerts schema
-- of C3). An existing role keeps its password; it is never reshaped, and one that is not exactly what this script
-- creates is refused untouched.
--
-- * The role is created WITHOUT a password, so it cannot connect until one is set, outside this file. On Neon set
--   it in the Console (Roles, Reset password): no password is then ever in SQL text, an editor's history or a
--   server log.
-- * BYPASSRLS is required. The tables have row-level security and a backup must hold every row; under a policy
--   pg_dump stops rather than write a partial dump. What the role can read is set by the grants below, and they
--   are SELECT only.
-- * It is a member of no role, has no write privilege on anything, can call no function of the application, and
--   of the identity provider it reads six columns of one table: never sessions, sign-in codes, signing keys or
--   credential rows. The verification at the end raises, and nothing is kept, if any of that does not hold.
-- * Its read grants become part of each table's privileges, so they appear in a backup's inventory. A table added
--   later is not covered until this script runs again: until then the backup stops with "permission denied" and
--   commercial-backup.mjs names the tables, by design.
BEGIN;
SELECT set_config('backup.role', 'pool_platform_backup', true);
SELECT set_config('backup.only_on_neon_branch', '', true);

DO $create$
DECLARE
  v_role constant text := current_setting('backup.role');
  v_branch constant text := current_setting('backup.only_on_neon_branch');
  v_schema text;
  v_existed boolean;
BEGIN
  IF v_role !~ '^pool_platform_[a-z0-9_]{1,40}$' THEN
    RAISE EXCEPTION 'backup role name not accepted: %', v_role;
  END IF;
  IF v_branch <> '' AND current_setting('neon.branch_id', true) IS DISTINCT FROM v_branch THEN
    RAISE EXCEPTION 'wrong database: this is branch %, not %',
      coalesce(nullif(current_setting('neon.branch_id', true), ''), '(not Neon)'), v_branch;
  END IF;
  IF to_regclass('public.pool_platform_pools') IS NULL THEN
    RAISE EXCEPTION 'this is not a pool-platform database';
  END IF;

  v_existed := EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = v_role);
  IF v_existed THEN
    -- Brought up to date, never reshaped: it must already be exactly what this script creates.
    IF NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = v_role AND r.rolcanlogin AND r.rolbypassrls AND NOT r.rolinherit
                     AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication)
       OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = v_role::regrole) THEN
      RAISE EXCEPTION 'role % exists but is not a backup role as this script creates it: look before using it', v_role;
    END IF;
  ELSE
    EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT BYPASSRLS CONNECTION LIMIT 4', v_role);
  END IF;
  -- The schemas a backup holds (backup-core.mjs APPLICATION_SCHEMAS); one that does not exist yet is skipped.
  -- Granting what is already granted changes nothing.
  FOREACH v_schema IN ARRAY ARRAY['public', 'pool_platform_private', 'pool_platform_alerts'] LOOP
    CONTINUE WHEN to_regnamespace(v_schema) IS NULL;
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', v_schema, v_role);
    EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO %I', v_schema, v_role);
    EXECUTE format('GRANT SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I', v_schema, v_role);
  END LOOP;
  -- The identity map: which address each stored user id belongs to. Six columns of one table.
  IF to_regclass('neon_auth."user"') IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA neon_auth TO %I', v_role);
    EXECUTE format('GRANT SELECT (id, email, "emailVerified", name, "createdAt", banned) ON neon_auth."user" TO %I', v_role);
  END IF;
  PERFORM set_config('backup.existed', v_existed::text, true);
END;
$create$;

DO $verify$
DECLARE
  v_role constant text := current_setting('backup.role');
  v_schemas constant text[] := ARRAY['public', 'pool_platform_private', 'pool_platform_alerts'];
  v_oid oid;
  v_found text;
BEGIN
  SELECT r.oid INTO v_oid FROM pg_roles r
  WHERE r.rolname = v_role AND r.rolcanlogin AND r.rolbypassrls
    AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication;
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'verification failed: % does not have exactly the attributes LOGIN and BYPASSRLS', v_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = v_oid) THEN
    RAISE EXCEPTION 'verification failed: % is a member of another role', v_role;
  END IF;

  -- No way to change a row, a sequence or a definition, by its own grants or through PUBLIC. PostgreSQL's own
  -- catalog schemas are left out: what PUBLIC may do there is fixed by PostgreSQL (pg_settings, for one, is
  -- "updatable" by everyone and changes only the session's own settings).
  SELECT string_agg(c.oid::regclass::text, ', ' ORDER BY c.oid::regclass::text) INTO v_found
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
    AND (has_table_privilege(v_oid, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         OR has_any_column_privilege(v_oid, c.oid, 'INSERT, UPDATE, REFERENCES')
         -- MAINTAIN (VACUUM, REINDEX, LOCK TABLE and the like) exists from PostgreSQL 17.
         OR CASE WHEN current_setting('server_version_num')::integer >= 170000
                 THEN has_table_privilege(v_oid, c.oid, 'MAINTAIN') ELSE false END);
  IF v_found IS NOT NULL THEN
    RAISE EXCEPTION 'verification failed: % could write to %', v_role, v_found;
  END IF;
  SELECT string_agg(c.oid::regclass::text, ', ' ORDER BY c.oid::regclass::text) INTO v_found
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
    AND CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(v_oid, c.oid, 'USAGE, UPDATE') ELSE false END;
  IF v_found IS NOT NULL THEN
    RAISE EXCEPTION 'verification failed: % could advance %', v_role, v_found;
  END IF;
  IF has_database_privilege(v_oid, current_database(), 'CREATE')
     OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^(pg_toast|pg_temp)' AND has_schema_privilege(v_oid, n.oid, 'CREATE')) THEN
    RAISE EXCEPTION 'verification failed: % could create objects', v_role;
  END IF;

  -- No function of the application. Trigger functions cannot be called directly and are not counted; functions
  -- that belong to an extension are not the application's.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v_found
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = ANY (v_schemas) AND p.prorettype <> 'trigger'::regtype
    AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid AND e.deptype = 'e')
    AND has_function_privilege(v_oid, p.oid, 'EXECUTE');
  IF v_found IS NOT NULL THEN
    RAISE EXCEPTION 'verification failed: % could call %', v_role, v_found;
  END IF;

  -- Of the identity provider: six columns of "user", and nothing of any other table.
  IF to_regnamespace('neon_auth') IS NOT NULL THEN
    SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_found
    FROM pg_class c
    WHERE c.relnamespace = 'neon_auth'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND c.relname <> 'user' AND has_any_column_privilege(v_oid, c.oid, 'SELECT');
    IF v_found IS NOT NULL THEN
      RAISE EXCEPTION 'verification failed: % could read neon_auth: %', v_role, v_found;
    END IF;
    IF to_regclass('neon_auth."user"') IS NOT NULL AND (
         has_table_privilege(v_oid, 'neon_auth."user"'::regclass, 'SELECT')
         OR (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
             WHERE a.attrelid = 'neon_auth."user"'::regclass AND a.attnum > 0 AND NOT a.attisdropped
               AND has_column_privilege(v_oid, a.attrelid, a.attnum, 'SELECT'))
            IS DISTINCT FROM ARRAY['banned', 'createdAt', 'email', 'emailVerified', 'id', 'name']) THEN
      RAISE EXCEPTION 'verification failed: % does not read exactly the six identity columns', v_role;
    END IF;
  END IF;

  -- And it can read everything a backup holds.
  SELECT string_agg(c.oid::regclass::text, ', ' ORDER BY c.oid::regclass::text) INTO v_found
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY (v_schemas) AND c.relkind IN ('r', 'p', 'S')
    AND NOT CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(v_oid, c.oid, 'SELECT')
                 ELSE has_table_privilege(v_oid, c.oid, 'SELECT') END;
  IF v_found IS NOT NULL THEN
    RAISE EXCEPTION 'verification failed: % cannot read %', v_role, v_found;
  END IF;
  IF current_setting('backup.existed') = 'true' THEN
    RAISE NOTICE 'backup role % brought up to date and verified: read-only', v_role;
  ELSE
    RAISE NOTICE 'backup role % created without a password and verified: read-only', v_role;
  END IF;
END;
$verify$;
COMMIT;
