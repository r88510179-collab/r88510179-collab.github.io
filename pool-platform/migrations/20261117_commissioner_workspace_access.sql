-- Commissioner Workspace. Apply after the PR #18 migrations.
-- Adapt the verified-account and pool-scoped delegation model from CRM PR #19.
-- A workspace assignment is deliberately separate from tenant membership: the
-- existing tenant-wide RPCs must still reject a delegated assistant.
BEGIN;

CREATE TABLE public.pool_platform_workspace_staff (
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id),
  auth_user_id text NOT NULL,
  role text CHECK (role IN ('viewer','scorekeeper','assistant')),
  revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY (pool_id,auth_user_id)
);
ALTER TABLE public.pool_platform_workspace_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_staff FROM PUBLIC,authenticated;

CREATE TABLE public.pool_platform_workspace_staff_audit (
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id),
  auth_user_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  actor_auth_user_id text NOT NULL,
  previous_role text CHECK (previous_role IN ('viewer','scorekeeper','assistant')),
  next_role text CHECK (next_role IN ('viewer','scorekeeper','assistant')),
  performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (previous_role IS DISTINCT FROM next_role),
  PRIMARY KEY (pool_id,auth_user_id,revision)
);
CREATE INDEX pool_platform_workspace_staff_audit_time
  ON public.pool_platform_workspace_staff_audit(pool_id,performed_at DESC);
ALTER TABLE public.pool_platform_workspace_staff_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_staff_audit FROM PUBLIC,authenticated;

CREATE FUNCTION public.pool_platform_workspace_audit_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog,pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'workspace_audit_immutable';
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_audit_immutable() FROM PUBLIC,authenticated;
CREATE TRIGGER pool_platform_workspace_staff_audit_immutable
  BEFORE UPDATE OR DELETE ON public.pool_platform_workspace_staff_audit
  FOR EACH ROW EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

-- Internal, pool-scoped authority. Existing tenant members keep their exact
-- legacy rights. The three CRM presets expose only supported capabilities.
CREATE FUNCTION public.pool_platform_workspace_role(p_pool_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT COALESCE(m.role,g.role)
  FROM public.pool_platform_pools p
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id AND t.status='active'
  LEFT JOIN public.pool_platform_memberships m ON m.tenant_id=p.tenant_id
    AND m.auth_user_id=public.pool_platform_current_user_id()
    AND m.role IN ('owner','commissioner','co_commissioner')
  LEFT JOIN public.pool_platform_workspace_staff g ON g.pool_id=p.id
    AND g.auth_user_id=public.pool_platform_current_user_id() AND p.status='active'
  WHERE p.id=p_pool_id AND p.status<>'archived'
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_role(uuid) FROM PUBLIC,authenticated;

CREATE FUNCTION public.pool_platform_workspace_can(p_pool_id uuid,p_capability text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT COALESCE(CASE p_capability
    WHEN 'view_pool' THEN role IS NOT NULL
    WHEN 'review_picks' THEN role IN ('owner','commissioner','co_commissioner','scorekeeper','assistant')
    WHEN 'manage_players' THEN role IN ('owner','commissioner','co_commissioner','assistant')
    WHEN 'manage_staff' THEN role IN ('owner','commissioner')
    ELSE false END,false)
  FROM (SELECT public.pool_platform_workspace_role(p_pool_id) AS role) a
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_can(uuid,text) FROM PUBLIC,authenticated;

CREATE FUNCTION public.pool_platform_workspace_staff_context(p_pool_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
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
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_staff_context(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_staff_context(uuid) TO authenticated;

CREATE FUNCTION public.pool_platform_workspace_set_staff(
  p_pool_id uuid,p_user_id text,p_email text,p_role text,p_expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_tenant_id uuid;
  v_target text;
  v_email text := lower(btrim(p_email));
  v_previous text;
  v_revision integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  -- Serialize first grants and revocations, including when the target row is absent.
  SELECT p.tenant_id INTO v_tenant_id FROM public.pool_platform_pools p
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE p.id=p_pool_id AND p.status='active' AND t.status='active' FOR UPDATE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;
  IF NOT public.pool_platform_workspace_can(p_pool_id,'manage_staff')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  IF p_expected_revision IS NULL OR p_expected_revision < 0
    OR (p_role IS NOT NULL AND p_role NOT IN ('viewer','scorekeeper','assistant'))
    OR (p_user_id IS NULL) = (p_email IS NULL)
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_user_id IS NULL AND (p_expected_revision<>0 OR p_role IS NULL OR length(v_email)>254
    OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_user_id IS NOT NULL AND p_expected_revision=0
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;

  IF p_user_id IS NULL THEN
    -- An email is only used to find an existing eligible OTP identity. Persist
    -- the Auth ID so email changes or reuse never transfer an assignment.
    SELECT min(u.id::text) INTO v_target FROM neon_auth."user" u
    WHERE lower(u.email)=v_email AND u."emailVerified"=true AND COALESCE(u.banned,false)=false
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
REVOKE ALL ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) TO authenticated;

-- Extend only the pool-scoped reads and participant write gates.
CREATE OR REPLACE FUNCTION public.pool_platform_list_commissioner_pools()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'slug', p.slug,
        'display_name', p.display_name,
        'pool_type', p.pool_type,
        'status', p.status
      ) ORDER BY lower(p.display_name), p.slug
    )
    FROM public.pool_platform_pools p
    JOIN public.pool_platform_tenants t ON t.id = p.tenant_id
    WHERE p.status <> 'archived'
      AND public.pool_platform_workspace_can(p.id,'view_pool')
      AND t.status = 'active'
  ), '[]'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_commissioner_context(p_pool_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid text:=public.pool_platform_current_user_id();
  v_pool public.pool_platform_pools%ROWTYPE;
  v_legacy_commissioner boolean;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;

  SELECT * INTO v_pool
  FROM public.pool_platform_pools
  WHERE slug=p_pool_slug AND status<>'archived'
  ORDER BY created_at DESC LIMIT 1;

  v_legacy_commissioner:=public.pool_platform_is_tenant_commissioner(v_pool.tenant_id);
  v_role:=public.pool_platform_workspace_role(v_pool.id);
  IF v_pool.id IS NULL OR (NOT v_legacy_commissioner AND v_role IS NULL)
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  RETURN jsonb_build_object(
    'pool',jsonb_build_object(
      'id',v_pool.id,'tenant_id',v_pool.tenant_id,'slug',v_pool.slug,
      'display_name',v_pool.display_name,'pool_type',v_pool.pool_type,
      'rules',v_pool.rules,'branding',v_pool.branding
    ),
    'workspace_access',jsonb_build_object(
      'role',COALESCE(v_role,CASE WHEN v_legacy_commissioner THEN 'co_commissioner' END),
      'contest_operations',v_legacy_commissioner,
      'manage_staff',public.pool_platform_workspace_can(v_pool.id,'manage_staff'),
      'manage_players',v_pool.status='active' AND public.pool_platform_workspace_can(v_pool.id,'manage_players'),
      'review_picks',v_legacy_commissioner OR public.pool_platform_workspace_can(v_pool.id,'review_picks')
    ),
    'seasons',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',s.id,'season',s.season,'status',s.status,'config',s.config,
        'entries',COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id',e.id,'entry_code',e.entry_code,'display_name',e.display_name,
            'status',e.status,'claimed',e.owner_auth_user_id IS NOT NULL,
            'submissions',COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'week',sw.week,'source',ss.source,'status',ss.status,
                'revision',ss.revision,'submitted_at',ss.submitted_at
              ) ORDER BY sw.week)
              FROM public.pool_platform_submissions ss
              JOIN public.pool_platform_weeks sw ON sw.id=ss.week_id
              WHERE ss.entry_id=e.id
            ),'[]'::jsonb)
          ) ORDER BY e.entry_code)
          FROM public.pool_platform_entries e WHERE e.season_id=s.id
        ),'[]'::jsonb),
        'weeks',COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id',w.id,'week',w.week,'status',w.status,
            'opens_at',w.opens_at,'deadline_at',w.deadline_at,'config',w.config
          ) ORDER BY w.week)
          FROM public.pool_platform_weeks w WHERE w.season_id=s.id
        ),'[]'::jsonb)
      ) ORDER BY s.season DESC)
      FROM public.pool_platform_seasons s WHERE s.pool_id=v_pool.id
    ),'[]'::jsonb)
  );
END;
$function$;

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
    THEN RAISE EXCEPTION 'invalid_entry_name'; END IF;

  SELECT p.id INTO v_pool_id
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id = s.pool_id
  JOIN public.pool_platform_tenants t ON t.id = p.tenant_id
  WHERE s.id = p_season_id
    AND s.status IN ('setup', 'active')
    AND p.status = 'active'
    AND t.status = 'active';
  IF v_pool_id IS NULL OR NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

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

CREATE OR REPLACE FUNCTION public.pool_platform_create_email_invite(
  p_entry_id uuid, p_email text, p_expires_hours integer DEFAULT 168
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_email text := NULLIF(lower(btrim(p_email)), '');
  v_pool_id uuid;
  v_owner text;
  v_entry_status text;
  v_pool_status text;
  v_season_status text;
  v_tenant_status text;
  v_expires timestamptz;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF v_email IS NULL OR length(v_email) > 254
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    THEN RAISE EXCEPTION 'invalid_invite_email'; END IF;
  IF p_expires_hours IS NULL OR p_expires_hours NOT BETWEEN 1 AND 720
    THEN RAISE EXCEPTION 'invalid_invite_expiry'; END IF;

  -- Entry-first lock ordering is also used by claim_email_invite.
  -- New grant issuance serializes with claims and rotates older grants.
  SELECT p.id, e.owner_auth_user_id, e.status, p.status, s.status, t.status
    INTO v_pool_id, v_owner, v_entry_status, v_pool_status,
         v_season_status, v_tenant_status
    FROM public.pool_platform_entries e
    JOIN public.pool_platform_seasons s ON s.id=e.season_id
    JOIN public.pool_platform_pools p ON p.id=s.pool_id
    JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
   WHERE e.id=p_entry_id AND (public.pool_platform_is_tenant_commissioner(p.tenant_id)
         OR public.pool_platform_workspace_can(p.id,'manage_players'))
   FOR UPDATE OF e;
  IF v_pool_id IS NULL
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

CREATE OR REPLACE FUNCTION public.pool_platform_week_projection_snapshot(p_week_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_pool_id uuid;
  v_tenant_id uuid;
  v_season_id uuid;
  v_season integer;
  v_week integer;
  v_status text;
  v_pool_type text;
  v_deadline timestamptz;
  v_games jsonb;
  v_can_read boolean := false;
  v_visible boolean;
  v_entries jsonb;
BEGIN
  -- FIRST executable statement: required by PlatformClient's idempotent
  -- one-time auth_required retry contract. No query precedes this guard.
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_week_id IS NULL THEN RAISE EXCEPTION 'week_not_found'; END IF;

  SELECT p.id,p.tenant_id,s.id,s.season,w.week,w.status,p.pool_type,w.deadline_at,w.config->'games'
    INTO v_pool_id,v_tenant_id,v_season_id,v_season,v_week,v_status,v_pool_type,v_deadline,v_games
  FROM public.pool_platform_weeks w
  JOIN public.pool_platform_seasons s ON s.id=w.season_id
  JOIN public.pool_platform_pools p ON p.id=s.pool_id
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE w.id=p_week_id AND p.status='active' AND t.status='active'
    AND s.status IN ('setup','active','complete');

  IF v_pool_id IS NULL THEN RAISE EXCEPTION 'week_not_found'; END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.pool_platform_memberships m
    WHERE m.tenant_id=v_tenant_id AND m.auth_user_id=v_uid
      AND m.role IN ('owner','commissioner','co_commissioner')
  ) OR public.pool_platform_workspace_can(v_pool_id,'review_picks') OR EXISTS(
    SELECT 1 FROM public.pool_platform_entries e
    WHERE e.season_id=v_season_id AND e.owner_auth_user_id=v_uid
      AND e.status='active'
  ) INTO v_can_read;
  -- Same generic error for missing/unauthorized week; do not reveal its existence.
  IF NOT v_can_read THEN RAISE EXCEPTION 'week_not_found'; END IF;

  -- Final state does NOT itself make submitted picks visible before the real
  -- deadline. A public schedule never grants access to this database.
  v_visible := v_status IN ('open','locked','final')
    AND clock_timestamp() >= v_deadline;
  IF NOT v_visible THEN
    RETURN jsonb_build_object(
      'pool_id',v_pool_id,'season',v_season,'week',v_week,
      'week_id',p_week_id,'pool_type',v_pool_type,'deadline_at',v_deadline,
      'visibility','sealed','entries','[]'::jsonb
    );
  END IF;

  IF (SELECT count(*) FROM public.pool_platform_entries e
      WHERE e.season_id=v_season_id AND e.status IN ('active','eliminated'))>512
    THEN RAISE EXCEPTION 'standings_pool_too_large'; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'entry_id', e.id,
    'entry_code', e.entry_code,
    'display_name', e.display_name,
    'entry_status', e.status,
    'submission', CASE WHEN sub.id IS NULL THEN NULL ELSE jsonb_build_object(
      'status', sub.status,
      'source', sub.source,
      'payload',CASE WHEN v_pool_type='pickem' THEN
        jsonb_build_object('picks',sub.payload->'picks')
      ELSE jsonb_build_object('team',sub.payload->'team') END
    ) END
  ) ORDER BY e.entry_code,e.id), '[]'::jsonb)
    INTO v_entries
  FROM public.pool_platform_entries e
  LEFT JOIN public.pool_platform_submissions sub
    ON sub.entry_id=e.id AND sub.week_id=p_week_id
    AND sub.status IN ('submitted','locked')
  WHERE e.season_id=v_season_id AND e.status IN ('active','eliminated');

  RETURN jsonb_build_object(
    'pool_id',v_pool_id,'season',v_season,'week',v_week,
    'week_id',p_week_id,'pool_type',v_pool_type,'deadline_at',v_deadline,
    'visibility','after_deadline',
    'entries',v_entries
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_season_standings_snapshot(p_pool_id uuid, p_season integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $fn$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_tenant_id uuid;
  v_season_id uuid;
  v_pool_type text;
  v_rules jsonb;
  v_now timestamptz;
  v_entries jsonb;
  v_weeks jsonb;
BEGIN
  -- FIRST executable statement: required by PlatformClient's one-time auth_required
  -- retry contract. No query precedes this guard.
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_pool_id IS NULL OR p_season IS NULL THEN RAISE EXCEPTION 'season_not_found'; END IF;

  SELECT p.tenant_id,s.id,p.pool_type,p.rules
    INTO v_tenant_id,v_season_id,v_pool_type,v_rules
  FROM public.pool_platform_pools p
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  JOIN public.pool_platform_seasons s ON s.pool_id=p.id AND s.season=p_season
  WHERE p.id=p_pool_id AND p.status='active' AND t.status='active'
    AND s.status IN ('setup','active','complete');
  IF v_season_id IS NULL THEN RAISE EXCEPTION 'season_not_found'; END IF;

  IF NOT (
    EXISTS (SELECT 1 FROM public.pool_platform_memberships m
      WHERE m.tenant_id=v_tenant_id AND m.auth_user_id=v_uid
        AND m.role IN ('owner','commissioner','co_commissioner'))
    OR public.pool_platform_workspace_can(p_pool_id,'review_picks')
    OR EXISTS (SELECT 1 FROM public.pool_platform_entries e
      WHERE e.season_id=v_season_id AND e.owner_auth_user_id=v_uid
        AND e.status='active')
  ) THEN RAISE EXCEPTION 'season_not_found'; END IF;

  IF (SELECT count(*) FROM public.pool_platform_entries e
      WHERE e.season_id=v_season_id AND e.status IN ('active','eliminated'))>512
    THEN RAISE EXCEPTION 'standings_pool_too_large'; END IF;

  -- One instant decides which weeks are past their deadline, for the whole answer.
  v_now := clock_timestamp();

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'entry_id',e.id,'entry_code',e.entry_code,
      'display_name',e.display_name,'entry_status',e.status
    ) ORDER BY e.entry_code,e.id),'[]'::jsonb)
    INTO v_entries
  FROM public.pool_platform_entries e
  WHERE e.season_id=v_season_id AND e.status IN ('active','eliminated');

  SELECT COALESCE(jsonb_agg(
    CASE WHEN v_now>=w.deadline_at THEN jsonb_build_object(
      'week',w.week,'week_id',w.id,'deadline_at',w.deadline_at,
      'visibility','after_deadline',
      'games',COALESCE(w.config->'games','[]'::jsonb),
      'result',(SELECT jsonb_build_object('revision',r.revision,'results',r.results)
        FROM public.pool_platform_week_result_revisions r
        WHERE r.week_id=w.id ORDER BY r.revision DESC LIMIT 1),
      'submissions',(SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'entry_id',sub.entry_id,'source',sub.source,'status',sub.status,
          'payload',CASE WHEN v_pool_type='pickem'
            THEN jsonb_build_object('picks',sub.payload->'picks')
            ELSE jsonb_build_object('team',sub.payload->'team') END
        ) ORDER BY sub.entry_id),'[]'::jsonb)
        FROM public.pool_platform_submissions sub
        JOIN public.pool_platform_entries e ON e.id=sub.entry_id
        WHERE sub.week_id=w.id AND sub.status IN ('submitted','locked')
          AND e.season_id=v_season_id AND e.status IN ('active','eliminated'))
    ) ELSE jsonb_build_object(
      'week',w.week,'week_id',w.id,'deadline_at',w.deadline_at,
      'visibility','sealed','games',NULL,'result',NULL,'submissions',NULL
    ) END ORDER BY w.week),'[]'::jsonb)
    INTO v_weeks
  FROM public.pool_platform_weeks w
  WHERE w.season_id=v_season_id AND w.status IN ('open','locked','final');

  RETURN jsonb_build_object(
    'pool_id',p_pool_id,'season',p_season,'pool_type',v_pool_type,
    -- Only the rules the grading understands; anything else stored on the pool stays there.
    'rules',jsonb_strip_nulls(jsonb_build_object(
      'tiesBothLose',v_rules->'tiesBothLose',
      'pointsPerCorrectPick',v_rules->'pointsPerCorrectPick',
      'tiesEliminate',v_rules->'tiesEliminate',
      'repeatTeamsAllowed',v_rules->'repeatTeamsAllowed',
      'missingSurvivorPick',v_rules->'missingSurvivorPick')),
    'entries',v_entries,'weeks',v_weeks,
    'status','commissioner_attested_not_official');
END;
$fn$;

REVOKE ALL ON FUNCTION public.pool_platform_list_commissioner_pools() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_list_commissioner_pools() TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_commissioner_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_commissioner_context(text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_create_entry(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_create_entry(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_create_email_invite(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_create_email_invite(uuid,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_week_projection_snapshot(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_week_projection_snapshot(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_season_standings_snapshot(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_season_standings_snapshot(uuid,integer) TO authenticated;

COMMIT;
