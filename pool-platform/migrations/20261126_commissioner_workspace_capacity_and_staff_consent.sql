-- Commissioner Workspace: entry capacity and attribution, and pool roles by invitation. After
-- 20261125_commissioner_workspace_lock_order.sql. Two new tables, five new functions and five replaced function bodies;
-- no existing row, grant, trigger or refusal message changes. Two findings of the independent review.
--
-- 1. Capacity. The standings (pool_platform_week_projection_snapshot and pool_platform_season_standings_snapshot) read at most
--    512 entries of a season whose status is active or eliminated and refuse more, for every reader. Until now nothing
--    stopped a Roster assistant from creating entries until they did: 480 requests were enough. create_entry now refuses
--    the 513th active or eliminated entry (entry_limit_reached), and so does update_entry when it would make an inactive
--    entry active again. Inactive entries are not counted, exactly as the standings do not count them. The check and the
--    insert run under one advisory lock per season, taken after the authority check, so concurrent requests cannot both
--    take the last place. Who created an entry is now recorded, in a new append-only table: the existing entry audit table
--    cannot hold a creation (its previous values are NOT NULL and a row must change a name or a status), and it is left
--    exactly as it was. The roster shows the creation in an entry's history. Entries that exist already have no record.
--    The count is made under the statement's snapshot, which is sound only where every statement takes a new one, at READ
--    COMMITTED (the default, and what nothing in this repository's client changes). A transaction at REPEATABLE READ or
--    SERIALIZABLE keeps the snapshot of its first query, taken before it waited for the lock, and could count the season as it
--    was and take a place that is gone (reproduced: 513 entries). So wherever a place would be taken, create_entry and the
--    reactivation in update_entry allow READ COMMITTED only and refuse every other level, READ UNCOMMITTED included (it is run
--    as READ COMMITTED but reported by its own name), with unsupported_isolation_level, before anything is locked or written
--    and after the authority check, so who may not add an entry is told so at any level. A request that asks for no place
--    (a rename, a deactivation) is not asked about its level.
--
-- 2. Consent. A commissioner could attach any verified one-time-code account to a pool by typing an address, without that
--    person's agreement, and the answer told whether the address had an account. Pool roles are now given by invitation:
--    the commissioner names an address and a role; nothing is looked up, so the answer is the same for every address; the
--    person signs in with that verified address, sees the invitations made to it and accepts one, which is the only way
--    the role is granted. set_staff keeps changing and removing a role someone holds, by account id and revision, and no
--    longer grants by address or gives access back to someone whose access was removed. An invitation is bound to its
--    address and pool, is one use, expires, and every refusal to the addressee reads the same (workspace_invite_unavailable).
--    The invitation table is separate from the entry invitations because those belong to an entry; it follows their model
--    (verified address, no secret in the link, entry-first lock order becomes pool-first here) and its rows are never
--    deleted: a guard allows each row to be claimed or revoked once and nothing else.
BEGIN;

CREATE TABLE public.pool_platform_workspace_entry_created (
  entry_id uuid PRIMARY KEY REFERENCES public.pool_platform_entries(id),
  actor_auth_user_id text NOT NULL,
  performed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pool_platform_workspace_entry_created ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_entry_created FROM PUBLIC,authenticated;
CREATE TRIGGER pool_platform_workspace_entry_created_immutable
  BEFORE UPDATE OR DELETE ON public.pool_platform_workspace_entry_created
  FOR EACH ROW EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();
CREATE TRIGGER pool_platform_workspace_entry_created_no_truncate
  BEFORE TRUNCATE ON public.pool_platform_workspace_entry_created
  FOR EACH STATEMENT EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

CREATE TABLE public.pool_platform_workspace_staff_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id),
  email_normalized text NOT NULL CHECK (length(email_normalized) BETWEEN 3 AND 254 AND email_normalized=lower(btrim(email_normalized))),
  role text NOT NULL CHECK (role IN ('viewer','scorekeeper','assistant')),
  created_by_auth_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  claimed_by_auth_user_id text,
  claimed_at timestamptz,
  revoked_by_auth_user_id text,
  revoked_at timestamptz,
  CHECK (expires_at>created_at),
  CHECK ((claimed_at IS NULL)=(claimed_by_auth_user_id IS NULL)),
  CHECK ((revoked_at IS NULL)=(revoked_by_auth_user_id IS NULL)),
  CHECK (claimed_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX pool_platform_workspace_staff_invites_open
  ON public.pool_platform_workspace_staff_invites(pool_id,email_normalized) WHERE claimed_at IS NULL AND revoked_at IS NULL;
CREATE INDEX pool_platform_workspace_staff_invites_address
  ON public.pool_platform_workspace_staff_invites(email_normalized) WHERE claimed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE public.pool_platform_workspace_staff_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_staff_invites FROM PUBLIC,authenticated;

-- A row is claimed once or revoked once, and nothing else about it ever changes; it is never deleted or truncated.
CREATE FUNCTION public.pool_platform_workspace_staff_invite_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE'
     AND NEW.id=OLD.id AND NEW.pool_id=OLD.pool_id AND NEW.email_normalized=OLD.email_normalized AND NEW.role=OLD.role
     AND NEW.created_by_auth_user_id=OLD.created_by_auth_user_id AND NEW.created_at=OLD.created_at AND NEW.expires_at=OLD.expires_at
     AND OLD.claimed_at IS NULL AND OLD.revoked_at IS NULL
     AND ((NEW.claimed_at IS NOT NULL AND NEW.revoked_at IS NULL) OR (NEW.claimed_at IS NULL AND NEW.revoked_at IS NOT NULL))
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'workspace_audit_immutable';
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_staff_invite_guard() FROM PUBLIC,authenticated;
CREATE TRIGGER pool_platform_workspace_staff_invites_guard
  BEFORE UPDATE OR DELETE ON public.pool_platform_workspace_staff_invites
  FOR EACH ROW EXECUTE FUNCTION public.pool_platform_workspace_staff_invite_guard();
CREATE TRIGGER pool_platform_workspace_staff_invites_no_truncate
  BEFORE TRUNCATE ON public.pool_platform_workspace_staff_invites
  FOR EACH STATEMENT EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

-- The commissioner invites an address to a role. Nothing about the address is looked up: no account is read, so the answer
-- cannot differ by whether the address has one, and an open invitation to the same address is replaced.
CREATE FUNCTION public.pool_platform_workspace_invite_staff(p_pool_id uuid, p_email text, p_role text, p_expires_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_email text := public.pool_platform_workspace_email(p_email);
  v_pool_status text;
  v_id uuid;
  v_expires timestamptz;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_workspace:'||p_pool_id::text,0));
  SELECT p.status INTO v_pool_status FROM public.pool_platform_pools p
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE p.id=p_pool_id AND p.status<>'archived' AND t.status='active' FOR UPDATE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  IF v_pool_status<>'active' THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;
  IF v_email IS NULL OR p_role IS NULL OR p_role NOT IN ('viewer','scorekeeper','assistant')
    OR p_expires_hours IS NULL OR p_expires_hours NOT BETWEEN 1 AND 720
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;

  UPDATE public.pool_platform_workspace_staff_invites
     SET revoked_by_auth_user_id=v_actor,revoked_at=now()
   WHERE pool_id=p_pool_id AND email_normalized=v_email AND claimed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.pool_platform_workspace_staff_invites(pool_id,email_normalized,role,created_by_auth_user_id,expires_at)
  VALUES (p_pool_id,v_email,p_role,v_actor,now()+make_interval(hours=>p_expires_hours))
  RETURNING id,expires_at INTO v_id,v_expires;
  RETURN jsonb_build_object('invite_id',v_id,'expires_at',v_expires);
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_invite_staff(uuid,text,text,integer) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_invite_staff(uuid,text,text,integer) TO authenticated;

CREATE FUNCTION public.pool_platform_workspace_revoke_staff_invite(p_pool_id uuid, p_invite_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_workspace:'||p_pool_id::text,0));
  PERFORM 1 FROM public.pool_platform_pools p JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE p.id=p_pool_id AND p.status<>'archived' AND t.status='active' FOR UPDATE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- Only an invitation of this pool that is still open: one already accepted, revoked or replaced is a view out of date.
  UPDATE public.pool_platform_workspace_staff_invites
     SET revoked_by_auth_user_id=v_actor,revoked_at=now()
   WHERE id=p_invite_id AND pool_id=p_pool_id AND claimed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_invite_stale'; END IF;
  RETURN jsonb_build_object('changed',true);
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_revoke_staff_invite(uuid,uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_revoke_staff_invite(uuid,uuid) TO authenticated;

-- What has been offered to the signed-in person's own verified address, and nothing else.
CREATE FUNCTION public.pool_platform_workspace_my_staff_invites()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_email text;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  v_email := public.pool_platform_current_user_email();
  IF v_email IS NULL OR NOT public.pool_platform_current_user_has_verified_email(v_email) THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',i.id,'pool_name',p.display_name,'role',i.role,
      'created_at',i.created_at,'expires_at',i.expires_at) ORDER BY i.created_at DESC,i.id DESC)
    FROM public.pool_platform_workspace_staff_invites i
    JOIN public.pool_platform_pools p ON p.id=i.pool_id AND p.status='active'
    JOIN public.pool_platform_tenants t ON t.id=p.tenant_id AND t.status='active'
    WHERE i.email_normalized=v_email AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()
  ),'[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_my_staff_invites() FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_my_staff_invites() TO authenticated;

-- The invited person accepts. The role is granted here and nowhere else. The invitation is found without a lock first, so
-- only the person it was made to ever reaches the pool lock; then pool lock, pool row, invitation row, in the order
-- set_staff and the commissioner's functions take them. Not found, someone else's, expired, revoked, replaced, used and
-- an unverified caller all read the same, so an identifier says nothing about who it was for.
CREATE FUNCTION public.pool_platform_workspace_accept_staff_invite(p_invite_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_email text;
  v_pool_id uuid;
  v_tenant_id uuid;
  v_pool_status text;
  v_tenant_status text;
  v_slug text;
  v_name text;
  v_inv public.pool_platform_workspace_staff_invites%ROWTYPE;
  v_previous text;
  v_revision integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  v_email := public.pool_platform_current_user_email();
  IF v_email IS NULL OR NOT public.pool_platform_current_user_has_verified_email(v_email)
    THEN RAISE EXCEPTION 'workspace_invite_unavailable'; END IF;
  SELECT i.pool_id INTO v_pool_id FROM public.pool_platform_workspace_staff_invites i
  WHERE i.id=p_invite_id AND i.email_normalized=v_email AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now();
  IF v_pool_id IS NULL THEN RAISE EXCEPTION 'workspace_invite_unavailable'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_workspace:'||v_pool_id::text,0));
  SELECT p.tenant_id,p.status,t.status,p.slug,p.display_name INTO v_tenant_id,v_pool_status,v_tenant_status,v_slug,v_name
  FROM public.pool_platform_pools p JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE p.id=v_pool_id AND p.status<>'archived' FOR UPDATE OF p;
  IF NOT FOUND OR v_pool_status<>'active' OR v_tenant_status<>'active' THEN RAISE EXCEPTION 'workspace_invite_unavailable'; END IF;
  SELECT i.* INTO v_inv FROM public.pool_platform_workspace_staff_invites i
  WHERE i.id=p_invite_id AND i.email_normalized=v_email AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_invite_unavailable'; END IF;
  IF EXISTS (SELECT 1 FROM public.pool_platform_memberships m
             WHERE m.tenant_id=v_tenant_id AND m.auth_user_id=v_actor AND m.role IN ('owner','commissioner','co_commissioner'))
    THEN RAISE EXCEPTION 'workspace_staff_existing_access'; END IF;

  SELECT g.role,g.revision INTO v_previous,v_revision FROM public.pool_platform_workspace_staff g
  WHERE g.pool_id=v_pool_id AND g.auth_user_id=v_actor;
  IF v_previous IS DISTINCT FROM v_inv.role THEN
    v_revision:=COALESCE(v_revision,0)+1;
    INSERT INTO public.pool_platform_workspace_staff(pool_id,auth_user_id,role,revision)
    VALUES (v_pool_id,v_actor,v_inv.role,v_revision)
    ON CONFLICT (pool_id,auth_user_id) DO UPDATE SET role=EXCLUDED.role,revision=EXCLUDED.revision;
    INSERT INTO public.pool_platform_workspace_staff_audit
      (pool_id,auth_user_id,revision,actor_auth_user_id,previous_role,next_role)
    VALUES (v_pool_id,v_actor,v_revision,v_actor,v_previous,v_inv.role);
  END IF;
  UPDATE public.pool_platform_workspace_staff_invites
     SET claimed_by_auth_user_id=v_actor,claimed_at=now()
   WHERE id=v_inv.id AND claimed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_invite_unavailable'; END IF;
  RETURN jsonb_build_object('accepted',true,'pool_slug',v_slug,'pool_name',v_name,'role',v_inv.role);
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_accept_staff_invite(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_accept_staff_invite(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $fn$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_code text := upper(btrim(p_entry_code));
  v_name text := btrim(p_display_name);
  v_pool_id uuid;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'
    THEN RAISE EXCEPTION 'invalid_entry_code'; END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120
    OR NOT public.pool_platform_workspace_text_ok(v_name)
    THEN RAISE EXCEPTION 'invalid_entry_name'; END IF;

  SELECT s.pool_id INTO v_pool_id FROM public.pool_platform_seasons s WHERE s.id=p_season_id;
  IF NOT public.pool_platform_workspace_lock_players(v_pool_id)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  PERFORM 1
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id = s.pool_id
  JOIN public.pool_platform_tenants t ON t.id = p.tenant_id
  WHERE s.id = p_season_id
    AND s.status IN ('setup', 'active')
    AND p.status = 'active'
    AND t.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  -- Capacity. The standings read at most 512 active or eliminated entries of a season and refuse more (standings_pool_too_large),
  -- for every reader, so a season may never hold more. One creator at a time per season, so two requests cannot both take
  -- the last place; the same lock is taken by update_entry when an entry is made active again. The count after the lock is
  -- made under the statement's snapshot, which is new for every statement only at READ COMMITTED: a transaction at any other
  -- level could count the season as it was before it waited. Only READ COMMITTED is allowed, before anything is locked.
  IF current_setting('transaction_isolation')<>'read committed'
    THEN RAISE EXCEPTION 'unsupported_isolation_level'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_entries:'||p_season_id::text,0));
  IF (SELECT count(*) FROM public.pool_platform_entries e
      WHERE e.season_id=p_season_id AND e.status IN ('active','eliminated'))>=512
    THEN RAISE EXCEPTION 'entry_limit_reached'; END IF;

  IF EXISTS(SELECT 1 FROM public.pool_platform_entries e
            WHERE e.season_id=p_season_id AND e.entry_code=v_code)
    THEN RAISE EXCEPTION 'duplicate_entry_code'; END IF;

  INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
  VALUES (p_season_id,v_code,v_name,'active') RETURNING id INTO v_id;
  INSERT INTO public.pool_platform_workspace_entry_created(entry_id,actor_auth_user_id) VALUES (v_id,v_uid);

  RETURN jsonb_build_object('id',v_id,'entry_code',v_code,'display_name',v_name);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'duplicate_entry_code';
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_update_entry(p_season_id uuid, p_entry_id uuid, p_display_name text, p_status text, p_expected_updated_at timestamp with time zone, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO pg_catalog,public,pg_temp
AS $fn$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_entry public.pool_platform_entries%ROWTYPE;
  v_pool_id uuid;
  v_name text := btrim(p_display_name);
  v_reason text := btrim(p_reason);
  v_updated_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  SELECT s.pool_id INTO v_pool_id FROM public.pool_platform_seasons s WHERE s.id=p_season_id;
  IF NOT public.pool_platform_workspace_lock_players(v_pool_id)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  PERFORM 1
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id=s.pool_id AND p.status='active'
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id AND t.status='active'
  WHERE s.id=p_season_id AND s.status IN ('setup','active');
  IF NOT FOUND THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- Making an entry active again takes a place among the season's 512 (see create_entry): the same lock, taken before the
  -- entry's row lock so the order is always pool, season, entry.
  IF p_status='active' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('pool_platform_entries:'||p_season_id::text,0));
  END IF;
  SELECT e.* INTO v_entry FROM public.pool_platform_entries e
  WHERE e.id=p_entry_id AND e.season_id=p_season_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  IF NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  IF p_expected_updated_at IS DISTINCT FROM v_entry.updated_at
    THEN RAISE EXCEPTION 'workspace_entry_stale'; END IF;
  IF v_entry.status NOT IN ('active','inactive') THEN RAISE EXCEPTION 'workspace_entry_protected'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('active','inactive')
    THEN RAISE EXCEPTION 'workspace_invalid_entry_status'; END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120
    OR NOT public.pool_platform_workspace_text_ok(v_name)
    THEN RAISE EXCEPTION 'invalid_entry_name'; END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
    OR NOT public.pool_platform_workspace_text_ok(v_reason)
    THEN RAISE EXCEPTION 'workspace_invalid_entry_reason'; END IF;
  IF v_entry.status=p_status AND v_entry.display_name=v_name
    THEN RETURN jsonb_build_object('changed',false); END IF;

  -- The count below is made under the statement's snapshot, sound at READ COMMITTED only (see create_entry): a reactivation, the
  -- one change here that takes a place, is refused at any other level. A rename or a deactivation asks for no place.
  IF v_entry.status='inactive' AND p_status='active'
     AND current_setting('transaction_isolation')<>'read committed'
    THEN RAISE EXCEPTION 'unsupported_isolation_level'; END IF;
  IF v_entry.status='inactive' AND p_status='active'
     AND (SELECT count(*) FROM public.pool_platform_entries e
          WHERE e.season_id=p_season_id AND e.status IN ('active','eliminated'))>=512
    THEN RAISE EXCEPTION 'entry_limit_reached'; END IF;

  v_updated_at:=greatest(clock_timestamp(),v_entry.updated_at+interval '1 microsecond');
  UPDATE public.pool_platform_entries SET status=p_status,display_name=v_name,updated_at=v_updated_at
  WHERE id=p_entry_id;
  IF v_entry.status='active' AND p_status='inactive' THEN
    UPDATE public.pool_platform_email_invite_grants SET revoked_at=v_updated_at
    WHERE entry_id=p_entry_id AND claimed_at IS NULL AND revoked_at IS NULL;
  END IF;
  INSERT INTO public.pool_platform_workspace_entry_audit
    (entry_id,actor_auth_user_id,previous_status,next_status,previous_name,next_name,reason)
  VALUES (p_entry_id,v_actor,v_entry.status,p_status,v_entry.display_name,v_name,v_reason);
  RETURN jsonb_build_object('changed',true,'updated_at',v_updated_at);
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
  v_previous text;
  v_revision integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- A person is given a pool role by invitation, which they accept (pool_platform_workspace_invite_staff): never by an
  -- address, which nobody agreed to and whose answer would tell whether the address has an account. What remains here
  -- is changing or removing a role someone already holds.
  IF p_user_id IS NULL OR p_email IS NOT NULL THEN RAISE EXCEPTION 'workspace_staff_invitation_required'; END IF;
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
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_expected_revision=0
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_role IS NOT NULL AND v_pool_status<>'active'
    THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;

  v_target:=p_user_id;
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
  -- Someone whose access was removed is not given it back without a new invitation they accept.
  IF v_previous IS NULL AND p_role IS NOT NULL THEN RAISE EXCEPTION 'workspace_staff_invitation_required'; END IF;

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

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_staff_context(p_pool_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO pg_catalog,public,pg_temp
AS $fn$
DECLARE v_actor text := public.pool_platform_current_user_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  RETURN jsonb_build_object(
    'staff',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',g.auth_user_id,'email',u.email,
        'role',g.role,'revision',g.revision) ORDER BY g.role IS NULL,lower(u.email),g.auth_user_id)
      FROM public.pool_platform_workspace_staff g
      LEFT JOIN neon_auth."user" u ON u.id::text=g.auth_user_id
      WHERE g.pool_id=p_pool_id
    ),'[]'::jsonb),
    'invites',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',i.id,'email',i.email_normalized,'role',i.role,
        'state',CASE WHEN i.claimed_at IS NOT NULL THEN 'accepted' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
          WHEN i.expires_at<=now() THEN 'expired' ELSE 'pending' END,
        'created_at',i.created_at,'expires_at',i.expires_at,'claimed_at',i.claimed_at,'revoked_at',i.revoked_at)
        ORDER BY i.created_at DESC,i.id DESC)
      FROM (SELECT * FROM public.pool_platform_workspace_staff_invites WHERE pool_id=p_pool_id
            ORDER BY created_at DESC,id DESC LIMIT 20) i
    ),'[]'::jsonb),
    'activity',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('email',u.email,'actor',actor.email,
        'previous_role',a.previous_role,'next_role',a.next_role,'performed_at',a.performed_at)
        ORDER BY a.performed_at DESC,a.auth_user_id,a.revision DESC)
      FROM (SELECT * FROM public.pool_platform_workspace_staff_audit
            WHERE pool_id=p_pool_id ORDER BY performed_at DESC,auth_user_id,revision DESC LIMIT 20) a
      LEFT JOIN neon_auth."user" u ON u.id::text=a.auth_user_id
      LEFT JOIN neon_auth."user" actor ON actor.id::text=a.actor_auth_user_id
    ),'[]'::jsonb)
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_roster(p_season_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO pg_catalog,public,pg_temp
AS $fn$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_pool_id uuid;
  v_editable boolean;
  v_manage boolean;
  v_names boolean;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  SELECT p.id,p.status='active' AND s.status IN ('setup','active')
  INTO v_pool_id,v_editable
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id=s.pool_id
  WHERE s.id=p_season_id;
  IF NOT public.pool_platform_workspace_can(v_pool_id,'view_pool')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  v_manage:=public.pool_platform_workspace_can(v_pool_id,'manage_players');
  v_names:=public.pool_platform_workspace_can(v_pool_id,'manage_staff');
  RETURN jsonb_build_object('season_id',p_season_id,'editable',v_editable AND v_manage,
    'invite_management',v_manage,
    'entries',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',e.id,'status',e.status,'display_name',e.display_name,
        'updated_at',e.updated_at,
        'invitation',CASE WHEN e.owner_auth_user_id IS NOT NULL THEN 'accepted'
          WHEN EXISTS (SELECT 1 FROM public.pool_platform_email_invite_grants i
            WHERE i.entry_id=e.id AND i.claimed_at IS NULL AND i.revoked_at IS NULL
              AND i.expires_at>now()) THEN 'pending'
          WHEN EXISTS (SELECT 1 FROM public.pool_platform_email_invite_grants i
            WHERE i.entry_id=e.id AND i.claimed_at IS NULL AND i.revoked_at IS NULL)
            THEN 'expired' ELSE 'not_invited' END,
        'invite',CASE WHEN v_manage AND e.owner_auth_user_id IS NULL THEN (
          SELECT jsonb_build_object('id',i.id,'email',i.email_normalized,'expires_at',i.expires_at,'created_at',i.created_at)
          FROM public.pool_platform_email_invite_grants i
          WHERE i.entry_id=e.id AND i.claimed_at IS NULL AND i.revoked_at IS NULL
          ORDER BY i.created_at DESC,i.id DESC LIMIT 1) END,
        'invitations',CASE WHEN v_manage THEN COALESCE((
          SELECT jsonb_agg(to_jsonb(g)-'position' ORDER BY g.position)
          FROM (SELECT i.id,i.email_normalized AS email,i.created_at,i.expires_at,i.claimed_at,i.revoked_at,
              CASE WHEN i.claimed_at IS NOT NULL THEN 'accepted' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                WHEN i.expires_at<=now() THEN 'expired' ELSE 'pending' END AS state,
              i.created_by_auth_user_id=v_actor AS invited_by_you,
              CASE WHEN v_names THEN inviter.email END AS invited_by,
              r.id IS NOT NULL AS revoked_by_staff,
              COALESCE(r.actor_auth_user_id=v_actor,false) AS revoked_by_you,
              CASE WHEN v_names THEN revoker.email END AS revoked_by,
              -- Newest first; among invitations issued at the same instant, the open one, then the one closed last.
              row_number() OVER (ORDER BY i.created_at DESC,(i.claimed_at IS NULL AND i.revoked_at IS NULL) DESC,
                COALESCE(i.revoked_at,i.claimed_at) DESC NULLS LAST,i.id DESC) AS position
            FROM public.pool_platform_email_invite_grants i
            LEFT JOIN public.pool_platform_workspace_invite_audit r ON r.grant_id=i.id AND r.action='revoked'
            LEFT JOIN neon_auth."user" inviter ON inviter.id::text=i.created_by_auth_user_id
            LEFT JOIN neon_auth."user" revoker ON revoker.id::text=r.actor_auth_user_id
            WHERE i.entry_id=e.id
            ORDER BY position LIMIT 5) g
        ),'[]'::jsonb) ELSE '[]'::jsonb END,
        'activity',CASE WHEN v_manage THEN COALESCE((
          SELECT jsonb_agg(to_jsonb(a) ORDER BY a.performed_at DESC,a.id DESC)
          FROM (SELECT h.id,h.previous_status,h.next_status,h.previous_name,h.next_name,h.reason,h.performed_at,
              h.actor_auth_user_id=v_actor AS by_you,
              CASE WHEN v_names THEN actor.email END AS actor,h.created
            FROM (SELECT x.id,x.previous_status,x.next_status,x.previous_name,x.next_name,x.reason,x.performed_at,
                      x.actor_auth_user_id,false AS created
                    FROM public.pool_platform_workspace_entry_audit x WHERE x.entry_id=e.id
                  UNION ALL
                  SELECT c.entry_id,NULL::text,NULL::text,NULL::text,NULL::text,'Entry created',c.performed_at,
                      c.actor_auth_user_id,true
                    FROM public.pool_platform_workspace_entry_created c WHERE c.entry_id=e.id) h
            LEFT JOIN neon_auth."user" actor ON actor.id::text=h.actor_auth_user_id
            ORDER BY h.performed_at DESC,h.id DESC LIMIT 5) a
        ),'[]'::jsonb) ELSE '[]'::jsonb END) ORDER BY e.entry_code)
      FROM public.pool_platform_entries e WHERE e.season_id=p_season_id
    ),'[]'::jsonb));
END;
$fn$;

REVOKE ALL ON FUNCTION public.pool_platform_create_entry(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_create_entry(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_staff_context(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_staff_context(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_roster(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_roster(uuid) TO authenticated;

COMMIT;
