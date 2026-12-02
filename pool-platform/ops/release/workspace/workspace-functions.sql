-- The same ten functions with their WORKSPACE bodies: each is what pg_get_functiondef printed for it on the
-- rehearsal database after the six Workspace migrations. Included by reopen-workspace.sql, never run by itself.
-- verify-schema.sql then proves, by fingerprint, that each is exactly the function the migrations create.

CREATE OR REPLACE FUNCTION public.pool_platform_attest_week_final_results(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_correction_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_attest_week_final_results_with_source(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_source_reference text, p_correction_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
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

CREATE OR REPLACE FUNCTION public.pool_platform_create_email_invite(p_entry_id uuid, p_email text, p_expires_hours integer DEFAULT 168)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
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
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_create_pool(p_tenant_id uuid, p_display_name text, p_pool_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION public.pool_platform_list_commissioner_pools()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION public.pool_platform_season_standings_snapshot(p_pool_id uuid, p_season integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.pool_platform_week_projection_snapshot(p_week_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION public.pool_platform_week_result_snapshot(p_week_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'neon_auth', 'pg_temp'
AS $function$
DECLARE
  v_uid text := public.pool_platform_current_user_id();
  v_season_id uuid;
  v_tenant_id uuid;
  v_pool_id uuid;
  v_deadline timestamptz;
  v_rev integer;
  v_results jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_week_id IS NULL THEN RAISE EXCEPTION 'week_not_found'; END IF;
  SELECT s.id,p.tenant_id,p.id,w.deadline_at
    INTO v_season_id,v_tenant_id,v_pool_id,v_deadline
  FROM public.pool_platform_weeks w
  JOIN public.pool_platform_seasons s ON s.id=w.season_id
  JOIN public.pool_platform_pools p ON p.id=s.pool_id
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
  WHERE w.id=p_week_id AND p.status='active' AND t.status='active';
  IF v_pool_id IS NULL THEN RAISE EXCEPTION 'week_not_found'; END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.pool_platform_memberships m
      WHERE m.tenant_id=v_tenant_id AND m.auth_user_id=v_uid
      AND m.role IN ('owner','commissioner','co_commissioner'))
    OR public.pool_platform_workspace_can(v_pool_id,'review_picks')
    OR EXISTS (SELECT 1 FROM public.pool_platform_entries e
      WHERE e.season_id=v_season_id AND e.owner_auth_user_id=v_uid
      AND e.status='active')
  ) THEN RAISE EXCEPTION 'week_not_found'; END IF;
  IF v_deadline IS NULL OR clock_timestamp()<v_deadline THEN
    RETURN jsonb_build_object('week_id',p_week_id,'status','sealed');
  END IF;
  SELECT revision,results INTO v_rev,v_results
    FROM public.pool_platform_week_result_revisions
    WHERE week_id=p_week_id ORDER BY revision DESC LIMIT 1;
  IF v_rev IS NULL THEN
    RETURN jsonb_build_object('week_id',p_week_id,'status','unpublished');
  END IF;
  RETURN jsonb_build_object('week_id',p_week_id,'status','commissioner_attested_not_official',
    'revision',v_rev,'results',v_results);
END;
$function$;
