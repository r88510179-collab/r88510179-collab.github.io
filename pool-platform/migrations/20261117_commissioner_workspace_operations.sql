-- Workspace operations, after 20261117_commissioner_workspace_access.sql.
-- Adapt Commercial PR #7's reviewed entry transaction to include display-name
-- corrections. Both fields share the row lock with the existing pick/invite paths.
BEGIN;

CREATE TABLE public.pool_platform_workspace_entry_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.pool_platform_entries(id),
  actor_auth_user_id text NOT NULL,
  previous_status text NOT NULL CHECK (previous_status IN ('active','inactive')),
  next_status text NOT NULL CHECK (next_status IN ('active','inactive')),
  previous_name text NOT NULL,
  next_name text NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 500),
  performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (previous_status<>next_status OR previous_name<>next_name)
);
CREATE INDEX pool_platform_workspace_entry_audit_time
  ON public.pool_platform_workspace_entry_audit(entry_id,performed_at DESC);
ALTER TABLE public.pool_platform_workspace_entry_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_entry_audit FROM PUBLIC,authenticated;
CREATE TRIGGER pool_platform_workspace_entry_audit_immutable
  BEFORE UPDATE OR DELETE ON public.pool_platform_workspace_entry_audit
  FOR EACH ROW EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

CREATE FUNCTION public.pool_platform_workspace_roster(p_season_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_pool_id uuid;
  v_editable boolean;
  v_manage boolean;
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
  RETURN jsonb_build_object('season_id',p_season_id,'editable',v_editable AND v_manage,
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
        'activity',CASE WHEN v_manage THEN COALESCE((
          SELECT jsonb_agg(to_jsonb(a) ORDER BY a.performed_at DESC,a.id DESC)
          FROM (SELECT h.id,h.previous_status,h.next_status,h.previous_name,h.next_name,h.reason,h.performed_at
            FROM public.pool_platform_workspace_entry_audit h WHERE h.entry_id=e.id
            ORDER BY h.performed_at DESC,h.id DESC LIMIT 5) a
        ),'[]'::jsonb) ELSE '[]'::jsonb END) ORDER BY e.entry_code)
      FROM public.pool_platform_entries e WHERE e.season_id=p_season_id
    ),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_roster(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_roster(uuid) TO authenticated;

CREATE FUNCTION public.pool_platform_workspace_update_entry(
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
  -- Resolve and authorize the exact pool and season before locking an entry.
  SELECT p.id INTO v_pool_id
  FROM public.pool_platform_seasons s
  JOIN public.pool_platform_pools p ON p.id=s.pool_id AND p.status='active'
  JOIN public.pool_platform_tenants t ON t.id=p.tenant_id AND t.status='active'
  WHERE s.id=p_season_id AND s.status IN ('setup','active');
  IF NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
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
    THEN RAISE EXCEPTION 'invalid_entry_name'; END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500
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
REVOKE ALL ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) TO authenticated;

-- Read the existing append-only PR #18 revision/evidence records. The
-- participant snapshot stays unchanged and carries no private source references.
CREATE FUNCTION public.pool_platform_workspace_result_history(p_week_id uuid)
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
    WHERE w.id=p_week_id AND s.status IN ('setup','active','complete') AND p.status='active'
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
REVOKE ALL ON FUNCTION public.pool_platform_workspace_result_history(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_result_history(uuid) TO authenticated;

COMMIT;
