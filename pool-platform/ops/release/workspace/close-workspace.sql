\set ON_ERROR_STOP on
-- Closes the Commissioner Workspace without destroying anything. One transaction. The ten released functions get
-- their released bodies back, so a pool role (View only, Pick reviewer, Roster assistant) opens nothing any more,
-- and no Workspace function can be called by a browser. The six Workspace tables, every staff assignment, every pool role invitation and
-- every audit record stay exactly as they are, still append-only: nothing is dropped and no row is touched.
-- One of the ten, pool_platform_create_entry, then gets the closed-state body of closed-functions.sql instead of the released
-- one: the released body plus the 512-entry capacity guard, so that closing the Workspace does not let a season be filled past
-- what the standings can read. It reads no Workspace table. Everything else about it is as released: who may call it, what it
-- accepts, what it answers. The released frontend never calls a Workspace function, so it works against a closed Workspace as
-- it did before.
-- reopen-workspace.sql undoes this. Running it on a Workspace that is already closed changes nothing, and running it on one
-- closed by an earlier revision of this script (released create_entry, no guard) brings it to the reviewed closed state.
--   psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/close-workspace.sql
BEGIN;
\ir ../verify-target.sql
DO $refuse$
BEGIN
  IF to_regclass('public.pool_platform_workspace_staff') IS NULL
    THEN RAISE EXCEPTION 'workspace_release_close_refused: the Workspace is not installed'; END IF;
END
$refuse$;
\ir data-fingerprint.sql
\ir core-functions.sql
-- The released create_entry that core-functions.sql has just put back is replaced, in this same transaction and so never
-- visible to another session, by the released body plus the capacity guard.
\ir closed-functions.sql
REVOKE EXECUTE ON FUNCTION public.pool_platform_workspace_staff_context(uuid),
  public.pool_platform_workspace_set_staff(uuid,text,text,text,integer),
  public.pool_platform_workspace_roster(uuid),
  public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text),
  public.pool_platform_workspace_result_history(uuid),
  public.pool_platform_workspace_revoke_invite(uuid,uuid),
  public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid),
  public.pool_platform_workspace_invite_staff(uuid,text,text,integer),
  public.pool_platform_workspace_revoke_staff_invite(uuid,uuid),
  public.pool_platform_workspace_my_staff_invites(),
  public.pool_platform_workspace_accept_staff_invite(uuid) FROM authenticated;
SELECT set_config('pool_release.workspace_expect','closed',true) AS expecting,
       set_config('pool_release.workspace_fresh','no',true) AS fresh \gset workspace_
\ir verify-schema.sql
\ir verify-data-unchanged.sql
COMMIT;
