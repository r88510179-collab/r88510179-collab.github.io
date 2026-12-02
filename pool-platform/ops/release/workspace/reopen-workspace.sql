\set ON_ERROR_STOP on
-- Opens a closed Commissioner Workspace again. One transaction. Only from exactly the state close-workspace.sql
-- leaves: the ten functions get their Workspace bodies back and the eleven Workspace functions are callable by a
-- signed-in browser again. It commits only if the schema and privileges are exactly the installed, reviewed ones
-- and no row changed. Staff assignments and audit records made before the Workspace was closed are as they were.
--   psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/reopen-workspace.sql
BEGIN;
\ir ../verify-target.sql
SELECT set_config('pool_release.workspace_expect','closed',true) AS expecting,
       set_config('pool_release.workspace_fresh','no',true) AS fresh \gset workspace_
\ir verify-schema.sql
\ir data-fingerprint.sql
\ir workspace-functions.sql
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_staff_context(uuid),
  public.pool_platform_workspace_set_staff(uuid,text,text,text,integer),
  public.pool_platform_workspace_roster(uuid),
  public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text),
  public.pool_platform_workspace_result_history(uuid),
  public.pool_platform_workspace_revoke_invite(uuid,uuid),
  public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid),
  public.pool_platform_workspace_invite_staff(uuid,text,text,integer),
  public.pool_platform_workspace_revoke_staff_invite(uuid,uuid),
  public.pool_platform_workspace_my_staff_invites(),
  public.pool_platform_workspace_accept_staff_invite(uuid) TO authenticated;
SELECT set_config('pool_release.workspace_expect','installed',true) AS expecting \gset workspace_
\ir verify-schema.sql
\ir verify-data-unchanged.sql
COMMIT;
