-- Commissioner Workspace follow-up. Apply after 20261117_commissioner_workspace_operations.sql, in one transaction.
-- Additive: one table, three functions and three TRUNCATE guards are new. Five function bodies written by the two
-- 20261117 migrations (and one by 20261111_week_final_attestations.sql) are replaced with CREATE OR REPLACE, which
-- keeps each function's owner and grants; the grants are restated at the end all the same.
--
-- What it corrects, each with a check in tests/fixtures/commissioner-workspace-followup-db-fixture.sql:
--   1. A Pick reviewer or Roster assistant could read a closed week's picks and the season standings but was refused
--      that week's recorded final scores, so their weekly standings card never showed them.
--   2. A display name or a change reason could carry control characters and bidirectional overrides. Names are shown
--      to every participant in the standings and reasons are kept for good, so both are refused, as the result
--      evidence and correction reason already are.
--   3. TRUNCATE does not fire row triggers: the two workspace audit tables could be emptied by their owner.
--   4. A pool role could not be removed while its pool was paused, so the assignment came back with the pool.
--   5. A pending invitation could only be withdrawn by reissuing it or deactivating the entry. It can now be revoked
--      on its own, by whoever may manage the roster, and the roster tells that person whom the invitation is for.
--   6. The entry history named the change but not who made it.
BEGIN;

-- Text a person typed that others will read: no control characters (C0, DEL, C1), no line or paragraph separator, no
-- bidirectional embedding, override or isolate control, and something visible left once spaces, no-break spaces and
-- zero-width characters are taken away. Zero-width joiners and direction marks inside a name stay allowed: several
-- scripts need them. Built from code points, so it reads the same under any locale or string-escape setting.
CREATE FUNCTION public.pool_platform_workspace_text_ok(p_text text)
RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT p_text IS NOT NULL
    AND p_text !~ ('['||chr(1)||'-'||chr(31)||chr(127)||'-'||chr(159)||chr(8232)||chr(8233)
                     ||chr(8234)||'-'||chr(8238)||chr(8294)||'-'||chr(8297)||']')
    AND btrim(translate(p_text,chr(160)||chr(8203)||chr(8204)||chr(8205)||chr(8206)||chr(8207)
                     ||chr(8239)||chr(8288)||chr(65279),''))<>''
$$;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_text_ok(text) FROM PUBLIC,authenticated;

-- 3. The audit tables are append-only for their owner as well.
CREATE TRIGGER pool_platform_workspace_staff_audit_no_truncate
  BEFORE TRUNCATE ON public.pool_platform_workspace_staff_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();
CREATE TRIGGER pool_platform_workspace_entry_audit_no_truncate
  BEFORE TRUNCATE ON public.pool_platform_workspace_entry_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

-- 5. Who withdrew an invitation. The grant row itself already records who issued it, for whom and when, and when it
-- was claimed or revoked; a grant revoked by a newer invitation or by deactivating its entry is explained by that
-- invitation or by the entry audit row. Only a revocation on its own had nowhere to say who did it.
CREATE TABLE public.pool_platform_workspace_invite_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.pool_platform_entries(id),
  grant_id uuid NOT NULL REFERENCES public.pool_platform_email_invite_grants(id),
  actor_auth_user_id text NOT NULL,
  action text NOT NULL CHECK (action='revoked'),
  performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (grant_id,action)
);
CREATE INDEX pool_platform_workspace_invite_audit_time
  ON public.pool_platform_workspace_invite_audit(entry_id,performed_at DESC);
ALTER TABLE public.pool_platform_workspace_invite_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pool_platform_workspace_invite_audit FROM PUBLIC,authenticated;
CREATE TRIGGER pool_platform_workspace_invite_audit_immutable
  BEFORE UPDATE OR DELETE ON public.pool_platform_workspace_invite_audit
  FOR EACH ROW EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();
CREATE TRIGGER pool_platform_workspace_invite_audit_no_truncate
  BEFORE TRUNCATE ON public.pool_platform_workspace_invite_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.pool_platform_workspace_audit_immutable();

-- 4. As 20261117, except that removing access is accepted for a paused pool: only a grant or a change of role needs
-- the pool to be active. A removal can only take access away, and must not have to wait for the pool to come back.
CREATE OR REPLACE FUNCTION public.pool_platform_workspace_set_staff(
  p_pool_id uuid,p_user_id text,p_email text,p_role text,p_expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_tenant_id uuid;
  v_pool_status text;
  v_target text;
  v_email text := lower(btrim(p_email));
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
  IF p_user_id IS NULL AND (p_expected_revision<>0 OR p_role IS NULL OR length(v_email)>254
    OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_user_id IS NOT NULL AND p_expected_revision=0
    THEN RAISE EXCEPTION 'workspace_invalid_role_request'; END IF;
  IF p_role IS NOT NULL AND v_pool_status<>'active'
    THEN RAISE EXCEPTION 'workspace_pool_inactive'; END IF;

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

-- 2. As 20261117, with the name checked by pool_platform_workspace_text_ok.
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

-- 2. As 20261117, with the name and the reason checked by pool_platform_workspace_text_ok.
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

-- 5. Withdraw an entry's unclaimed invitation without touching the entry. The entry row is locked first, as issuing
-- and claiming an invitation lock it, so the three cannot interleave: a claim that got there first leaves nothing to
-- revoke, and a claim that comes after finds no invitation. Authorized like a roster edit, except that the pool need
-- not be active for a tenant commissioner: this can only take access away.
CREATE FUNCTION public.pool_platform_workspace_revoke_invite(p_season_id uuid,p_entry_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor text := public.pool_platform_current_user_id();
  v_pool_id uuid;
  v_now timestamptz;
  v_count integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  SELECT s.pool_id INTO v_pool_id FROM public.pool_platform_seasons s WHERE s.id=p_season_id;
  IF NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  PERFORM 1 FROM public.pool_platform_entries e
  WHERE e.id=p_entry_id AND e.season_id=p_season_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'commissioner_required'; END IF;
  IF NOT public.pool_platform_workspace_can(v_pool_id,'manage_players')
    THEN RAISE EXCEPTION 'commissioner_required'; END IF;

  v_now:=clock_timestamp();
  WITH revoked AS (
    UPDATE public.pool_platform_email_invite_grants SET revoked_at=v_now
    WHERE entry_id=p_entry_id AND claimed_at IS NULL AND revoked_at IS NULL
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
REVOKE ALL ON FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_revoke_invite(uuid,uuid) TO authenticated;

-- 5 and 6. As 20261117, and for a roster manager only: whom the open invitation is for and until when, the entry's
-- last invitations with what became of each, and who made each change. An account's address is given to an owner
-- or commissioner, who assigns the staff and already reads their addresses; anyone else is told only whether a
-- change was their own. A viewer or Pick reviewer still gets none of it. 'invite_management' tells the page that
-- this backend can revoke an invitation.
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
          SELECT jsonb_build_object('email',i.email_normalized,'expires_at',i.expires_at,'created_at',i.created_at)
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

-- 1. As 20261111, with the pool's Pick reviewer and Roster assistant admitted. They already read the same finals
-- through pool_platform_season_standings_snapshot, so nothing new is disclosed to them.
CREATE OR REPLACE FUNCTION public.pool_platform_week_result_snapshot(p_week_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public','neon_auth','pg_temp'
AS $fn$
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
$fn$;

REVOKE ALL ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_set_staff(uuid,text,text,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_create_entry(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_create_entry(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_update_entry(uuid,uuid,text,text,timestamptz,text) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_workspace_roster(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_workspace_roster(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_week_result_snapshot(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pool_platform_week_result_snapshot(uuid) TO authenticated;

COMMIT;
