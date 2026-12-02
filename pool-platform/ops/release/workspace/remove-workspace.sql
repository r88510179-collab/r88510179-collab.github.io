\set ON_ERROR_STOP on
-- Removes everything predeploy.sql added and nothing else, in one transaction, then proves the schema is exactly
-- the released Commercial schema again. This is NOT the usual way back: close-workspace.sql is, and it destroys
-- nothing. This script refuses while any Workspace table holds a row (a staff assignment or an audit record),
-- because dropping the tables would destroy history that is kept for good. It is for a predeployment nobody has
-- used yet. It works from an installed or a closed Workspace.
--   psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/remove-workspace.sql
BEGIN;
\ir ../verify-target.sql
DO $refuse$
DECLARE
  v_rows text;
BEGIN
  IF to_regclass('public.pool_platform_workspace_staff') IS NULL
    THEN RAISE EXCEPTION 'workspace_release_remove_refused: the Workspace is not installed'; END IF;
  SELECT string_agg(t||' '||n,', ' ORDER BY t) INTO v_rows FROM (
    SELECT 'pool_platform_workspace_staff' AS t,(SELECT count(*) FROM public.pool_platform_workspace_staff) AS n
    UNION ALL SELECT 'pool_platform_workspace_staff_audit',(SELECT count(*) FROM public.pool_platform_workspace_staff_audit)
    UNION ALL SELECT 'pool_platform_workspace_entry_audit',(SELECT count(*) FROM public.pool_platform_workspace_entry_audit)
    UNION ALL SELECT 'pool_platform_workspace_invite_audit',(SELECT count(*) FROM public.pool_platform_workspace_invite_audit)
    UNION ALL SELECT 'pool_platform_workspace_entry_created',(SELECT count(*) FROM public.pool_platform_workspace_entry_created)
    UNION ALL SELECT 'pool_platform_workspace_staff_invites',(SELECT count(*) FROM public.pool_platform_workspace_staff_invites)) c
  WHERE n>0;
  IF v_rows IS NOT NULL
    THEN RAISE EXCEPTION 'workspace_release_remove_refused: rows would be destroyed (%). Use close-workspace.sql, which keeps them',v_rows; END IF;
END
$refuse$;
\ir data-fingerprint.sql
\ir core-functions.sql
-- No CASCADE anywhere: an object this file does not name stops the removal instead of disappearing with it.
DROP FUNCTION public.pool_platform_workspace_accept_staff_invite(uuid);
DROP FUNCTION public.pool_platform_workspace_my_staff_invites();
DROP FUNCTION public.pool_platform_workspace_revoke_staff_invite(uuid,uuid);
DROP FUNCTION public.pool_platform_workspace_invite_staff(uuid,text,text,integer);
DROP FUNCTION public.pool_platform_workspace_staff_context(uuid);
DROP FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer);
DROP FUNCTION public.pool_platform_workspace_roster(uuid);
DROP FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text);
DROP FUNCTION public.pool_platform_workspace_result_history(uuid);
DROP FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid);
DROP FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid);
DROP FUNCTION public.pool_platform_workspace_revoke_invite_locked(uuid,uuid,uuid);
DROP FUNCTION public.pool_platform_workspace_lock_players(uuid);
DROP FUNCTION public.pool_platform_workspace_can(uuid,text);
DROP FUNCTION public.pool_platform_workspace_role(uuid);
DROP FUNCTION public.pool_platform_workspace_email(text);
DROP FUNCTION public.pool_platform_workspace_text_ok(text);
DROP TABLE public.pool_platform_workspace_staff_invites;
DROP TABLE public.pool_platform_workspace_entry_created;
DROP TABLE public.pool_platform_workspace_invite_audit;
DROP TABLE public.pool_platform_workspace_entry_audit;
DROP TABLE public.pool_platform_workspace_staff_audit;
DROP TABLE public.pool_platform_workspace_staff;
DROP FUNCTION public.pool_platform_workspace_staff_invite_guard();
DROP FUNCTION public.pool_platform_workspace_audit_immutable();
-- Exactly the released schema again: its 32 functions with their recorded bodies and its 14 tables.
SELECT set_config('pool_release.workspace_expect','baseline',true) AS expecting \gset workspace_
\ir verify-schema.sql
\ir verify-data-unchanged.sql
COMMIT;
