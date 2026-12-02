-- Commissioner Workspace lock ordering, after 20261119_commissioner_workspace_review_fixes.sql. Replaces two function
-- bodies and changes nothing else: no table, grant, trigger, row or refusal message.
--
-- Independent review found that a Roster assistant could keep the commissioner from changing any pool role. Every roster
-- request takes a FOR SHARE row lock on the pool (pool_platform_workspace_lock_players) and a role change takes FOR UPDATE
-- on the same row (pool_platform_workspace_set_staff). A FOR UPDATE waits for the share lockers already on the row, and
-- while new share lockers keep joining it never gets the row: eight loops of one cheap, refused-to-write request made
-- every role change time out, and an operator's UPDATE of the pool as well, until the loops stopped. The loops wrote nothing
-- and needed no more authority than the role itself.
--
-- Both functions now take the same advisory lock first: shared in lock_players, exclusive in set_staff. Advisory locks are
-- heavyweight locks and are granted in arrival order, so an exclusive request that is waiting holds back every shared
-- request that arrives later. The row locks stay as they were; the advisory lock is only ever taken after the authority
-- check, so a caller without authority queues for nothing, and no other function takes it, so lock order cannot cycle.
BEGIN;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_lock_players(p_pool_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO pg_catalog,public,pg_temp
AS $fn$
BEGIN
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_players') THEN RETURN false; END IF;
  -- The queue is the advisory lock, not the row lock: PostgreSQL grants this lock in arrival order, so a role change
  -- waiting for the exclusive lock holds back every roster request that arrives after it. Row locks do not queue like
  -- that: a steady stream of FOR SHARE requests can keep a FOR UPDATE waiting for as long as the stream lasts.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('pool_platform_workspace:'||p_pool_id::text,0));
  PERFORM 1 FROM public.pool_platform_pools p
  WHERE p.id=p_pool_id AND p.status<>'archived' FOR SHARE;
  RETURN FOUND AND public.pool_platform_workspace_can(p_pool_id,'manage_players');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_set_staff(p_pool_id uuid, p_user_id text, p_email text, p_role text, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO pg_catalog,public,pg_temp
AS $fn$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_tenant_id uuid;
  v_pool_status text;
  v_target text;
  v_email text := public.pool_platform_workspace_email(p_email);
  v_previous text;
  v_revision integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- Serialize first grants and revocations, including when the target row is absent. Taken after the authority check, so
  -- a caller without it queues for nothing, and in arrival order, so a stream of roster requests cannot starve it.
  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_workspace:'||p_pool_id::text,0));
  SELECT p.tenant_id,p.status INTO v_tenant_id,v_pool_status FROM public.pool_platform_pools p
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE p.id=p_pool_id AND p.status<>'archived' AND t.status='active' FOR UPDATE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  IF p_expected_revision IS NULL OR p_expected_revision < 0
    OR (p_role IS NOT NULL AND p_role NOT IN ('viewer','scorekeeper','assistant'))
    OR (p_user_id IS NULL) = (p_email IS NULL)
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_user_id IS NULL AND (p_expected_revision<>0 OR p_role IS NULL OR v_email IS NULL)
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_user_id IS NOT NULL AND p_expected_revision=0
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_role IS NOT NULL AND v_pool_status<>'active'
    THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;

  IF p_user_id IS NULL THEN
    -- An email is only used to find an existing eligible OTP identity. Persist
    -- the Auth ID so email changes or reuse never transfer an assignment.
    SELECT min(u.id::text) INTO v_target FROM neon_auth."user" u
    WHERE lower(u.email COLLATE "C")=v_email AND u."emailVerified"=true AND COALESCE(u.banned,false)=false
      AND NOT EXISTS (SELECT 1 FROM neon_auth.account a WHERE a."userId"=u.id)
    HAVING count(*)=1;
    IF v_target IS NULL THEN RAISE EXCEPTION 'workspace_staff_account_not_ready'; END IF;
  ELSE
    v_target:=p_user_id;
  END IF;
  IF v_target=v_actor THEN RAISE EXCEPTION 'workspace_staff_existing_access'; END IF;
  IF p_role IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.pool_platform_memberships m
    WHERE m.tenant_id=v_tenant_id AND m.auth_user_id=v_target
      AND m.role IN ('owner','commissioner','co_commissioner')
  ) THEN RAISE EXCEPTION 'workspace_staff_existing_access'; END IF;

  SELECT g.role,g.revision INTO v_previous,v_revision FROM public.pool_platform_workspace_staff g
  WHERE g.pool_id=p_pool_id AND g.auth_user_id=v_target;
  IF COALESCE(v_revision,0)<>p_expected_revision THEN RAISE EXCEPTION 'workspace_staff_stale'; END IF;
  IF v_previous IS NOT DISTINCT FROM p_role THEN RETURN jsonb_build_object('changed',false); END IF;

  v_revision:=p_expected_revision+1;
  INSERT INTO public.pool_platform_workspace_staff(pool_id,auth_user_id,role,revision)
  VALUES (p_pool_id,v_target,p_role,v_revision)
  ON CONFLICT (pool_id,auth_user_id) DO UPDATE SET role=EXCLUDED.role,revision=EXCLUDED.revision;
  INSERT INTO public.pool_platform_workspace_staff_audit
    (pool_id,auth_user_id,revision,actor_auth_user_id,previous_role,next_role)
  VALUES (p_pool_id,v_target,v_revision,v_actor,v_previous,p_role);
  RETURN jsonb_build_object('changed',true,'revision',v_revision);
END;
$fn$;

REVOKE ALL ON FUNCTION public.pool_platform_workspace_lock_players(uuid) FROM PUBLIC,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) TO authenticated;

COMMIT;
