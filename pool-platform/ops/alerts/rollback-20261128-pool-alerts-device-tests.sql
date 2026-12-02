-- Removes the Pool Alerts device-test follow-up (migrations/20261128_pool_alerts_device_tests.sql) and nothing else: the
-- test records and the three test functions go, and status() and housekeeping() get back exactly the definitions of
-- migrations/20261127_pool_alerts.sql (copied byte for byte; tests/fixtures/run-pool-alerts-fixtures.sh proves the
-- catalog then equals a database where only 20261127 was ever applied). Run as the database owner, after a backup branch.
BEGIN;
DO $pre$
BEGIN
  IF to_regclass('pool_platform_alerts.tests') IS NULL THEN RAISE EXCEPTION 'pool_alerts_device_tests_not_applied'; END IF;
END
$pre$;
DROP FUNCTION pool_platform_alerts.lease_test(text,text,text);
DROP FUNCTION pool_platform_alerts.complete_test(bigint,uuid,text,integer,text);
DROP FUNCTION pool_platform_alerts.ack_test(text,text);
DROP TABLE pool_platform_alerts.tests;
CREATE OR REPLACE FUNCTION pool_platform_alerts.housekeeping()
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
        FROM (SELECT * FROM pool_platform_alerts.runs ORDER BY started_at DESC LIMIT 5) r))
  FROM pool_platform_alerts.settings s
$$;
COMMIT;
