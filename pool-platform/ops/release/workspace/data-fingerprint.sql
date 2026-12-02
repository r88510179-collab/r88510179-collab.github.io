-- Called inside a Commissioner Workspace release transaction, after ../verify-target.sql. Blocks writes to every
-- application table that exists (reads go on), then records one count and fingerprint for each: the ten tables the
-- application started with, the five the released core added, and the six of the Workspace once they exist.
-- verify-data-unchanged.sql compares them again before COMMIT, so a script that changed, added or removed a row in
-- any of them rolls itself back. The locks wait at most the lock_timeout verify-target.sql set and are released
-- with the transaction. status.sql prints the same values, read-only, for the operator's record.
DO $lock$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['public.pool_platform_tenants','public.pool_platform_memberships','public.pool_platform_pools',
    'public.pool_platform_seasons','public.pool_platform_entries','public.pool_platform_weeks','public.pool_platform_submissions',
    'public.pool_platform_submission_audit','public.pool_platform_entry_invites','pool_platform_private.auth_issuer',
    'public.pool_platform_email_invite_grants','public.pool_platform_verified_schedule_catalog',
    'public.pool_platform_week_operations_audit','public.pool_platform_week_result_revisions','public.pool_platform_week_result_evidence',
    'public.pool_platform_workspace_staff','public.pool_platform_workspace_staff_audit',
    'public.pool_platform_workspace_entry_audit','public.pool_platform_workspace_invite_audit',
    'public.pool_platform_workspace_entry_created','public.pool_platform_workspace_staff_invites'] LOOP
    IF to_regclass(t) IS NOT NULL THEN EXECUTE format('LOCK TABLE %s IN SHARE MODE',t); END IF;
  END LOOP;
END
$lock$;
-- {table: 'rows:md5 of every row'} for each table that exists. The names are the constants above, never input.
CREATE FUNCTION pg_temp.pool_workspace_fingerprint() RETURNS jsonb LANGUAGE plpgsql AS $fingerprint$
DECLARE
  t text;
  v_one text;
  v_all jsonb := '{}';
BEGIN
  FOREACH t IN ARRAY ARRAY['public.pool_platform_tenants','public.pool_platform_memberships','public.pool_platform_pools',
    'public.pool_platform_seasons','public.pool_platform_entries','public.pool_platform_weeks','public.pool_platform_submissions',
    'public.pool_platform_submission_audit','public.pool_platform_entry_invites','pool_platform_private.auth_issuer',
    'public.pool_platform_email_invite_grants','public.pool_platform_verified_schedule_catalog',
    'public.pool_platform_week_operations_audit','public.pool_platform_week_result_revisions','public.pool_platform_week_result_evidence',
    'public.pool_platform_workspace_staff','public.pool_platform_workspace_staff_audit',
    'public.pool_platform_workspace_entry_audit','public.pool_platform_workspace_invite_audit',
    'public.pool_platform_workspace_entry_created','public.pool_platform_workspace_staff_invites'] LOOP
    IF to_regclass(t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format($q$SELECT count(*)||':'||md5(COALESCE(string_agg(to_jsonb(x)::text,'|' ORDER BY to_jsonb(x)::text),'')) FROM %s x$q$,t) INTO v_one;
    v_all := v_all||jsonb_build_object(t,v_one);
  END LOOP;
  RETURN v_all;
END
$fingerprint$;
CREATE TEMP TABLE pool_workspace_before ON COMMIT DROP AS SELECT pg_temp.pool_workspace_fingerprint() AS fingerprint;
