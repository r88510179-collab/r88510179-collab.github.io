\set ON_ERROR_STOP on
-- Read-only. Prints what a Commissioner Workspace release step must preserve and what state the Workspace is in, so
-- the same command before and after a step shows what it did: a count and fingerprint for every application table
-- (the same values data-fingerprint.sql records inside a release transaction), and what is installed and callable.
-- It prints counts and hashes only: no address, name, pick, token or key.
--   psql -X -A -t -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/status.sql
BEGIN TRANSACTION READ ONLY;
\ir ../verify-target.sql
SELECT 'read_at' AS item,to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS value
UNION ALL SELECT 'postgresql',current_setting('server_version')
UNION ALL SELECT 'project',current_setting('neon.project_id',true)
UNION ALL SELECT 'branch',current_setting('neon.branch_id',true);
SELECT t AS item,CASE WHEN to_regclass(t) IS NULL THEN 'absent' ELSE (xpath('/row/f/text()',query_to_xml(format(
    $q$SELECT count(*)||':'||md5(COALESCE(string_agg(to_jsonb(x)::text,'|' ORDER BY to_jsonb(x)::text),'')) AS f FROM %s x$q$,t),false,true,'')))[1]::text END AS value
FROM unnest(ARRAY['public.pool_platform_tenants','public.pool_platform_memberships','public.pool_platform_pools',
    'public.pool_platform_seasons','public.pool_platform_entries','public.pool_platform_weeks','public.pool_platform_submissions',
    'public.pool_platform_submission_audit','public.pool_platform_entry_invites','pool_platform_private.auth_issuer',
    'public.pool_platform_email_invite_grants','public.pool_platform_verified_schedule_catalog',
    'public.pool_platform_week_operations_audit','public.pool_platform_week_result_revisions','public.pool_platform_week_result_evidence',
    'public.pool_platform_workspace_staff','public.pool_platform_workspace_staff_audit',
    'public.pool_platform_workspace_entry_audit','public.pool_platform_workspace_invite_audit',
    'public.pool_platform_workspace_entry_created','public.pool_platform_workspace_staff_invites']) WITH ORDINALITY AS a(t,n) ORDER BY n;
SELECT 'released_core_installed' AS item,(to_regclass('public.pool_platform_week_result_revisions') IS NOT NULL)::text AS value
UNION ALL SELECT 'workspace_installed',(to_regclass('public.pool_platform_workspace_staff') IS NOT NULL)::text
UNION ALL SELECT 'workspace_functions_a_browser_can_call',(SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_workspace\_%' AND has_function_privilege('authenticated',p.oid,'EXECUTE'))
UNION ALL SELECT 'pool_platform_functions',(SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_%')
UNION ALL SELECT 'functions_callable_without_sign_in',(SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_%' AND has_function_privilege('anonymous',p.oid,'EXECUTE'))
UNION ALL SELECT 'original_invitation_functions_callable',
    COALESCE(has_function_privilege('authenticated',to_regprocedure('public.pool_platform_claim_entry_invite(text)'),'EXECUTE'),false)::text;
COMMIT;
