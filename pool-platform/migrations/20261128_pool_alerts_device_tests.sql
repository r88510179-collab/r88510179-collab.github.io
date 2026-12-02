-- Pool Alerts follow-up (REVIEW-ONLY release candidate; owner approval, after 20261127_pool_alerts.sql): a test alert a
-- signed-in member sends to one of their OWN devices, the device's receipt of it, and the figures the Maintenance Center
-- reads. Nothing here changes who is told what about a pool.
--
-- A test alert carries no pool, week, name or text: only {v, kind:'test', ack}. ack is a random value the sender puts
-- in the end-to-end encrypted payload, so only that device can read it; the device sends it back when the alert is
-- shown and again when it is tapped, which proves a delivery to the physical device, as opposed to a push service
-- merely accepting the request. Only the SHA-256 of that value is stored.
--
-- Tests work while group sending is paused (settings.sending_enabled), so a member or the owner can check a phone before
-- anyone else is told anything; the sender's deployment switch still applies. At most one test a minute per device and
-- ten a day per account.
BEGIN;

DO $pre$
BEGIN
  IF to_regnamespace('pool_platform_alerts') IS NULL OR to_regprocedure('pool_platform_alerts.lease(integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'pool_alerts_device_tests_requires_20261127';
  END IF;
  IF to_regclass('pool_platform_alerts.tests') IS NOT NULL THEN RAISE EXCEPTION 'pool_alerts_device_tests_already_applied'; END IF;
END
$pre$;

CREATE TABLE pool_platform_alerts.tests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES pool_platform_alerts.devices(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL,
  ack_sha256 text NOT NULL UNIQUE CHECK (ack_sha256 ~ '^[0-9a-f]{64}$'),
  state text NOT NULL DEFAULT 'sending' CHECK (state IN ('sending','sent','failed','expired')),
  lease_token uuid,
  last_status integer,
  last_error text CHECK (length(last_error) <= 200),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz,
  received_at timestamptz,
  opened_at timestamptz
);
CREATE INDEX tests_device ON pool_platform_alerts.tests (device_id, requested_at DESC);
CREATE INDEX tests_user ON pool_platform_alerts.tests (auth_user_id, requested_at DESC);
REVOKE ALL ON TABLE pool_platform_alerts.tests FROM PUBLIC,anonymous,authenticated;
REVOKE ALL ON SEQUENCE pool_platform_alerts.tests_id_seq FROM PUBLIC,anonymous,authenticated;

-- Hands the sender exactly one test alert for p_user's own active device at p_endpoint, or refuses: device_not_enrolled
-- for a device that is not that account's (or the account is unknown or banned), test_rate_limited past the limits.
CREATE FUNCTION pool_platform_alerts.lease_test(p_user text, p_endpoint text, p_ack_sha256 text)
RETURNS TABLE(test_id bigint, lease_token uuid, endpoint text, p256dh text, auth text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_device record; v_token uuid := gen_random_uuid(); v_id bigint; v_settings record;
BEGIN
  IF p_user IS NULL OR p_user = '' OR p_endpoint IS NULL OR length(p_endpoint) > 2048
     OR p_ack_sha256 IS NULL OR p_ack_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_test_request';
  END IF;
  SELECT s.environment, s.vapid_public_key INTO v_settings FROM pool_platform_alerts.settings s;
  IF v_settings.environment IS NULL OR v_settings.vapid_public_key IS NULL THEN RAISE EXCEPTION 'alerts_not_configured'; END IF;
  IF NOT EXISTS (SELECT 1 FROM neon_auth."user" u WHERE u.id::text = p_user AND NOT COALESCE(u.banned,false)) THEN
    RAISE EXCEPTION 'device_not_enrolled';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('pool_platform_alerts.test:' || p_user));
  SELECT d.id, d.endpoint, d.p256dh, d.auth INTO v_device FROM pool_platform_alerts.devices d
    WHERE d.endpoint = p_endpoint AND d.auth_user_id = p_user AND d.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'device_not_enrolled'; END IF;
  IF EXISTS (SELECT 1 FROM pool_platform_alerts.tests t WHERE t.device_id = v_device.id
               AND t.requested_at > clock_timestamp() - interval '1 minute')
     OR (SELECT count(*) FROM pool_platform_alerts.tests t WHERE t.auth_user_id = p_user
               AND t.requested_at > clock_timestamp() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'test_rate_limited';
  END IF;
  INSERT INTO pool_platform_alerts.tests (device_id, auth_user_id, ack_sha256, lease_token)
    VALUES (v_device.id, p_user, p_ack_sha256, v_token) RETURNING id INTO v_id;
  test_id := v_id; lease_token := v_token; endpoint := v_device.endpoint; p256dh := v_device.p256dh; auth := v_device.auth;
  RETURN NEXT;
END
$$;

-- Records what the push service answered for a test, only with the lease that handed it out. A device the push service
-- says is gone is expired exactly as for any other alert.
CREATE FUNCTION pool_platform_alerts.complete_test(p_test_id bigint, p_lease_token uuid, p_outcome text, p_status integer, p_error text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_device uuid;
BEGIN
  IF p_outcome NOT IN ('sent','failed','expired') THEN RAISE EXCEPTION 'invalid_outcome'; END IF;
  UPDATE pool_platform_alerts.tests SET state = p_outcome, last_status = p_status, last_error = left(p_error, 200), lease_token = NULL,
    sent_at = CASE WHEN p_outcome = 'sent' THEN clock_timestamp() ELSE sent_at END
    WHERE id = p_test_id AND lease_token = p_lease_token AND state = 'sending'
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

-- A device's receipt: 'received' when its service worker showed the test, 'opened' when it was tapped. Only for a test
-- sent within the last day; anything else is ignored (false), and the answer names nothing.
CREATE FUNCTION pool_platform_alerts.ack_test(p_ack_sha256 text, p_event text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_rows integer;
BEGIN
  IF p_ack_sha256 IS NULL OR p_ack_sha256 !~ '^[0-9a-f]{64}$' OR p_event NOT IN ('received','opened') THEN RETURN false; END IF;
  UPDATE pool_platform_alerts.tests SET received_at = COALESCE(received_at, clock_timestamp()),
    opened_at = CASE WHEN p_event = 'opened' THEN COALESCE(opened_at, clock_timestamp()) ELSE opened_at END
    WHERE ack_sha256 = p_ack_sha256 AND state = 'sent' AND requested_at > clock_timestamp() - interval '1 day';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END
$$;

-- Owner diagnostics, extended for the Maintenance Center: still counts, states and times only; never an endpoint, an
-- account, a pool or any content.
CREATE OR REPLACE FUNCTION pool_platform_alerts.status()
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
        FROM (SELECT * FROM pool_platform_alerts.runs ORDER BY started_at DESC LIMIT 5) r),
    'lastOkRunAt', (SELECT max(started_at) FROM pool_platform_alerts.runs WHERE outcome IN ('ok','paused')),
    'lastCronRunAt', (SELECT max(started_at) FROM pool_platform_alerts.runs WHERE trigger = 'cron'),
    'eventsWaiting', (SELECT count(*) FROM pool_platform_alerts.events e WHERE e.id > COALESCE((SELECT last_event_id FROM pool_platform_alerts.cursor), 0)),
    'latestEvent', (SELECT jsonb_build_object('kind', kind, 'occurredAt', occurred_at) FROM pool_platform_alerts.events ORDER BY id DESC LIMIT 1),
    'latency7d', (SELECT jsonb_build_object('sent', count(*),
        'p50Seconds', round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM d.sent_at - e.occurred_at))::numeric),
        'maxSeconds', round(max(EXTRACT(EPOCH FROM d.sent_at - e.occurred_at))::numeric))
      FROM pool_platform_alerts.deliveries d JOIN pool_platform_alerts.events e ON e.id = d.event_id
      WHERE d.state = 'sent' AND d.sent_at > clock_timestamp() - interval '7 days'),
    'expiredDevices7d', (SELECT count(*) FROM pool_platform_alerts.devices WHERE status = 'expired' AND updated_at > clock_timestamp() - interval '7 days'),
    'tests7d', (SELECT jsonb_build_object('requested', count(*), 'sent', count(*) FILTER (WHERE state = 'sent'),
        'failed', count(*) FILTER (WHERE state IN ('failed','expired')), 'received', count(received_at), 'opened', count(opened_at),
        'lastReceivedAt', max(received_at), 'lastOpenedAt', max(opened_at))
      FROM pool_platform_alerts.tests WHERE requested_at > clock_timestamp() - interval '7 days'))
  FROM pool_platform_alerts.settings s
$$;

-- Housekeeping also removes test records older than 30 days.
CREATE OR REPLACE FUNCTION pool_platform_alerts.housekeeping()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $$
DECLARE v_deliveries integer; v_runs integer; v_devices integer; v_events integer; v_tests integer;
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
  DELETE FROM pool_platform_alerts.tests WHERE requested_at < clock_timestamp() - interval '30 days';
  GET DIAGNOSTICS v_tests = ROW_COUNT;
  RETURN jsonb_build_object('deliveries', v_deliveries, 'runs', v_runs, 'devices', v_devices, 'events', v_events, 'tests', v_tests);
END
$$;

-- New functions start executable by PUBLIC: take that away, then give the sender exactly its three new functions.
REVOKE ALL ON FUNCTION pool_platform_alerts.lease_test(text,text,text), pool_platform_alerts.complete_test(bigint,uuid,text,integer,text),
  pool_platform_alerts.ack_test(text,text), pool_platform_alerts.status(), pool_platform_alerts.housekeeping()
  FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION pool_platform_alerts.lease_test(text,text,text), pool_platform_alerts.complete_test(bigint,uuid,text,integer,text),
  pool_platform_alerts.ack_test(text,text), pool_platform_alerts.status(), pool_platform_alerts.housekeeping()
  TO pool_platform_alerts_sender;

COMMIT;
