-- Pool Alerts device checks (REVIEW-ONLY release candidate; owner approval, after 20261128_pool_alerts_device_tests.sql):
-- owner-run check alerts to ONE device that asked to be checked, the same four scenarios and the same owner routes as
-- the Personal Pool (nfl-pool migration 007), so the Maintenance Center runs one acceptance procedure for both apps.
-- Nothing here changes who is told what about a pool: group sending, planning and every member's alerts are untouched.
--
--  * check_requests: a signed-in member asks, from their own enrolled device, to be listed for the owner's checks for
--    24 hours ("Ask for a device check" on the participant card). The device's own browser reports its platform
--    (android, ios or desktop); no user agent, model or version is stored. The card shows the device's code (XXXX-XXXX).
--  * checks: an owner-run check alert to that device: 'test' (names nothing, like a member's test), 'release' (the
--    results notification of a pool that member belongs to and wants results from), 'repeat' (exactly the release
--    notification again: it must replace the first on the device, not add a second) and 'correction' (the corrected-
--    results notification). The payload is built here, as the planner builds every alert, from what that member may see:
--    the kind, the pool's slug and name, season, week, revision. Each carries a one-time value only that device can
--    decrypt (only its SHA-256 is stored); the device sends it back when it shows the alert (and whether it had already
--    seen an identical one) and when it is tapped: proof of delivery to the physical device, distinct from a push
--    service merely accepting the request. The owner's verdict is recorded beside it.
--
-- Checks work while group sending is paused (settings.sending_enabled), like a member's test; the sender's deployment
-- switch still applies. The sender role keeps no table privilege: it gets EXECUTE on the six new check functions only.
-- Removing a device (alerts turned off, account signed out, device expired) removes its requests and checks.
BEGIN;

DO $pre$
BEGIN
  IF to_regclass('pool_platform_alerts.tests') IS NULL OR to_regprocedure('pool_platform_alerts.lease_test(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'pool_alerts_device_checks_requires_20261128';
  END IF;
  IF to_regclass('pool_platform_alerts.checks') IS NOT NULL THEN RAISE EXCEPTION 'pool_alerts_device_checks_already_applied'; END IF;
END
$pre$;

CREATE TABLE pool_platform_alerts.check_requests (
  device_id uuid PRIMARY KEY REFERENCES pool_platform_alerts.devices(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','ios','desktop')),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE pool_platform_alerts.checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES pool_platform_alerts.devices(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','ios','desktop')),
  push_service text NOT NULL CHECK (push_service IN ('fcm','apple','mozilla','wns')),
  ack_sha256 text NOT NULL UNIQUE CHECK (ack_sha256 ~ '^[0-9a-f]{64}$'),
  scenario text NOT NULL CHECK (scenario IN ('test','release','repeat','correction')),
  kind text NOT NULL CHECK (kind IN ('test','results_final','results_corrected')),
  pool_id uuid REFERENCES public.pool_platform_pools(id) ON DELETE CASCADE,
  season integer CHECK (season BETWEEN 2020 AND 2100),
  week integer CHECK (week BETWEEN 1 AND 25),
  revision integer CHECK (revision >= 1),
  CHECK ((scenario = 'test') = (kind = 'test')),
  CHECK ((scenario = 'test') = (pool_id IS NULL)),
  CHECK ((scenario = 'correction') = (kind = 'results_corrected')),
  state text NOT NULL DEFAULT 'sending' CHECK (state IN ('sending','sent','failed','expired')),
  lease_token uuid,
  last_status integer,
  last_error text CHECK (length(last_error) <= 200),
  requested_by text NOT NULL CHECK (length(requested_by) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  received_at timestamptz,
  received_repeat boolean,
  opened_at timestamptz,
  owner_result text CHECK (owner_result IN ('pass','fail')),
  owner_note text CHECK (length(owner_note) <= 200),
  confirmed_at timestamptz
);
CREATE INDEX checks_recent ON pool_platform_alerts.checks (created_at DESC);
CREATE INDEX checks_device ON pool_platform_alerts.checks (device_id, created_at DESC);
REVOKE ALL ON TABLE pool_platform_alerts.check_requests, pool_platform_alerts.checks FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON SEQUENCE pool_platform_alerts.checks_id_seq FROM PUBLIC,anonymous,authenticated;

-- A device's short code: the first 8 base32 characters of SHA-256 of its id, as XXXX-XXXX (the Personal Pool's rule,
-- nfl-pool/push/core.mjs deviceCodeFromDigest), so the owner can tell phones apart without ever seeing an id.
CREATE FUNCTION pool_platform_alerts.device_code(p_id uuid)
RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT substr(c, 1, 4) || '-' || substr(c, 5, 4) FROM (
    SELECT string_agg(substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ((n.v >> (35 - 5 * i)) & 31)::integer + 1, 1), '' ORDER BY i) AS c
    FROM (SELECT ('x' || left(encode(sha256(convert_to(p_id::text, 'UTF8')), 'hex'), 10))::bit(40)::bigint AS v) n,
      generate_series(0, 7) AS i) x
$$;

-- Which push service an endpoint belongs to (the four the devices table allows).
CREATE FUNCTION pool_platform_alerts.push_service(p_endpoint text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT CASE WHEN p_endpoint ~ '^https://fcm\.googleapis\.com/' THEN 'fcm'
              WHEN p_endpoint ~ '^https://web\.push\.apple\.com/' THEN 'apple'
              WHEN p_endpoint ~ '^https://updates\.push\.services\.mozilla\.com/' THEN 'mozilla'
              WHEN p_endpoint ~ '^https://[a-z0-9-]{1,63}\.notify\.windows\.com/' THEN 'wns' END
$$;

-- ------------------------------------------------------------------------------------------------ browser RPC
-- A signed-in member lists their OWN active device at p_endpoint for the owner's checks for 24 hours. Asking again
-- renews the 24 hours and the platform. Answers the device's code. Raises auth_required before anything else, then
-- no_pool_for_check for an account that belongs to no pool (a check of release, repeat or correction needs one, so such a
-- device could never pass, and it must not crowd the owner's list).
CREATE FUNCTION public.pool_platform_alerts_request_check(p_endpoint text, p_platform text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
DECLARE v_actor text := public.pool_platform_current_user_id(); v_device uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_platform IS NULL OR p_platform NOT IN ('android','ios','desktop') THEN RAISE EXCEPTION 'invalid_platform'; END IF;
  SELECT d.id INTO v_device FROM pool_platform_alerts.devices d
    WHERE d.endpoint = p_endpoint AND d.auth_user_id = v_actor AND d.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'device_not_enrolled'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pool_platform_alerts.member_pools(v_actor)) THEN RAISE EXCEPTION 'no_pool_for_check'; END IF;
  INSERT INTO pool_platform_alerts.check_requests (device_id, auth_user_id, platform) VALUES (v_device, v_actor, p_platform)
  ON CONFLICT (device_id) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id, platform = EXCLUDED.platform, requested_at = clock_timestamp();
  UPDATE pool_platform_alerts.devices SET last_seen_at = clock_timestamp() WHERE id = v_device;
  RETURN jsonb_build_object('requested', true, 'code', pool_platform_alerts.device_code(v_device), 'listedForHours', 24);
END
$$;

-- ------------------------------------------------------------------------------------------------ sender functions
-- The devices that asked within 24 hours, still active and still the asking account's: code, platform, push service
-- and times; at most the 3 newest per account and the 50 newest in all, so a few accounts cannot crowd out the owner's
-- phones. The id addresses a check: the Maintenance Center's server uses it, its page shows only the code.
CREATE FUNCTION pool_platform_alerts.check_candidates()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'code', pool_platform_alerts.device_code(x.id), 'platform', x.platform,
      'pushService', pool_platform_alerts.push_service(x.endpoint), 'status', x.status, 'enrolledAt', x.created_at,
      'lastSeenAt', x.last_seen_at, 'checkRequestedAt', x.requested_at, 'lastSuccessAt', x.last_success_at) ORDER BY x.requested_at DESC), '[]'::jsonb)
  FROM (SELECT y.* FROM (SELECT d.id, d.endpoint, d.status, d.created_at, d.last_seen_at, d.last_success_at, r.platform, r.requested_at,
        row_number() OVER (PARTITION BY r.auth_user_id ORDER BY r.requested_at DESC, d.id) AS per_account
      FROM pool_platform_alerts.check_requests r JOIN pool_platform_alerts.devices d ON d.id = r.device_id AND d.auth_user_id = r.auth_user_id
      WHERE r.requested_at > clock_timestamp() - interval '24 hours' AND d.status = 'active'
        AND EXISTS (SELECT 1 FROM neon_auth."user" u WHERE u.id::text = d.auth_user_id AND NOT COALESCE(u.banned,false))) y
    WHERE y.per_account <= 3
    ORDER BY y.requested_at DESC LIMIT 50) x
$$;

-- Hands the sender exactly one check alert for a device that asked within 24 hours, with the payload to send (the
-- sender adds the one-time value), or refuses: device_not_enrolled, check_rate_limited (two less than 2 seconds apart,
-- or more than 60 a day, per device; the Maintenance Center spaces its requests 2.5 seconds apart), no_pool_for_check (release, repeat and correction need a pool the device's member
-- belongs to and wants results from). The pool is the member's pool with the newest results, else the newest event,
-- else the first by name; repeat sends exactly what the device's latest release check sent.
CREATE FUNCTION pool_platform_alerts.lease_check(p_device_id uuid, p_scenario text, p_ack_sha256 text, p_actor text)
RETURNS TABLE(check_id bigint, lease_token uuid, endpoint text, p256dh text, auth text, payload jsonb)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_device record; v_settings record; v_token uuid := gen_random_uuid(); v_id bigint;
  v_pool_id uuid; v_slug text; v_name text; v_kind text; v_season integer; v_week integer; v_revision integer;
BEGIN
  IF p_device_id IS NULL OR p_scenario IS NULL OR p_scenario NOT IN ('test','release','repeat','correction')
     OR p_ack_sha256 IS NULL OR p_ack_sha256 !~ '^[0-9a-f]{64}$' OR p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'invalid_check_request';
  END IF;
  SELECT s.environment, s.vapid_public_key INTO v_settings FROM pool_platform_alerts.settings s;
  IF v_settings.environment IS NULL OR v_settings.vapid_public_key IS NULL THEN RAISE EXCEPTION 'alerts_not_configured'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pool_platform_alerts.check:' || p_device_id::text));
  SELECT d.id, d.endpoint, d.p256dh, d.auth, d.auth_user_id, r.platform INTO v_device
    FROM pool_platform_alerts.check_requests r JOIN pool_platform_alerts.devices d ON d.id = r.device_id AND d.auth_user_id = r.auth_user_id
    WHERE r.device_id = p_device_id AND r.requested_at > clock_timestamp() - interval '24 hours' AND d.status = 'active'
      AND EXISTS (SELECT 1 FROM neon_auth."user" u WHERE u.id::text = d.auth_user_id AND NOT COALESCE(u.banned,false));
  IF NOT FOUND THEN RAISE EXCEPTION 'device_not_enrolled'; END IF;
  IF EXISTS (SELECT 1 FROM pool_platform_alerts.checks c WHERE c.device_id = v_device.id AND c.created_at > clock_timestamp() - interval '2 seconds')
     OR (SELECT count(*) FROM pool_platform_alerts.checks c WHERE c.device_id = v_device.id AND c.created_at > clock_timestamp() - interval '1 day') >= 60 THEN
    RAISE EXCEPTION 'check_rate_limited';
  END IF;
  -- Old records go here rather than in housekeeping(), which this release leaves exactly as 20261128 defined it.
  DELETE FROM pool_platform_alerts.checks c WHERE c.created_at < clock_timestamp() - interval '30 days';
  DELETE FROM pool_platform_alerts.check_requests r WHERE r.requested_at < clock_timestamp() - interval '30 days';

  IF p_scenario = 'test' THEN
    v_kind := 'test';
  ELSE
    v_kind := CASE p_scenario WHEN 'correction' THEN 'results_corrected' ELSE 'results_final' END;
    IF p_scenario = 'repeat' THEN
      SELECT c.pool_id, c.season, c.week, c.revision INTO v_pool_id, v_season, v_week, v_revision FROM pool_platform_alerts.checks c
        WHERE c.device_id = v_device.id AND c.scenario = 'release' AND c.created_at > clock_timestamp() - interval '2 days'
          AND pool_platform_alerts.is_member(c.pool_id, v_device.auth_user_id)
          AND pool_platform_alerts.wants(v_device.auth_user_id, c.pool_id, 'results_final')
        ORDER BY c.created_at DESC LIMIT 1;
    END IF;
    IF v_pool_id IS NOT NULL THEN
      SELECT p.slug, p.display_name INTO v_slug, v_name FROM public.pool_platform_pools p WHERE p.id = v_pool_id;
    ELSE
      SELECT m.pool_id, m.slug, m.display_name INTO v_pool_id, v_slug, v_name
        FROM pool_platform_alerts.member_pools(v_device.auth_user_id) m
        WHERE pool_platform_alerts.wants(v_device.auth_user_id, m.pool_id, 'results_final')
        ORDER BY (SELECT max(e.id) FROM pool_platform_alerts.events e WHERE e.pool_id = m.pool_id AND e.result_revision IS NOT NULL) DESC NULLS LAST,
          (SELECT max(e.id) FROM pool_platform_alerts.events e WHERE e.pool_id = m.pool_id) DESC NULLS LAST, lower(m.display_name), m.pool_id
        LIMIT 1;
      IF v_pool_id IS NULL THEN RAISE EXCEPTION 'no_pool_for_check'; END IF;
      SELECT e.season, e.week, e.result_revision INTO v_season, v_week, v_revision FROM pool_platform_alerts.events e
        WHERE e.pool_id = v_pool_id AND e.week IS NOT NULL ORDER BY (e.result_revision IS NOT NULL) DESC, e.id DESC LIMIT 1;
      v_revision := COALESCE(v_revision, 1);
    END IF;
  END IF;

  INSERT INTO pool_platform_alerts.checks (device_id, auth_user_id, platform, push_service, ack_sha256, scenario, kind, pool_id,
      season, week, revision, lease_token, requested_by)
    VALUES (v_device.id, v_device.auth_user_id, v_device.platform, pool_platform_alerts.push_service(v_device.endpoint), p_ack_sha256,
      p_scenario, v_kind, v_pool_id, v_season, v_week, v_revision, v_token, p_actor)
    RETURNING id INTO v_id;
  INSERT INTO pool_platform_alerts.audit_log (actor, action, detail)
    VALUES (left(p_actor, 40), 'device-check', jsonb_build_object('check', v_id, 'scenario', p_scenario));
  check_id := v_id; lease_token := v_token; endpoint := v_device.endpoint; p256dh := v_device.p256dh; auth := v_device.auth;
  payload := CASE WHEN p_scenario = 'test' THEN jsonb_build_object('v', 1, 'kind', 'test')
    ELSE jsonb_strip_nulls(jsonb_build_object('v', 1, 'kind', v_kind, 'pool', v_slug, 'name', left(v_name, 40),
      'season', v_season, 'week', v_week, 'revision', v_revision)) END;
  RETURN NEXT;
END
$$;

-- Records what the push service answered for a check, only with the lease that handed it out. A device the push service
-- says is gone is expired exactly as for any other alert.
CREATE FUNCTION pool_platform_alerts.complete_check(p_check_id bigint, p_lease_token uuid, p_outcome text, p_status integer, p_error text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_device uuid;
BEGIN
  IF p_outcome NOT IN ('sent','failed','expired') THEN RAISE EXCEPTION 'invalid_outcome'; END IF;
  UPDATE pool_platform_alerts.checks SET state = p_outcome, last_status = p_status, last_error = left(p_error, 200), lease_token = NULL,
    sent_at = CASE WHEN p_outcome = 'sent' THEN clock_timestamp() ELSE sent_at END
    WHERE id = p_check_id AND lease_token = p_lease_token AND state = 'sending'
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

-- A device's receipt of a check: 'received' when its service worker showed it (p_repeat: it had already shown an
-- identical alert), 'opened' when it was tapped. Only for a check sent within the last day; anything else is ignored
-- (false), and the answer names nothing.
CREATE FUNCTION pool_platform_alerts.ack_check(p_ack_sha256 text, p_event text, p_repeat boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_rows integer;
BEGIN
  IF p_ack_sha256 IS NULL OR p_ack_sha256 !~ '^[0-9a-f]{64}$' OR p_event NOT IN ('received','opened') THEN RETURN false; END IF;
  UPDATE pool_platform_alerts.checks SET received_at = COALESCE(received_at, clock_timestamp()),
    received_repeat = CASE WHEN p_event = 'received' AND received_at IS NULL THEN COALESCE(p_repeat, false) ELSE received_repeat END,
    opened_at = CASE WHEN p_event = 'opened' THEN COALESCE(opened_at, clock_timestamp()) ELSE opened_at END
    WHERE ack_sha256 = p_ack_sha256 AND state = 'sent' AND created_at > clock_timestamp() - interval '1 day';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END
$$;

-- The owner's list: checks of the last 48 hours with the push service's answer, the device's receipts and the verdict.
-- Codes, platforms, scenarios, weeks and times only; never an endpoint, an account, a pool or any text.
CREATE FUNCTION pool_platform_alerts.recent_checks()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'code', pool_platform_alerts.device_code(c.device_id), 'platform', c.platform,
      'pushService', c.push_service, 'scenario', c.scenario, 'season', c.season, 'week', c.week, 'revision', c.revision, 'state', c.state,
      'last_status', c.last_status, 'last_error', c.last_error, 'requested_by', c.requested_by, 'created_at', c.created_at,
      'sent_at', c.sent_at, 'received_at', c.received_at, 'received_repeat', c.received_repeat, 'opened_at', c.opened_at,
      'owner_result', c.owner_result, 'owner_note', c.owner_note, 'confirmed_at', c.confirmed_at) ORDER BY c.created_at DESC, c.id DESC), '[]'::jsonb)
  FROM (SELECT * FROM pool_platform_alerts.checks WHERE created_at > clock_timestamp() - interval '48 hours'
    ORDER BY created_at DESC, id DESC LIMIT 40) c
$$;

-- The owner's own verdict for a check (pass or fail, with a short plain note). NULL for an unknown check.
CREATE FUNCTION pool_platform_alerts.confirm_check(p_check_id bigint, p_result text, p_note text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_row record;
BEGIN
  IF p_result IS NULL OR p_result NOT IN ('pass','fail') OR p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'invalid_check_verdict';
  END IF;
  UPDATE pool_platform_alerts.checks SET owner_result = p_result,
    owner_note = NULLIF(left(regexp_replace(COALESCE(p_note, ''), '[[:cntrl:]]', ' ', 'g'), 200), ''), confirmed_at = clock_timestamp()
    WHERE id = p_check_id RETURNING id, received_at, opened_at INTO v_row;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO pool_platform_alerts.audit_log (actor, action, detail)
    VALUES (left(p_actor, 40), 'device-check-verdict', jsonb_build_object('check', v_row.id, 'result', p_result));
  RETURN jsonb_build_object('id', v_row.id, 'received', v_row.received_at IS NOT NULL, 'opened', v_row.opened_at IS NOT NULL);
END
$$;

-- New functions start executable by PUBLIC: take that away, then give the member's browser its one RPC and the sender
-- exactly its six new functions (the two helpers stay internal).
REVOKE ALL ON FUNCTION public.pool_platform_alerts_request_check(text,text), pool_platform_alerts.device_code(uuid),
  pool_platform_alerts.push_service(text), pool_platform_alerts.check_candidates(),
  pool_platform_alerts.lease_check(uuid,text,text,text), pool_platform_alerts.complete_check(bigint,uuid,text,integer,text),
  pool_platform_alerts.ack_check(text,text,boolean), pool_platform_alerts.recent_checks(),
  pool_platform_alerts.confirm_check(bigint,text,text,text)
  FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_request_check(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION pool_platform_alerts.check_candidates(), pool_platform_alerts.lease_check(uuid,text,text,text),
  pool_platform_alerts.complete_check(bigint,uuid,text,integer,text), pool_platform_alerts.ack_check(text,text,boolean),
  pool_platform_alerts.recent_checks(), pool_platform_alerts.confirm_check(bigint,text,text,text)
  TO pool_platform_alerts_sender;

COMMIT;
