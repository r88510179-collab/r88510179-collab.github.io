-- The one function whose body, while the Commissioner Workspace is closed, is neither the released body nor the Workspace's:
-- pool_platform_create_entry. Included by close-workspace.sql, after core-functions.sql has put the ten released bodies back,
-- and never run by itself. reopen-workspace.sql replaces it with the Workspace body again (workspace-functions.sql), and
-- remove-workspace.sql with the released one: removing the Workspace returns the released schema exactly, which has no guard.
-- CREATE OR REPLACE keeps the function's owner and grants. verify-schema.sql proves, by fingerprint, that this is the body.
--
-- Why it exists. The standings read at most 512 active or eliminated entries of a season and refuse more
-- (standings_pool_too_large), for every reader. The Workspace's create_entry refuses the 513th (entry_limit_reached), but
-- close-workspace.sql puts the released create_entry back, which has no such check: closing the Workspace would let a season
-- be filled past the limit and then break its standings for everyone. The released body plus the one block marked below keeps
-- the limit through a close.
--
-- What it is. The released body, character for character, with ONE block added: the capacity check, between the authority
-- check and the duplicate check. tests/workspace-release-manifest.test.mjs removes that block and requires the rest to equal
-- the released body in core-functions.sql, so nothing else about the function can differ unnoticed. It keeps the released
-- authorization (a commissioner of the pool's tenant, through the released pool_platform_is_tenant_commissioner: a pool role
-- opens nothing while the Workspace is closed), the released validation, refusals and answer, so the released frontend works
-- as it did.
--
-- What it does not depend on. It writes only the released table pool_platform_entries, reads only released tables
-- (pool_platform_entries, _seasons, _pools and _tenants) and calls only released functions. No Workspace table or function is
-- involved, so it works whatever those hold or whoever may call them. The price is that it records nobody as an entry's
-- creator: like every entry made before the Workspace existed, an entry made while it is closed has no row in
-- pool_platform_workspace_entry_created.
--
-- The lock is the Workspace's: the same key (one per season) and the same count (active and eliminated, exactly as the standings
-- count), so creations are counted one after another, and so a creation in flight across a close or a reopen still takes its
-- turn in the same queue. The guard begins with the Workspace's isolation rule, in the same words (see "Isolation level"
-- below). A season already over 512 stays as it is and can only shrink; nothing here changes an existing entry.
-- Reactivating an inactive entry is the other way a season grows; its only function is the Workspace's update_entry, which
-- no browser can call while the Workspace is closed (close-workspace.sql revokes it). So while it is closed and a season holds
-- 512, no browser can free a place: reopen the Workspace (its roster can deactivate an entry) or, as an owner decision outside
-- these scripts, change an entry's status as the owner role.
--
-- Isolation level. The count is made under the statement's snapshot, taken after the season's lock. At READ COMMITTED, the
-- database default and what nothing in this repository's client changes, every statement takes a new snapshot, so a creation
-- that waited for the lock sees what the creation before it committed and creations are counted one after another. A client
-- transaction at REPEATABLE READ or SERIALIZABLE keeps the snapshot of its first query, taken before it waited, and could count
-- the season as it was and take a place that is gone (reproduced on PostgreSQL 17.12 and 18.7, closed and open: 513 entries).
-- So, after the authority check and before anything is locked or written, the guard allows READ COMMITTED only and refuses every
-- other level with unsupported_isolation_level. READ UNCOMMITTED is refused too: PostgreSQL runs it as READ COMMITTED but reports
-- it by its own name, and the one level that is proved is the one that is allowed. The Workspace's create_entry and the
-- reactivation in its update_entry carry the same statement. Nothing else is asked: no schema, no table, no second lock.
-- What the hosted Data API does about isolation was not checked: should it run requests above READ COMMITTED, adding an entry is
-- refused at once with that name, never admitted past the limit.
--
-- Known limit, shared with the Workspace body (the guard is the same statements) and not changed here:
--   * Authority and the season's status are decided when the call starts. A creation queued behind the season's lock is not
--     decided again when its turn comes, so a role removed or a season completed while it waits does not stop it (the same
--     as the Workspace body, and, between its check and its insert, as the released body).

CREATE OR REPLACE FUNCTION public.pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_code text := upper(btrim(p_entry_code));
  v_name text := btrim(p_display_name);
  v_tenant_id uuid;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'
    THEN RAISE EXCEPTION 'invalid_entry_code'; END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120
    THEN RAISE EXCEPTION 'invalid_entry_name'; END IF;

  SELECT p.tenant_id INTO v_tenant_id
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id = s.pool_id
  JOIN public.pool_platform_tenants t ON t.id = p.tenant_id
  WHERE s.id = p_season_id
    AND s.status IN ('setup', 'active')
    AND p.status = 'active'
    AND t.status = 'active';
  IF v_tenant_id IS NULL OR NOT public.pool_platform_is_tenant_commissioner(v_tenant_id)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  -- BEGIN capacity guard (the only difference from the released body). The standings read at most 512 active or eliminated
  -- entries of a season and refuse more (standings_pool_too_large), for every reader, so a season may never hold more. One
  -- creator at a time per season, taken after the authority check: a caller without authority queues for nothing, and two
  -- requests cannot both take the last place. Same lock key and same count as the Workspace's create_entry. The count after the
  -- lock is made under the statement's snapshot, new for every statement only at READ COMMITTED: a transaction at any other level
  -- could count the season as it was before it waited. Only READ COMMITTED is allowed, before anything is locked.
  IF current_setting('transaction_isolation')<>'read committed'
    THEN RAISE EXCEPTION 'unsupported_isolation_level'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_entries:'||p_season_id::text,0));
  IF (SELECT count(*) FROM public.pool_platform_entries e
      WHERE e.season_id=p_season_id AND e.status IN ('active','eliminated'))>=512
    THEN RAISE EXCEPTION 'entry_limit_reached'; END IF;
  -- END capacity guard

  IF EXISTS(SELECT 1 FROM public.pool_platform_entries e
            WHERE e.season_id=p_season_id AND e.entry_code=v_code)
    THEN RAISE EXCEPTION 'duplicate_entry_code'; END IF;

  INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
  VALUES (p_season_id,v_code,v_name,'active') RETURNING id INTO v_id;

  RETURN jsonb_build_object('id',v_id,'entry_code',v_code,'display_name',v_name);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'duplicate_entry_code';
END;
$function$;
