-- Pool Alerts: opt-in phone and computer notifications for the members of a pool. REVIEW-ONLY release candidate:
-- apply only with the owner's approval, as the database owner, after the Commissioner Workspace release (pool roles
-- decide who belongs to a pool). Nothing is sent until the owner records the environment and the VAPID public key and
-- turns sending on (docs/POOL_ALERTS.md).
--
-- What a member can be told, and nothing more: a week opened for picks, picks became visible (only after the
-- deadline), results were posted or corrected, the commissioner posted an announcement. A notification carries the
-- kind, the pool's name and slug, and the season and week; never a pick, a name, an entry, a score or the text of an
-- announcement (that is read in the app after signing in).
--
-- Who is told: the devices a signed-in member enrolled, for the pools that member belongs to right now. Membership is
-- checked when an alert is planned and again just before each device is contacted, so a removed participant, a
-- revoked staff role, an archived pool or tenant, or a banned account receives nothing more. A device belongs to the
-- account that last enrolled it: when someone else signs in on the same browser and enrolls, the previous account's
-- alerts stop reaching it.
--
-- The private schema is never exposed: browsers reach it only through the pool_platform_alerts_* RPCs below, each of
-- which raises auth_required before it reads or writes anything else (and never commissioner_required, which the pages
-- read as a lost workspace role); the sender reaches it only through functions
-- granted to the NOLOGIN role pool_platform_alerts_sender, which has no privilege on any table at all.
BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.pool_platform_workspace_staff') IS NULL
     OR to_regprocedure('public.pool_platform_workspace_role(uuid)') IS NULL
     OR to_regprocedure('public.pool_platform_workspace_text_ok(text)') IS NULL
     OR to_regclass('public.pool_platform_week_result_revisions') IS NULL THEN
    RAISE EXCEPTION 'pool_alerts_requires_commissioner_workspace';
  END IF;
  IF to_regnamespace('pool_platform_alerts') IS NOT NULL THEN RAISE EXCEPTION 'pool_alerts_already_applied'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anonymous') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    RAISE EXCEPTION 'pool_alerts_requires_data_api_roles';
  END IF;
END
$pre$;

CREATE SCHEMA pool_platform_alerts;
REVOKE ALL ON SCHEMA pool_platform_alerts FROM PUBLIC,anonymous,authenticated;

CREATE TABLE pool_platform_alerts.settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  environment text CHECK (environment IN ('production','staging','test')),
  vapid_public_key text CHECK (vapid_public_key ~ '^B[A-Za-z0-9_-]{86}$'),
  sending_enabled boolean NOT NULL DEFAULT false,
  max_devices_per_user integer NOT NULL DEFAULT 8 CHECK (max_devices_per_user BETWEEN 1 AND 50),
  max_announcements_per_pool_per_day integer NOT NULL DEFAULT 12 CHECK (max_announcements_per_pool_per_day BETWEEN 1 AND 200),
  max_notification_age_minutes integer NOT NULL DEFAULT 1440 CHECK (max_notification_age_minutes BETWEEN 10 AND 10080),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by text NOT NULL DEFAULT 'migration 20261127' CHECK (length(updated_by) <= 80)
);
INSERT INTO pool_platform_alerts.settings DEFAULT VALUES;

CREATE TABLE pool_platform_alerts.devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id text NOT NULL,
  endpoint text NOT NULL UNIQUE CHECK (length(endpoint) BETWEEN 20 AND 2048 AND endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]{1,63}\.notify\.windows\.com)/[^[:space:]?#]+$'),
  p256dh text NOT NULL CHECK (p256dh ~ '^B[A-Za-z0-9_-]{86}$'),
  auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{22}$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_success_at timestamptz,
  disabled_reason text CHECK (length(disabled_reason) <= 120)
);
CREATE INDEX devices_user ON pool_platform_alerts.devices (auth_user_id, status);

-- One row per member and pool once they change something; no row means every kind is on.
CREATE TABLE pool_platform_alerts.preferences (
  auth_user_id text NOT NULL,
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id) ON DELETE CASCADE,
  week_open boolean NOT NULL DEFAULT true,
  picks_visible boolean NOT NULL DEFAULT true,
  results boolean NOT NULL DEFAULT true,
  announcements boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (auth_user_id, pool_id)
);

CREATE TABLE pool_platform_alerts.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id) ON DELETE CASCADE,
  author_auth_user_id text NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 80),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  withdrawn_at timestamptz,
  withdrawn_by text
);
CREATE INDEX announcements_pool ON pool_platform_alerts.announcements (pool_id, created_at DESC);

CREATE TABLE pool_platform_alerts.events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pool_id uuid NOT NULL REFERENCES public.pool_platform_pools(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('week_open','picks_visible','results_final','results_corrected','announcement')),
  week_id uuid REFERENCES public.pool_platform_weeks(id) ON DELETE CASCADE,
  season integer CHECK (season BETWEEN 2020 AND 2100),
  week integer CHECK (week BETWEEN 1 AND 25),
  result_revision integer CHECK (result_revision >= 1),
  announcement_id uuid REFERENCES pool_platform_alerts.announcements(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'announcement') = (announcement_id IS NOT NULL)),
  CHECK ((kind = 'announcement') = (week_id IS NULL)),
  CHECK ((kind IN ('results_final','results_corrected')) = (result_revision IS NOT NULL))
);
CREATE UNIQUE INDEX events_week_once ON pool_platform_alerts.events (kind, week_id) WHERE kind IN ('week_open','picks_visible');
CREATE UNIQUE INDEX events_result_revision ON pool_platform_alerts.events (week_id, result_revision) WHERE result_revision IS NOT NULL;
CREATE UNIQUE INDEX events_announcement ON pool_platform_alerts.events (announcement_id) WHERE announcement_id IS NOT NULL;

CREATE TABLE pool_platform_alerts.cursor (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_event_id bigint NOT NULL CHECK (last_event_id >= 0),
  initialized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE pool_platform_alerts.deliveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id bigint NOT NULL REFERENCES pool_platform_alerts.events(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES pool_platform_alerts.devices(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','sending','retry','sent','failed','expired','cancelled','stale')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 20),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  last_status integer,
  last_error text CHECK (length(last_error) <= 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  UNIQUE (event_id, device_id)
);
CREATE INDEX deliveries_due ON pool_platform_alerts.deliveries (next_attempt_at) WHERE state IN ('pending','retry','sending');
CREATE INDEX deliveries_device ON pool_platform_alerts.deliveries (device_id, state);

CREATE TABLE pool_platform_alerts.runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trigger text NOT NULL CHECK (trigger IN ('dispatch','cron','owner')),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  outcome text CHECK (outcome IN ('ok','partial','paused','error')),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX runs_started ON pool_platform_alerts.runs (started_at DESC);

CREATE TABLE pool_platform_alerts.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL CHECK (length(actor) <= 80),
  action text NOT NULL CHECK (length(action) <= 60),
  pool_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Some Data API setups grant new tables to the browser roles by default; nothing here may be readable from a browser.
REVOKE ALL ON ALL TABLES IN SCHEMA pool_platform_alerts FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA pool_platform_alerts FROM PUBLIC,anonymous,authenticated;

-- ------------------------------------------------------------------------------------------------- internal helpers
-- A member of a pool right now: tenant staff, a pool role from the Commissioner Workspace, or the owner of an active or
-- eliminated entry in a season that is being set up or played; the pool and its tenant active; the account not banned.
CREATE FUNCTION pool_platform_alerts.is_member(p_pool_id uuid, p_user text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT p_user IS NOT NULL AND p_user <> ''
    AND EXISTS (SELECT 1 FROM neon_auth."user" u WHERE u.id::text = p_user AND NOT COALESCE(u.banned,false))
    AND EXISTS (
      SELECT 1 FROM public.pool_platform_pools p JOIN public.pool_platform_tenants t ON t.id = p.tenant_id
      WHERE p.id = p_pool_id AND p.status = 'active' AND t.status = 'active' AND (
        EXISTS (SELECT 1 FROM public.pool_platform_memberships m WHERE m.tenant_id = p.tenant_id AND m.auth_user_id = p_user
                  AND m.role IN ('owner','commissioner','co_commissioner'))
        OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff g WHERE g.pool_id = p.id AND g.auth_user_id = p_user
                  AND g.role IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.pool_platform_seasons s JOIN public.pool_platform_entries e ON e.season_id = s.id
                  WHERE s.pool_id = p.id AND s.status IN ('setup','active') AND e.owner_auth_user_id = p_user
                    AND e.status IN ('active','eliminated'))))
$$;

CREATE FUNCTION pool_platform_alerts.wants(p_user text, p_pool_id uuid, p_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT COALESCE((SELECT CASE p_kind WHEN 'week_open' THEN f.week_open WHEN 'picks_visible' THEN f.picks_visible
      WHEN 'results_final' THEN f.results WHEN 'results_corrected' THEN f.results WHEN 'announcement' THEN f.announcements END
    FROM pool_platform_alerts.preferences f WHERE f.auth_user_id = p_user AND f.pool_id = p_pool_id), true)
$$;

-- Announcement text: visible characters, line breaks allowed, no other control or direction-override character.
CREATE FUNCTION pool_platform_alerts.text_ok(p_text text, p_multiline boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT CASE WHEN p_multiline THEN public.pool_platform_workspace_text_ok(replace(p_text, chr(10), ' '))
              ELSE public.pool_platform_workspace_text_ok(p_text) END
$$;

-- The pools a signed-in member belongs to (for the alert settings page).
CREATE FUNCTION pool_platform_alerts.member_pools(p_user text)
RETURNS TABLE(pool_id uuid, slug text, display_name text, staff boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT p.id, p.slug, p.display_name,
    EXISTS (SELECT 1 FROM public.pool_platform_memberships m WHERE m.tenant_id = p.tenant_id AND m.auth_user_id = p_user
              AND m.role IN ('owner','commissioner','co_commissioner'))
      OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff g WHERE g.pool_id = p.id AND g.auth_user_id = p_user AND g.role IS NOT NULL)
  FROM public.pool_platform_pools p
  WHERE pool_platform_alerts.is_member(p.id, p_user)
  ORDER BY lower(p.display_name), p.id
  LIMIT 100
$$;

-- -------------------------------------------------------------------------------------------- capture (fails open)
CREATE FUNCTION pool_platform_alerts.capture_week()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
BEGIN
  BEGIN
    IF NEW.status = 'open' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
      INSERT INTO pool_platform_alerts.events (pool_id, kind, week_id, season, week)
      SELECT s.pool_id, 'week_open', NEW.id, s.season, NEW.week FROM public.pool_platform_seasons s WHERE s.id = NEW.season_id
      ON CONFLICT DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pool alerts did not record this week change (SQLSTATE %); the week itself is unaffected', SQLSTATE;
  END;
  RETURN NULL;
END
$$;
CREATE TRIGGER pool_platform_alerts_week_open AFTER INSERT OR UPDATE OF status ON public.pool_platform_weeks
  FOR EACH ROW EXECUTE FUNCTION pool_platform_alerts.capture_week();

CREATE FUNCTION pool_platform_alerts.capture_result()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
BEGIN
  BEGIN
    INSERT INTO pool_platform_alerts.events (pool_id, kind, week_id, season, week, result_revision)
    SELECT s.pool_id, CASE WHEN NEW.revision = 1 THEN 'results_final' ELSE 'results_corrected' END, w.id, s.season, w.week, NEW.revision
    FROM public.pool_platform_weeks w JOIN public.pool_platform_seasons s ON s.id = w.season_id WHERE w.id = NEW.week_id
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pool alerts did not record these results (SQLSTATE %); the results themselves are unaffected', SQLSTATE;
  END;
  RETURN NULL;
END
$$;
CREATE TRIGGER pool_platform_alerts_results AFTER INSERT ON public.pool_platform_week_result_revisions
  FOR EACH ROW EXECUTE FUNCTION pool_platform_alerts.capture_result();

-- ---------------------------------------------------------------------------------------------- browser RPCs
CREATE FUNCTION public.pool_platform_alerts_config()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_settings record;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  SELECT environment, vapid_public_key INTO v_settings FROM pool_platform_alerts.settings;
  RETURN jsonb_build_object('available', v_settings.environment IS NOT NULL AND v_settings.vapid_public_key IS NOT NULL,
    'vapidPublicKey', v_settings.vapid_public_key);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_register_device(p_endpoint text, p_p256dh text, p_auth text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_existing record; v_limit integer; v_count integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_endpoint IS NULL OR length(p_endpoint) NOT BETWEEN 20 AND 2048 OR p_endpoint !~
       '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]{1,63}\.notify\.windows\.com)/[^[:space:]?#]+$'
     OR p_p256dh IS NULL OR p_p256dh !~ '^B[A-Za-z0-9_-]{86}$' OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{22}$' THEN
    RAISE EXCEPTION 'invalid_push_subscription';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pool_platform_alerts.device:' || v_actor));
  SELECT id, auth_user_id INTO v_existing FROM pool_platform_alerts.devices WHERE endpoint = p_endpoint FOR UPDATE;
  IF FOUND AND v_existing.auth_user_id = v_actor THEN
    UPDATE pool_platform_alerts.devices SET p256dh = p_p256dh, auth = p_auth, status = 'active', disabled_reason = NULL,
      last_seen_at = clock_timestamp(), updated_at = clock_timestamp() WHERE id = v_existing.id;
    RETURN jsonb_build_object('enrolled', true);
  END IF;
  SELECT max_devices_per_user INTO v_limit FROM pool_platform_alerts.settings;
  SELECT count(*) INTO v_count FROM pool_platform_alerts.devices WHERE auth_user_id = v_actor AND status = 'active';
  IF v_count >= v_limit THEN RAISE EXCEPTION 'device_limit_reached'; END IF;
  IF v_existing.id IS NOT NULL THEN
    -- The same browser, now signed in as someone else: the previous account's alerts must stop reaching it.
    UPDATE pool_platform_alerts.deliveries SET state = 'cancelled', last_error = 'device-reassigned', lease_token = NULL,
      lease_until = NULL, updated_at = clock_timestamp() WHERE device_id = v_existing.id AND state IN ('pending','retry');
    UPDATE pool_platform_alerts.devices SET auth_user_id = v_actor, p256dh = p_p256dh, auth = p_auth, status = 'active',
      disabled_reason = NULL, created_at = clock_timestamp(), last_seen_at = clock_timestamp(), updated_at = clock_timestamp()
      WHERE id = v_existing.id;
    INSERT INTO pool_platform_alerts.audit_log (actor, action, detail) VALUES ('member', 'device-reassigned', jsonb_build_object('device', v_existing.id));
  ELSE
    INSERT INTO pool_platform_alerts.devices (auth_user_id, endpoint, p256dh, auth) VALUES (v_actor, p_endpoint, p_p256dh, p_auth);
  END IF;
  RETURN jsonb_build_object('enrolled', true);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_remove_device(p_endpoint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_removed integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  DELETE FROM pool_platform_alerts.devices WHERE endpoint = p_endpoint AND auth_user_id = v_actor;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN jsonb_build_object('removed', v_removed > 0);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_my_settings(p_endpoint text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  RETURN jsonb_build_object(
    'deviceEnrolled', EXISTS (SELECT 1 FROM pool_platform_alerts.devices d WHERE d.endpoint = p_endpoint
      AND d.auth_user_id = v_actor AND d.status = 'active'),
    'pools', COALESCE((SELECT jsonb_agg(jsonb_build_object('poolId', m.pool_id, 'slug', m.slug, 'name', m.display_name,
        'staff', m.staff, 'weekOpen', COALESCE(f.week_open, true), 'picksVisible', COALESCE(f.picks_visible, true),
        'results', COALESCE(f.results, true), 'announcements', COALESCE(f.announcements, true)) ORDER BY lower(m.display_name), m.pool_id)
      FROM pool_platform_alerts.member_pools(v_actor) m
      LEFT JOIN pool_platform_alerts.preferences f ON f.auth_user_id = v_actor AND f.pool_id = m.pool_id), '[]'::jsonb));
END
$$;

CREATE FUNCTION public.pool_platform_alerts_set_preferences(p_pool_id uuid, p_week_open boolean, p_picks_visible boolean,
  p_results boolean, p_announcements boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_row pool_platform_alerts.preferences;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  -- The same answer for a pool that does not exist and one the caller does not belong to.
  IF p_pool_id IS NULL OR NOT pool_platform_alerts.is_member(p_pool_id, v_actor) THEN RAISE EXCEPTION 'pool_not_found'; END IF;
  INSERT INTO pool_platform_alerts.preferences AS f (auth_user_id, pool_id, week_open, picks_visible, results, announcements)
  VALUES (v_actor, p_pool_id, COALESCE(p_week_open, true), COALESCE(p_picks_visible, true), COALESCE(p_results, true), COALESCE(p_announcements, true))
  ON CONFLICT (auth_user_id, pool_id) DO UPDATE SET week_open = COALESCE(p_week_open, f.week_open),
    picks_visible = COALESCE(p_picks_visible, f.picks_visible), results = COALESCE(p_results, f.results),
    announcements = COALESCE(p_announcements, f.announcements), updated_at = clock_timestamp()
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('poolId', v_row.pool_id, 'weekOpen', v_row.week_open, 'picksVisible', v_row.picks_visible,
    'results', v_row.results, 'announcements', v_row.announcements);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_post_announcement(p_pool_id uuid, p_title text, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_role text; v_limit integer; v_recent integer; v_id uuid; v_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  v_role := public.pool_platform_workspace_role(p_pool_id);
  IF v_role IS NULL OR v_role NOT IN ('owner','commissioner','co_commissioner') THEN RAISE EXCEPTION 'announcement_not_allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pool_platform_pools p WHERE p.id = p_pool_id AND p.status = 'active') THEN
    RAISE EXCEPTION 'pool_not_found';
  END IF;
  IF p_title IS NULL OR p_body IS NULL OR length(btrim(p_title)) NOT BETWEEN 3 AND 80 OR length(btrim(p_body)) NOT BETWEEN 1 AND 1000
     OR NOT pool_platform_alerts.text_ok(p_title, false) OR NOT pool_platform_alerts.text_ok(p_body, true) THEN
    RAISE EXCEPTION 'invalid_announcement';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pool_platform_alerts.announce:' || p_pool_id::text));
  SELECT max_announcements_per_pool_per_day INTO v_limit FROM pool_platform_alerts.settings;
  SELECT count(*) INTO v_recent FROM pool_platform_alerts.announcements
    WHERE pool_id = p_pool_id AND created_at > clock_timestamp() - interval '1 day';
  IF v_recent >= v_limit THEN RAISE EXCEPTION 'announcement_limit_reached'; END IF;
  INSERT INTO pool_platform_alerts.announcements (pool_id, author_auth_user_id, title, body)
    VALUES (p_pool_id, v_actor, btrim(p_title), btrim(p_body)) RETURNING id, created_at INTO v_id, v_at;
  INSERT INTO pool_platform_alerts.events (pool_id, kind, announcement_id, occurred_at) VALUES (p_pool_id, 'announcement', v_id, v_at);
  INSERT INTO pool_platform_alerts.audit_log (actor, action, pool_id, detail)
    VALUES ('commissioner', 'announcement-posted', p_pool_id, jsonb_build_object('announcement', v_id));
  RETURN jsonb_build_object('id', v_id, 'createdAt', v_at);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_withdraw_announcement(p_pool_id uuid, p_announcement_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_role text; v_done integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  v_role := public.pool_platform_workspace_role(p_pool_id);
  IF v_role IS NULL OR v_role NOT IN ('owner','commissioner','co_commissioner') THEN RAISE EXCEPTION 'announcement_not_allowed'; END IF;
  UPDATE pool_platform_alerts.announcements SET withdrawn_at = clock_timestamp(), withdrawn_by = v_actor
    WHERE id = p_announcement_id AND pool_id = p_pool_id AND withdrawn_at IS NULL;
  GET DIAGNOSTICS v_done = ROW_COUNT;
  IF v_done > 0 THEN
    UPDATE pool_platform_alerts.deliveries d SET state = 'cancelled', last_error = 'withdrawn', lease_token = NULL, lease_until = NULL,
      updated_at = clock_timestamp() FROM pool_platform_alerts.events e
      WHERE e.id = d.event_id AND e.announcement_id = p_announcement_id AND d.state IN ('pending','retry');
    INSERT INTO pool_platform_alerts.audit_log (actor, action, pool_id, detail)
      VALUES ('commissioner', 'announcement-withdrawn', p_pool_id, jsonb_build_object('announcement', p_announcement_id));
  END IF;
  RETURN jsonb_build_object('withdrawn', v_done > 0);
END
$$;

CREATE FUNCTION public.pool_platform_alerts_announcements(p_pool_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id();
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_pool_id IS NULL OR NOT pool_platform_alerts.is_member(p_pool_id, v_actor) THEN RAISE EXCEPTION 'pool_not_found'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'createdAt', a.created_at)
      ORDER BY a.created_at DESC, a.id)
    FROM (SELECT * FROM pool_platform_alerts.announcements WHERE pool_id = p_pool_id AND withdrawn_at IS NULL
          ORDER BY created_at DESC, id LIMIT 20) a), '[]'::jsonb);
END
$$;

REVOKE ALL ON FUNCTION public.pool_platform_alerts_config() FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_register_device(text,text,text) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_remove_device(text) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_my_settings(text) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_set_preferences(uuid,boolean,boolean,boolean,boolean) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_post_announcement(uuid,text,text) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_withdraw_announcement(uuid,uuid) FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON FUNCTION public.pool_platform_alerts_announcements(uuid) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_config() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_register_device(text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_remove_device(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_my_settings(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_set_preferences(uuid,boolean,boolean,boolean,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_post_announcement(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_withdraw_announcement(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_announcements(uuid) TO authenticated;

-- ---------------------------------------------------------------------------------------------- sender functions
-- The database must be the one the sender was configured for, reached as the sender role.
CREATE FUNCTION pool_platform_alerts.identity()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('role', session_user, 'environment', s.environment, 'vapidPublicKey', s.vapid_public_key,
    'sendingEnabled', s.sending_enabled,
    'privileged', (SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname = session_user))
  FROM pool_platform_alerts.settings s
$$;

-- Plan new events: record deadlines that passed (picks are visible from then on, never before), then turn every event
-- after the cursor into one delivery per enrolled device of each member who wants that kind. The first run only records
-- where history ends. Serialized by an advisory lock; idempotent (cursor + unique keys).
CREATE FUNCTION pool_platform_alerts.plan(p_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE
  v_age integer; v_cursor bigint; v_event record; v_last bigint; v_rows integer;
  v_deadlines integer := 0; v_events integer := 0; v_planned integer := 0; v_stale integer := 0; v_superseded integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('pool_platform_alerts.plan'));
  SELECT max_notification_age_minutes INTO v_age FROM pool_platform_alerts.settings;
  INSERT INTO pool_platform_alerts.events (pool_id, kind, week_id, season, week, occurred_at)
  SELECT s.pool_id, 'picks_visible', w.id, s.season, w.week, w.deadline_at
  FROM public.pool_platform_weeks w JOIN public.pool_platform_seasons s ON s.id = w.season_id
  WHERE w.status IN ('open','locked','final') AND s.status IN ('setup','active')
    AND w.deadline_at <= clock_timestamp() AND w.deadline_at > clock_timestamp() - make_interval(mins => v_age)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_deadlines = ROW_COUNT;

  SELECT last_event_id INTO v_cursor FROM pool_platform_alerts.cursor;
  IF NOT FOUND THEN
    INSERT INTO pool_platform_alerts.cursor (last_event_id) SELECT COALESCE(max(id), 0) FROM pool_platform_alerts.events;
    INSERT INTO pool_platform_alerts.audit_log (actor, action) VALUES ('sender', 'baseline');
    RETURN jsonb_build_object('baseline', true, 'deadlines', v_deadlines);
  END IF;

  FOR v_event IN SELECT * FROM pool_platform_alerts.events WHERE id > v_cursor ORDER BY id LIMIT p_limit LOOP
    v_events := v_events + 1;
    v_last := v_event.id;
    IF v_event.result_revision IS NOT NULL THEN
      -- Newer results replace an older revision's alert that has not gone out yet.
      UPDATE pool_platform_alerts.deliveries d SET state = 'cancelled', last_error = 'superseded', lease_token = NULL,
        lease_until = NULL, updated_at = clock_timestamp()
        FROM pool_platform_alerts.events e
        WHERE e.id = d.event_id AND e.week_id = v_event.week_id AND e.result_revision < v_event.result_revision
          AND d.state IN ('pending','retry');
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_superseded := v_superseded + v_rows;
    END IF;
    IF v_event.occurred_at < clock_timestamp() - make_interval(mins => v_age) THEN
      v_stale := v_stale + 1;
      CONTINUE;
    END IF;
    INSERT INTO pool_platform_alerts.deliveries (event_id, device_id, auth_user_id)
    SELECT v_event.id, d.id, d.auth_user_id FROM pool_platform_alerts.devices d
    WHERE d.status = 'active' AND d.created_at <= v_event.occurred_at
      AND pool_platform_alerts.is_member(v_event.pool_id, d.auth_user_id)
      AND pool_platform_alerts.wants(d.auth_user_id, v_event.pool_id, v_event.kind)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_planned := v_planned + v_rows;
  END LOOP;
  IF v_last IS NOT NULL THEN
    UPDATE pool_platform_alerts.cursor SET last_event_id = v_last, updated_at = clock_timestamp();
  END IF;
  RETURN jsonb_build_object('baseline', false, 'deadlines', v_deadlines, 'events', v_events, 'deliveries', v_planned,
    'stale', v_stale, 'superseded', v_superseded, 'more', v_events = p_limit);
END
$$;

-- Claim due deliveries. Just before handing one out, everything is checked again: the device still belongs to the
-- member it was planned for, the member still belongs to the pool and still wants this kind, an announcement was not
-- withdrawn, the alert is not too old. What fails a check is closed here and never sent.
CREATE FUNCTION pool_platform_alerts.lease(p_limit integer DEFAULT 50, p_lease_seconds integer DEFAULT 120)
RETURNS TABLE(delivery_id bigint, lease_token uuid, attempt integer, endpoint text, p256dh text, auth text, payload jsonb,
  topic text, urgency text, ttl integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_token uuid := gen_random_uuid(); v_age integer; v_enabled boolean; r record; v_close text; v_state text;
BEGIN
  SELECT s.sending_enabled, s.max_notification_age_minutes INTO v_enabled, v_age FROM pool_platform_alerts.settings s;
  IF NOT v_enabled THEN RETURN; END IF;
  FOR r IN
    SELECT d.id, d.auth_user_id AS planned_user, d.attempts, e.kind, e.pool_id, e.season, e.week, e.result_revision,
      e.announcement_id, e.week_id, e.occurred_at, v.endpoint AS v_endpoint, v.p256dh AS v_p256dh, v.auth AS v_auth,
      v.status AS device_status, v.auth_user_id AS device_user, p.slug AS pool_slug, p.display_name AS pool_name
    FROM pool_platform_alerts.deliveries d
    JOIN pool_platform_alerts.events e ON e.id = d.event_id
    JOIN pool_platform_alerts.devices v ON v.id = d.device_id
    JOIN public.pool_platform_pools p ON p.id = e.pool_id
    WHERE d.next_attempt_at <= clock_timestamp()
      AND (d.state IN ('pending','retry') OR (d.state = 'sending' AND d.lease_until < clock_timestamp()))
    ORDER BY d.next_attempt_at, d.id
    LIMIT GREATEST(1, LEAST(p_limit, 200))
    FOR UPDATE OF d SKIP LOCKED
  LOOP
    v_close := NULL; v_state := 'cancelled';
    IF r.device_status <> 'active' OR r.device_user <> r.planned_user THEN v_close := 'device-changed';
    ELSIF NOT pool_platform_alerts.is_member(r.pool_id, r.planned_user) THEN v_close := 'not-a-member';
    ELSIF NOT pool_platform_alerts.wants(r.planned_user, r.pool_id, r.kind) THEN v_close := 'preference-off';
    ELSIF r.kind = 'announcement' AND EXISTS (SELECT 1 FROM pool_platform_alerts.announcements a
        WHERE a.id = r.announcement_id AND a.withdrawn_at IS NOT NULL) THEN v_close := 'withdrawn';
    ELSIF r.result_revision IS NOT NULL AND EXISTS (SELECT 1 FROM pool_platform_alerts.events n
        WHERE n.week_id = r.week_id AND n.result_revision > r.result_revision) THEN v_close := 'superseded';
    ELSIF r.occurred_at < clock_timestamp() - make_interval(mins => v_age) THEN v_close := 'too-old'; v_state := 'stale';
    END IF;
    IF v_close IS NOT NULL THEN
      UPDATE pool_platform_alerts.deliveries SET state = v_state, last_error = v_close, lease_token = NULL, lease_until = NULL,
        updated_at = clock_timestamp() WHERE id = r.id;
      CONTINUE;
    END IF;
    UPDATE pool_platform_alerts.deliveries SET state = 'sending', lease_token = v_token, attempts = attempts + 1,
      lease_until = clock_timestamp() + make_interval(secs => GREATEST(30, LEAST(p_lease_seconds, 600))), updated_at = clock_timestamp()
      WHERE id = r.id;
    delivery_id := r.id; lease_token := v_token; attempt := r.attempts + 1; endpoint := r.v_endpoint; p256dh := r.v_p256dh; auth := r.v_auth;
    payload := jsonb_strip_nulls(jsonb_build_object('v', 1, 'kind', r.kind, 'pool', r.pool_slug, 'name', left(r.pool_name, 40),
      'season', r.season, 'week', r.week, 'revision', r.result_revision));
    topic := left(encode(sha256(convert_to(r.pool_id::text || ':' || r.kind || ':' || COALESCE(r.week_id::text, r.announcement_id::text), 'UTF8')), 'hex'), 32);
    urgency := CASE WHEN r.kind IN ('week_open','announcement') THEN 'high' ELSE 'normal' END;
    ttl := GREATEST(60, LEAST(86400, (v_age * 60 - EXTRACT(EPOCH FROM clock_timestamp() - r.occurred_at))::integer));
    RETURN NEXT;
  END LOOP;
END
$$;

-- Record what a push service answered, only while this sender still holds the lease.
CREATE FUNCTION pool_platform_alerts.complete(p_delivery_id bigint, p_lease_token uuid, p_outcome text, p_status integer,
  p_error text, p_retry_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_device uuid;
BEGIN
  IF p_outcome NOT IN ('sent','retry','failed','expired') THEN RAISE EXCEPTION 'invalid_outcome'; END IF;
  UPDATE pool_platform_alerts.deliveries SET state = p_outcome, last_status = p_status, last_error = left(p_error, 200),
    next_attempt_at = CASE WHEN p_outcome = 'retry' THEN COALESCE(p_retry_at, clock_timestamp() + interval '1 minute') ELSE next_attempt_at END,
    lease_token = NULL, lease_until = NULL, updated_at = clock_timestamp(),
    sent_at = CASE WHEN p_outcome = 'sent' THEN clock_timestamp() ELSE sent_at END
    WHERE id = p_delivery_id AND lease_token = p_lease_token AND state = 'sending'
    RETURNING device_id INTO v_device;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_outcome = 'sent' THEN
    UPDATE pool_platform_alerts.devices SET last_success_at = clock_timestamp() WHERE id = v_device;
  ELSIF p_outcome = 'expired' THEN
    UPDATE pool_platform_alerts.devices SET status = 'expired', disabled_reason = left(p_error, 120), updated_at = clock_timestamp()
      WHERE id = v_device;
    UPDATE pool_platform_alerts.deliveries SET state = 'cancelled', last_error = 'device-expired', updated_at = clock_timestamp()
      WHERE device_id = v_device AND state IN ('pending','retry');
  END IF;
  RETURN true;
END
$$;

CREATE FUNCTION pool_platform_alerts.start_run(p_trigger text)
RETURNS bigint LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  INSERT INTO pool_platform_alerts.runs (trigger) VALUES (p_trigger) RETURNING id
$$;

CREATE FUNCTION pool_platform_alerts.finish_run(p_run bigint, p_outcome text, p_summary jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  UPDATE pool_platform_alerts.runs SET finished_at = clock_timestamp(), outcome = p_outcome, summary = COALESCE(p_summary, '{}'::jsonb)
  WHERE id = p_run
$$;

-- Old records are removed; what is still useful (announcements, enrolled devices) is kept.
CREATE FUNCTION pool_platform_alerts.housekeeping()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_deliveries integer; v_runs integer; v_devices integer; v_events integer;
BEGIN
  DELETE FROM pool_platform_alerts.deliveries WHERE updated_at < clock_timestamp() - interval '60 days'
    AND state NOT IN ('pending','retry','sending');
  GET DIAGNOSTICS v_deliveries = ROW_COUNT;
  DELETE FROM pool_platform_alerts.runs WHERE started_at < clock_timestamp() - interval '90 days';
  GET DIAGNOSTICS v_runs = ROW_COUNT;
  DELETE FROM pool_platform_alerts.devices WHERE status = 'expired' AND updated_at < clock_timestamp() - interval '30 days';
  GET DIAGNOSTICS v_devices = ROW_COUNT;
  DELETE FROM pool_platform_alerts.events e WHERE e.occurred_at < clock_timestamp() - interval '180 days'
    AND e.id <= (SELECT last_event_id FROM pool_platform_alerts.cursor)
    AND NOT EXISTS (SELECT 1 FROM pool_platform_alerts.deliveries d WHERE d.event_id = e.id);
  GET DIAGNOSTICS v_events = ROW_COUNT;
  RETURN jsonb_build_object('deliveries', v_deliveries, 'runs', v_runs, 'devices', v_devices, 'events', v_events);
END
$$;

-- May this signed-in account ask for an immediate cycle? Anyone who runs a pool (tenant staff or a pool role).
CREATE FUNCTION pool_platform_alerts.is_dispatcher(p_user text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
  SELECT p_user IS NOT NULL
    AND EXISTS (SELECT 1 FROM neon_auth."user" u WHERE u.id::text = p_user AND NOT COALESCE(u.banned,false))
    AND (EXISTS (SELECT 1 FROM public.pool_platform_memberships m JOIN public.pool_platform_tenants t ON t.id = m.tenant_id
                 WHERE m.auth_user_id = p_user AND t.status = 'active' AND m.role IN ('owner','commissioner','co_commissioner'))
      OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff g JOIN public.pool_platform_pools p ON p.id = g.pool_id
                 WHERE g.auth_user_id = p_user AND g.role IN ('scorekeeper','assistant') AND p.status = 'active'))
$$;

-- Owner diagnostics: counts and states only; never an endpoint, an account or a pool's content.
CREATE FUNCTION pool_platform_alerts.status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'environment', s.environment, 'sendingEnabled', s.sending_enabled, 'keyRecorded', s.vapid_public_key IS NOT NULL,
    'devices', (SELECT COALESCE(jsonb_object_agg(status, n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM pool_platform_alerts.devices GROUP BY status) x),
    'deliveries7d', (SELECT COALESCE(jsonb_object_agg(state, n), '{}'::jsonb) FROM (SELECT state, count(*) AS n FROM pool_platform_alerts.deliveries
        WHERE created_at > clock_timestamp() - interval '7 days' GROUP BY state) x),
    'problems7d', (SELECT COALESCE(jsonb_object_agg(last_error, n), '{}'::jsonb) FROM (SELECT last_error, count(*) AS n FROM pool_platform_alerts.deliveries
        WHERE updated_at > clock_timestamp() - interval '7 days' AND state IN ('failed','expired','retry','stale') AND last_error IS NOT NULL GROUP BY last_error) x),
    'oldestWaiting', (SELECT min(next_attempt_at) FROM pool_platform_alerts.deliveries WHERE state IN ('pending','retry')),
    'events7d', (SELECT COALESCE(jsonb_object_agg(kind, n), '{}'::jsonb) FROM (SELECT kind, count(*) AS n FROM pool_platform_alerts.events
        WHERE occurred_at > clock_timestamp() - interval '7 days' GROUP BY kind) x),
    'cursor', (SELECT last_event_id FROM pool_platform_alerts.cursor),
    'lastRuns', (SELECT COALESCE(jsonb_agg(jsonb_build_object('trigger', trigger, 'startedAt', started_at, 'outcome', outcome) ORDER BY started_at DESC), '[]'::jsonb)
        FROM (SELECT * FROM pool_platform_alerts.runs ORDER BY started_at DESC LIMIT 5) r))
  FROM pool_platform_alerts.settings s
$$;

CREATE FUNCTION pool_platform_alerts.set_sending(p_enabled boolean, p_actor text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  INSERT INTO pool_platform_alerts.audit_log (actor, action) VALUES (left(COALESCE(p_actor, 'owner'), 80), CASE WHEN p_enabled THEN 'resume-sending' ELSE 'pause-sending' END);
  UPDATE pool_platform_alerts.settings SET sending_enabled = p_enabled, updated_at = clock_timestamp(),
    updated_by = left(COALESCE(p_actor, 'owner'), 80) RETURNING jsonb_build_object('sendingEnabled', sending_enabled);
$$;

-- Failed deliveries of alerts still current are tried again (counts reset).
CREATE FUNCTION pool_platform_alerts.retry_failed()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_age integer; v_rows integer;
BEGIN
  SELECT max_notification_age_minutes INTO v_age FROM pool_platform_alerts.settings;
  UPDATE pool_platform_alerts.deliveries d SET state = 'retry', attempts = 0, next_attempt_at = clock_timestamp(), updated_at = clock_timestamp()
    FROM pool_platform_alerts.events e
    WHERE e.id = d.event_id AND d.state = 'failed' AND e.occurred_at > clock_timestamp() - make_interval(mins => v_age);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  INSERT INTO pool_platform_alerts.audit_log (actor, action, detail) VALUES ('owner', 'retry-failed', jsonb_build_object('deliveries', v_rows));
  RETURN v_rows;
END
$$;

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender') THEN
    CREATE ROLE pool_platform_alerts_sender NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
      CONNECTION LIMIT 6;
  END IF;
END
$role$;
-- Whatever existed before, the sender starts unable to log in: the owner gives it a password at deployment.
ALTER ROLE pool_platform_alerts_sender NOLOGIN CONNECTION LIMIT 6;
ALTER ROLE pool_platform_alerts_sender SET statement_timeout = '15s';
ALTER ROLE pool_platform_alerts_sender SET lock_timeout = '5s';
ALTER ROLE pool_platform_alerts_sender SET idle_in_transaction_session_timeout = '30s';

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA pool_platform_alerts FROM PUBLIC,anonymous,authenticated;
GRANT USAGE ON SCHEMA pool_platform_alerts TO pool_platform_alerts_sender;
GRANT EXECUTE ON FUNCTION pool_platform_alerts.identity(), pool_platform_alerts.plan(integer),
  pool_platform_alerts.lease(integer,integer), pool_platform_alerts.complete(bigint,uuid,text,integer,text,timestamptz),
  pool_platform_alerts.start_run(text), pool_platform_alerts.finish_run(bigint,text,jsonb), pool_platform_alerts.housekeeping(),
  pool_platform_alerts.is_dispatcher(text), pool_platform_alerts.status(), pool_platform_alerts.set_sending(boolean,text),
  pool_platform_alerts.retry_failed()
  TO pool_platform_alerts_sender;

COMMIT;
