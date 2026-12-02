-- Commissioner Workspace independent review, after 20261118_commissioner_workspace_followup.sql.
-- Updates SQL functions and their grants. Existing rows and saved links are preserved.
BEGIN;

-- Include Unicode spaces and invisible formatting marks when deciding whether any text is visible.
-- Formatting marks still work inside meaningful names. Check code points under a deterministic collation.
CREATE OR REPLACE FUNCTION public.pool_platform_workspace_text_ok(p_text text)
RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT p_text IS NOT NULL
    AND p_text COLLATE "C" !~ ('['||chr(1)||'-'||chr(31)||chr(127)||'-'||chr(159)||chr(8232)||chr(8233)
                     ||chr(8234)||'-'||chr(8238)||chr(8294)||'-'||chr(8297)||']')
    AND p_text COLLATE "C" !~ ('^['||chr(32)||chr(160)||chr(173)||chr(1564)||chr(5760)||chr(6158)
      ||chr(8192)||'-'||chr(8207)||chr(8239)||chr(8287)||chr(8288)||chr(12288)||chr(65279)||']*$')
$$;

REVOKE ALL ON FUNCTION public.pool_platform_workspace_text_ok(text) FROM PUBLIC,authenticated;

-- Accept a single unquoted mailbox with a dotted ASCII DNS name. Allow dot-atoms and
-- common address tags but refuse display names, multiple addresses, controls and empty labels.
CREATE FUNCTION public.pool_platform_workspace_email(p_email text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path TO pg_catalog,pg_temp AS $function$
  SELECT CASE WHEN length(email) <= 254 AND length(split_part(email,'@',1)) <= 64
    AND email COLLATE "C" ~ $email$^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:[.][a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$$email$
    THEN email END
  FROM (SELECT lower(btrim(p_email) COLLATE "C") AS email) normalized
$function$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_email(text) FROM PUBLIC,authenticated;

-- Serialize delegated writes with staff changes. set_staff takes the pool's exclusive row lock.
-- Take the shared lock before any entry lock and recheck authority at a fresh statement snapshot.
CREATE FUNCTION public.pool_platform_workspace_lock_players(p_pool_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE
SET search_path TO pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_players') THEN RETURN false; END IF;
  PERFORM 1 FROM public.pool_platform_pools p
  WHERE p.id=p_pool_id AND p.status<>'archived' FOR SHARE;
  RETURN FOUND AND public.pool_platform_workspace_can(p_pool_id,'manage_players');
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_lock_players(uuid) FROM PUBLIC,authenticated;

-- Keep revision comparison and audit while validating new assignments by normalized address.

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_set_staff(
  p_pool_id uuid,p_user_id text,p_email text,p_role text,p_expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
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
  -- Serialize first grants and revocations, including when the target row is absent.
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
$$;

CREATE OR REPLACE FUNCTION public.pool_platform_create_entry(
  p_season_id uuid,
  p_entry_code text,
  p_display_name text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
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

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_update_entry(
  p_season_id uuid,p_entry_id uuid,p_display_name text,p_status text,
  p_expected_updated_at timestamptz,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.pool_platform_create_email_invite(
  p_entry_id uuid, p_email text, p_expires_hours integer DEFAULT 168
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_email text := public.pool_platform_workspace_email(p_email);
  v_pool_id uuid;
  v_owner text;
  v_entry_status text;
  v_pool_status text;
  v_season_status text;
  v_tenant_status text;
  v_expires timestamptz;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF v_email IS NULL
    THEN RAISE EXCEPTION 'invalid_invite_email'; END IF;
  IF p_expires_hours IS NULL OR p_expires_hours NOT BETWEEN 1 AND 720
    THEN RAISE EXCEPTION 'invalid_invite_expiry'; END IF;

  SELECT s.pool_id INTO v_pool_id FROM public.pool_platform_entries e
    JOIN public.pool_platform_seasons s ON s.id=e.season_id WHERE e.id=p_entry_id;
  IF NOT public.pool_platform_workspace_lock_players(v_pool_id)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  -- Issuance, claim and explicit withdrawal share the entry lock.
  SELECT e.owner_auth_user_id,e.status,p.status,s.status,t.status
    INTO v_owner,v_entry_status,v_pool_status,v_season_status,v_tenant_status
    FROM public.pool_platform_entries e
    JOIN public.pool_platform_seasons s ON s.id=e.season_id
    JOIN public.pool_platform_pools p ON p.id=s.pool_id
    JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
   WHERE e.id=p_entry_id AND p.id=v_pool_id
   FOR UPDATE OF e;
  IF NOT FOUND OR NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  IF v_owner IS NOT NULL OR v_entry_status <> 'active'
     OR v_pool_status <> 'active' OR v_tenant_status <> 'active'
     OR v_season_status NOT IN ('setup','active')
    THEN RAISE EXCEPTION 'entry_unavailable'; END IF;

  v_expires := now()+make_interval(hours=>p_expires_hours);
  -- Reissuing invalidates all earlier UNCLAIMED email grants for this entry,
  -- including ones addressed to a different recipient. Legacy bearer invites
  -- stay untouched; only their browser grants are retired during cutover.
  UPDATE public.pool_platform_email_invite_grants
     SET revoked_at=now()
   WHERE entry_id=p_entry_id AND claimed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.pool_platform_email_invite_grants(
    entry_id, email_normalized, expires_at, created_by_auth_user_id
  ) VALUES (p_entry_id,v_email,v_expires,v_uid);

  -- A sender can share an entry UUID only. The intended recipient MUST
  -- separately prove ownership of this email through Neon Auth.
  RETURN jsonb_build_object('entry_id',p_entry_id, 'expires_at',v_expires,
                            'delivery','verified_email');
END;
$function$;

-- A workspace confirmation names the grant the operator reviewed. The two-argument
-- function remains available for callers explicitly withdrawing the current invitation.
CREATE FUNCTION public.pool_platform_workspace_revoke_invite_locked(
  p_season_id uuid,p_entry_id uuid,p_expected_grant_id uuid
) RETURNS jsonb LANGUAGE plpgsql
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_pool_id uuid;
  v_now timestamptz;
  v_count integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  SELECT s.pool_id INTO v_pool_id FROM public.pool_platform_seasons s WHERE s.id=p_season_id;
  IF NOT public.pool_platform_workspace_lock_players(v_pool_id)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  PERFORM 1 FROM public.pool_platform_entries e
  WHERE e.id=p_entry_id AND e.season_id=p_season_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  IF NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  IF p_expected_grant_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.pool_platform_email_invite_grants i
    WHERE i.entry_id=p_entry_id AND i.claimed_at IS NULL AND i.revoked_at IS NULL
      AND i.id<>p_expected_grant_id
  ) THEN RAISE EXCEPTION 'workspace_invite_stale'; END IF;

  v_now:=clock_timestamp();
  WITH revoked AS (
    UPDATE public.pool_platform_email_invite_grants SET revoked_at=v_now
    WHERE entry_id=p_entry_id AND claimed_at IS NULL AND revoked_at IS NULL
      AND (p_expected_grant_id IS NULL OR id=p_expected_grant_id)
    RETURNING id
  ), logged AS (
    INSERT INTO public.pool_platform_workspace_invite_audit(entry_id,grant_id,actor_auth_user_id,action,performed_at)
    SELECT p_entry_id,r.id,v_actor,'revoked',v_now FROM revoked r
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM logged;
  RETURN jsonb_build_object('changed',v_count>0,'revoked',v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.pool_platform_workspace_revoke_invite_locked(uuid,uuid,uuid) FROM PUBLIC,authenticated;

CREATE FUNCTION public.pool_platform_workspace_revoke_invite(p_season_id uuid,p_entry_id uuid,p_expected_grant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
BEGIN
  IF public.pool_platform_current_user_id() IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_expected_grant_id IS NULL THEN RAISE EXCEPTION 'workspace_invite_stale'; END IF;
  RETURN public.pool_platform_workspace_revoke_invite_locked(p_season_id,p_entry_id,p_expected_grant_id);
END;
$$;

REVOKE ALL ON FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_revoke_invite(p_season_id uuid,p_entry_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
BEGIN
  IF public.pool_platform_current_user_id() IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  RETURN public.pool_platform_workspace_revoke_invite_locked(p_season_id,p_entry_id,NULL::uuid);
END;
$$;

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_roster(p_season_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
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
              CASE WHEN v_names THEN actor.email END AS actor
            FROM public.pool_platform_workspace_entry_audit h
            LEFT JOIN neon_auth."user" actor ON actor.id::text=h.actor_auth_user_id
            WHERE h.entry_id=e.id
            ORDER BY h.performed_at DESC,h.id DESC LIMIT 5) a
        ),'[]'::jsonb) ELSE '[]'::jsonb END) ORDER BY e.entry_code)
      FROM public.pool_platform_entries e WHERE e.season_id=p_season_id
    ),'[]'::jsonb));
END;
$$;

-- Retain access to recorded revision history when the season is archived.

CREATE OR REPLACE FUNCTION public.pool_platform_workspace_result_history(p_week_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.pool_platform_weeks w
    JOIN public.pool_platform_seasons s ON s.id=w.season_id
    JOIN public.pool_platform_pools p ON p.id=s.pool_id
    JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
    WHERE w.id=p_week_id AND p.status='active'
      AND t.status='active' AND w.deadline_at<=now()
      AND public.pool_platform_is_tenant_commissioner(t.id)
  ) THEN RAISE EXCEPTION 'week_not_found'; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('revision',r.revision,'attested_at',r.attested_at,
      'correction_reason',r.correction_reason,'source_reference',e.source_reference,
      'source_sha256',r.source_sha256,'actor',u.email,'results',r.results) ORDER BY r.revision DESC)
    FROM public.pool_platform_week_result_revisions r
    LEFT JOIN public.pool_platform_week_result_evidence e USING (week_id,revision)
    LEFT JOIN neon_auth."user" u ON u.id::text=r.attested_by_auth_user_id
    WHERE r.week_id=p_week_id
  ),'[]'::jsonb);
END;
$$;

-- Require visible one-line text before writing a pool name or attestation audit text.

CREATE OR REPLACE FUNCTION public.pool_platform_create_pool(
  p_tenant_id uuid, p_display_name text, p_pool_type text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_name text := btrim(p_display_name);
  v_tenant_status text;
  v_slug text;
  v_rules jsonb;
  v_pool public.pool_platform_pools%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_text_ok(v_name) OR length(v_name) NOT BETWEEN 3 AND 120
    THEN RAISE EXCEPTION 'invalid_pool_name'; END IF;
  IF p_pool_type IS NULL OR p_pool_type NOT IN ('pickem','survivor')
    THEN RAISE EXCEPTION 'invalid_pool_type'; END IF;
  SELECT status INTO v_tenant_status
    FROM public.pool_platform_tenants WHERE id=p_tenant_id;
  IF v_tenant_status IS DISTINCT FROM 'active'
     OR NOT EXISTS(
       SELECT 1 FROM public.pool_platform_memberships
       WHERE tenant_id=p_tenant_id AND auth_user_id=v_uid
         AND role IN ('owner','commissioner')
     ) THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- The internal slug is deterministic-looking but non-predictable, and never user supplied.
  -- Unique index is the definitive collision guard across all tenant pools.
  v_slug:=left(coalesce(nullif(trim(both '-' from
    regexp_replace(lower(v_name),'[^a-z0-9]+','-','g')),''),'pool'),40)
    ||'-'||substr(replace(gen_random_uuid()::text,'-',''),1,12);
  v_rules := CASE WHEN p_pool_type='pickem'
      THEN '{"pointsPerCorrectPick":1,"tiesBothLose":true}'::jsonb
      ELSE '{"tiesEliminate":true,"repeatTeamsAllowed":false}'::jsonb END;
  INSERT INTO public.pool_platform_pools(tenant_id,slug,display_name,pool_type,status,rules)
    VALUES (p_tenant_id,v_slug,v_name,p_pool_type,'active',v_rules)
    RETURNING * INTO v_pool;
  RETURN jsonb_build_object('id',v_pool.id,'slug',v_pool.slug,
     'display_name',v_pool.display_name,'pool_type',v_pool.pool_type,
     'status','active','rules',v_pool.rules);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_attest_week_final_results(
  p_week_id uuid,
  p_expected_revision integer,
  p_results jsonb,
  p_source_sha256 text,
  p_correction_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path TO 'public','neon_auth','pg_temp'
AS $fn$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_games jsonb;
  v_deadline timestamptz;
  v_status text;
  v_game_count integer;
  v_results_count integer;
  v_seen_games text[] := ARRAY[]::text[];
  v_seen_teams text[] := ARRAY[]::text[];
  v_game jsonb;
  v_result jsonb;
  v_game_id text;
  v_away text;
  v_home text;
  v_side text;
  v_score text;
  v_kickoff_text text;
  v_kickoff timestamptz;
  v_last integer;
  v_previous jsonb;
BEGIN
  -- MUST stay the first executable statement: the browser retries exactly
  -- once on auth_required, which is safe only before reads, locks or writes.
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_week_id IS NULL THEN RAISE EXCEPTION 'week_not_found'; END IF;

  -- The same not-found error for missing and foreign pool weeks. Only an
  -- authorized member can acquire the row lock used to serialize revisions.
  SELECT w.config->'games',w.deadline_at,w.status
    INTO v_games,v_deadline,v_status
  FROM public.pool_platform_weeks w
  JOIN public.pool_platform_seasons s ON s.id=w.season_id
  JOIN public.pool_platform_pools p ON p.id=s.pool_id
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  JOIN public.pool_platform_memberships m ON m.tenant_id=t.id
  WHERE w.id=p_week_id AND m.auth_user_id=v_uid
    AND m.role IN ('owner','commissioner','co_commissioner')
    AND t.status='active' AND p.status='active'
    AND s.status IN ('setup','active','complete')
  FOR UPDATE OF w;
  IF NOT FOUND THEN RAISE EXCEPTION 'week_not_found'; END IF;

  IF v_status IS NULL OR v_status NOT IN ('open','locked','final') OR
     v_deadline IS NULL OR clock_timestamp()<v_deadline THEN
    RAISE EXCEPTION 'week_not_eligible_for_final_attestation';
  END IF;
  IF jsonb_typeof(v_games) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_verified_schedule';
  END IF;
  v_game_count:=jsonb_array_length(v_games);
  IF v_game_count<1 OR v_game_count>16 THEN
    RAISE EXCEPTION 'invalid_verified_schedule';
  END IF;
  IF jsonb_typeof(p_results) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_final_results';
  END IF;
  SELECT count(*) INTO v_results_count FROM jsonb_object_keys(p_results);
  IF v_results_count<>v_game_count OR
     p_source_sha256 IS NULL OR p_source_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_final_results';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<0 THEN
    RAISE EXCEPTION 'invalid_expected_revision';
  END IF;
  FOR v_game IN SELECT value FROM jsonb_array_elements(v_games) AS t(value) LOOP
    v_game_id:=v_game->>'id';
    v_away:=v_game->'away'->>'key';
    v_home:=v_game->'home'->>'key';
    IF v_game_id IS NULL OR v_game_id !~ '^[A-Za-z0-9_-]{1,100}$'
      OR v_game_id=ANY(v_seen_games)
      OR v_away IS NULL OR v_home IS NULL
      OR v_away !~ '^[A-Za-z0-9-]{2,16}$'
      OR v_home !~ '^[A-Za-z0-9-]{2,16}$'
      OR v_away=v_home OR v_away=ANY(v_seen_teams)
      OR v_home=ANY(v_seen_teams) THEN
      RAISE EXCEPTION 'invalid_verified_schedule';
    END IF;
    v_seen_games:=array_append(v_seen_games,v_game_id);
    v_seen_teams:=array_append(array_append(v_seen_teams,v_away),v_home);

    -- Use the verified schedule's UTC timestamp format. PostgreSQL also accepts
    -- relative dates, date-only values and infinity, which cannot verify a kickoff.
    v_kickoff_text:=v_game->>'kickoff';
    IF v_kickoff_text IS NULL THEN
      RAISE EXCEPTION 'game_not_started_or_schedule_missing';
    END IF;
    IF v_kickoff_text !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{3})?Z$' THEN
      RAISE EXCEPTION 'invalid_verified_schedule';
    END IF;
    BEGIN
      v_kickoff:=v_kickoff_text::timestamptz;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RAISE EXCEPTION 'invalid_verified_schedule';
    END;
    IF v_kickoff>clock_timestamp() THEN
      RAISE EXCEPTION 'game_not_started_or_schedule_missing';
    END IF;

    IF NOT (p_results ? v_game_id) THEN RAISE EXCEPTION 'invalid_final_results'; END IF;
    v_result:=p_results->v_game_id;
    IF jsonb_typeof(v_result) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'invalid_final_results';
    END IF;
    -- Exactly these three keys, a string status equal to 'final', and two
    -- JSON numbers. IS DISTINCT FROM never yields NULL, so a missing key or a
    -- JSON null can no longer fall through the IF.
    IF (SELECT array_agg(k ORDER BY k COLLATE "C") FROM jsonb_object_keys(v_result) AS k)
         IS DISTINCT FROM ARRAY['away_score','home_score','status']::text[]
      OR jsonb_typeof(v_result->'status') IS DISTINCT FROM 'string'
      OR (v_result->>'status') IS DISTINCT FROM 'final'
      OR jsonb_typeof(v_result->'away_score') IS DISTINCT FROM 'number'
      OR jsonb_typeof(v_result->'home_score') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'invalid_final_results';
    END IF;
    FOREACH v_side IN ARRAY ARRAY['away_score','home_score'] LOOP
      v_score:=v_result->>v_side;
      IF v_score IS NULL OR v_score !~ '^(0|[1-9][0-9]{0,2})$'
        OR v_score::integer>200 THEN
        RAISE EXCEPTION 'invalid_final_results';
      END IF;
    END LOOP;
  END LOOP;

  SELECT coalesce(max(revision),0) INTO v_last
    FROM public.pool_platform_week_result_revisions
    WHERE week_id=p_week_id;
  IF v_last<>p_expected_revision THEN RAISE EXCEPTION 'stale_result_revision'; END IF;
  IF v_last=0 THEN
    IF p_correction_reason IS NOT NULL THEN
      RAISE EXCEPTION 'initial_attestation_cannot_be_correction';
    END IF;
  ELSE
    IF p_correction_reason IS NULL
      OR length(btrim(p_correction_reason)) NOT BETWEEN 8 AND 240
      OR NOT public.pool_platform_workspace_text_ok(p_correction_reason)
      THEN RAISE EXCEPTION 'correction_reason_required'; END IF;
    SELECT results INTO v_previous FROM public.pool_platform_week_result_revisions
      WHERE week_id=p_week_id AND revision=v_last;
    IF v_previous=p_results THEN RAISE EXCEPTION 'no_result_change'; END IF;
  END IF;
  INSERT INTO public.pool_platform_week_result_revisions
    (week_id,revision,results,source_sha256,attested_by_auth_user_id,correction_reason)
  VALUES (p_week_id,v_last+1,p_results,p_source_sha256,v_uid,p_correction_reason);
  RETURN jsonb_build_object('week_id',p_week_id,'revision',v_last+1,
    'status','commissioner_attested_not_official','source_sha256',p_source_sha256);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.pool_platform_attest_week_final_results_with_source(
  p_week_id uuid,
  p_expected_revision integer,
  p_results jsonb,
  p_source_sha256 text,
  p_source_reference text,
  p_correction_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path TO 'public','neon_auth','pg_temp'
AS $fn$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_reference text;
  v_result jsonb;
  v_revision integer;
BEGIN
  -- MUST be the first executable guard because the browser's auth_required
  -- retry is only safe before reads, locks, or writes.
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  v_reference:=btrim(p_source_reference);
  IF v_reference IS NULL OR length(v_reference) NOT BETWEEN 12 AND 500
    OR NOT public.pool_platform_workspace_text_ok(v_reference) THEN
    RAISE EXCEPTION 'invalid_result_source_reference';
  END IF;
  v_result:=public.pool_platform_attest_week_final_results(
    p_week_id,p_expected_revision,p_results,p_source_sha256,p_correction_reason);
  v_revision:=(v_result->>'revision')::integer;
  INSERT INTO public.pool_platform_week_result_evidence
    (week_id,revision,source_reference)
  VALUES(p_week_id,v_revision,v_reference);
  RETURN v_result || jsonb_build_object('source_reference_saved',true);
END;
$fn$;

REVOKE ALL ON FUNCTION public.pool_platform_attest_week_final_results(uuid,integer,jsonb,text,text) FROM PUBLIC,authenticated;

COMMIT;
