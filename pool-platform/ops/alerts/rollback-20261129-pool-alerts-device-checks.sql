-- Removes the Pool Alerts device-check follow-up (migrations/20261129_pool_alerts_device_checks.sql) and nothing else: the
-- check requests, the checks, the member's request RPC and the check functions go. 20261129 changed no existing object,
-- so the catalog is then exactly what 20261127 and 20261128 install (tests/fixtures/run-pool-alerts-fixtures.sh proves it
-- with ops/alerts/fingerprint.sql). Members' own test alerts (20261128) are untouched. Run as the database owner, after a
-- backup branch.
BEGIN;
DO $pre$
BEGIN
  IF to_regclass('pool_platform_alerts.checks') IS NULL THEN RAISE EXCEPTION 'pool_alerts_device_checks_not_applied'; END IF;
END
$pre$;
DROP FUNCTION public.pool_platform_alerts_request_check(text,text);
DROP FUNCTION pool_platform_alerts.check_candidates();
DROP FUNCTION pool_platform_alerts.lease_check(uuid,text,text,text);
DROP FUNCTION pool_platform_alerts.complete_check(bigint,uuid,text,integer,text);
DROP FUNCTION pool_platform_alerts.ack_check(text,text,boolean);
DROP FUNCTION pool_platform_alerts.recent_checks();
DROP FUNCTION pool_platform_alerts.confirm_check(bigint,text,text,text);
DROP FUNCTION pool_platform_alerts.push_service(text);
DROP FUNCTION pool_platform_alerts.device_code(uuid);
DROP TABLE pool_platform_alerts.checks;
DROP TABLE pool_platform_alerts.check_requests;
COMMIT;
