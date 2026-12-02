\set ON_ERROR_STOP on
-- Disposable PostgreSQL ONLY: run by run-pool-alerts-fixtures.sh after 20261127_pool_alerts.sql and
-- 20261128_pool_alerts_device_tests.sql are applied to the pool_e2e* database. Every check runs in one transaction that
-- is rolled back. What it proves: a member can test only their own active device, within the limits, while group sending
-- is paused; the sender learns nothing else; a receipt needs the value only the device could read; status stays counts.
DO $$
BEGIN
  IF current_database() !~ '^pool_e2e[a-z0-9_]*$' THEN RAISE EXCEPTION 'disposable_e2e_database_required'; END IF;
END
$$;

BEGIN;
CREATE FUNCTION pg_temp.expect_equal(actual jsonb,expected jsonb,description text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION '%: expected %, got %',description,expected,actual; END IF;
END;
$$;
CREATE FUNCTION pg_temp.expect_error(statement text,expected text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RAISE EXCEPTION 'Expected %',expected;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM IS DISTINCT FROM expected THEN RAISE; END IF;
END;
$$;
CREATE FUNCTION pg_temp.endpoint(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT 'https://fcm.googleapis.com/fcm/send/'||p_name||':APA91b'||repeat('x',60)
$$;
CREATE FUNCTION pg_temp.key() RETURNS text LANGUAGE sql AS $$ SELECT 'B'||repeat('A',86) $$;
CREATE FUNCTION pg_temp.as_user(p_uid text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('test.uid',p_uid,true); END $$;
CREATE FUNCTION pg_temp.ack(p_n integer) RETURNS text LANGUAGE sql AS $$ SELECT encode(sha256(convert_to('ack-'||p_n,'UTF8')),'hex') $$;
CREATE FUNCTION pg_temp.test_row(p_ack text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('state',state,'status',last_status,'error',last_error,'sent',sent_at IS NOT NULL,
    'received',received_at IS NOT NULL,'opened',opened_at IS NOT NULL) FROM pool_platform_alerts.tests WHERE ack_sha256=p_ack
$$;

INSERT INTO neon_auth."user" VALUES ('bob','bob@e2e.invalid',true,false),('mallory','mallory@e2e.invalid',true,false);

-- ------------------------------------------------------------------------------------------------ who may do what
SELECT pg_temp.expect_equal(jsonb_agg(p.proname ORDER BY p.proname),
  '["ack_test","complete","complete_test","finish_run","housekeeping","identity","is_dispatcher","lease","lease_test","plan","retry_failed","set_sending","start_run","status"]',
  'the sender may run exactly its own functions (the 11 of 20261127 and the 3 test functions), and no browser role may run any')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='pool_platform_alerts' AND has_function_privilege('pool_platform_alerts_sender',p.oid,'EXECUTE')
  AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT has_function_privilege('anonymous',p.oid,'EXECUTE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no client role and not the sender can read or change the test records')
FROM (VALUES ('anonymous'),('authenticated'),('pool_platform_alerts_sender')) r(role)
WHERE has_table_privilege(r.role,'pool_platform_alerts.tests','SELECT') OR has_table_privilege(r.role,'pool_platform_alerts.tests','INSERT')
   OR has_table_privilege(r.role,'pool_platform_alerts.tests','UPDATE') OR has_table_privilege(r.role,'pool_platform_alerts.tests','DELETE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'8','still exactly eight browser RPCs')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'pool_platform_alerts_%';

-- Nothing can be tested before the owner records the environment and the key (devices cannot even enroll then).
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','x','$$||pg_temp.ack(0)||$$')$$,'alerts_not_configured');
SELECT pool_platform_alerts.plan(200);
RESET ROLE;
UPDATE pool_platform_alerts.settings SET environment='test',vapid_public_key=pg_temp.key();

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('bob'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('mallory');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('mallory'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
RESET ROLE;

-- ------------------------------------------------------------------------------------------ only your own device
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb((SELECT sending_enabled FROM (SELECT (pool_platform_alerts.identity()->>'sendingEnabled')::boolean AS sending_enabled) x)),'false',
  'group sending is still paused');
CREATE TEMP TABLE t1 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_test('alice',pg_temp.endpoint('alice'),pg_temp.ack(1));
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_build_object('n',count(*),'endpoint',max(endpoint)=pg_temp.endpoint('alice'),'keys',bool_and(p256dh=pg_temp.key() AND auth='AAAAAAAAAAAAAAAAAAAAAA')),
  '{"n":1,"endpoint":true,"keys":true}','alice tests her own phone while group sending is paused') FROM t1;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('bob','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(2)||$$')$$,'device_not_enrolled');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','$$||pg_temp.endpoint('nobody')||$$','$$||pg_temp.ack(3)||$$')$$,'device_not_enrolled');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('ghost','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(4)||$$')$$,'device_not_enrolled');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','$$||pg_temp.endpoint('alice')||$$','not-a-digest')$$,'invalid_test_request');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(5)||$$')$$,'test_rate_limited');
RESET ROLE;
UPDATE neon_auth."user" SET banned=true WHERE id='mallory';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('mallory','$$||pg_temp.endpoint('mallory')||$$','$$||pg_temp.ack(6)||$$')$$,'device_not_enrolled');

-- --------------------------------------------------------------------------------------------- completion, receipt
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete_test(test_id,gen_random_uuid(),'sent',201,NULL)),'false','a stale lease cannot complete a test') FROM t1;
SELECT pg_temp.expect_error($$SELECT pool_platform_alerts.complete_test(1,gen_random_uuid(),'retry',503,NULL)$$,'invalid_outcome');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete_test(test_id,lease_token,'sent',201,NULL)),'true','sent') FROM t1;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete_test(test_id,lease_token,'sent',201,NULL)),'false','a lease completes once') FROM t1;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(99),'received')),'false','an unknown receipt is ignored');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test('xyz','received')),'false','a malformed receipt is ignored');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(1),'deleted')),'false','only received and opened exist');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(1),'received')),'true','the device showed it');
RESET ROLE;
SELECT pg_temp.expect_equal(pg_temp.test_row(pg_temp.ack(1)),'{"sent":true,"error":null,"state":"sent","opened":false,"status":201,"received":true}','sent and received');
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(1),'opened')),'true','the member tapped it');
RESET ROLE;
SELECT pg_temp.expect_equal(pg_temp.test_row(pg_temp.ack(1))->'opened','true','opened');

-- A receipt older than a day, or for a test that never went out, proves nothing and is ignored.
UPDATE pool_platform_alerts.tests SET requested_at=requested_at-interval '2 minutes';
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE t2 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_test('alice',pg_temp.endpoint('alice'),pg_temp.ack(7));
SELECT pool_platform_alerts.complete_test(test_id,lease_token,'failed',503,'server-503') FROM t2;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(7),'received')),'false','no receipt for a test that was not sent');
RESET ROLE;
UPDATE pool_platform_alerts.tests SET requested_at=clock_timestamp()-interval '25 hours' WHERE ack_sha256=pg_temp.ack(1);
UPDATE pool_platform_alerts.tests SET received_at=NULL,opened_at=NULL WHERE ack_sha256=pg_temp.ack(1);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(1),'received')),'false','a day-old receipt is ignored');
RESET ROLE;

-- ------------------------------------------------------------------------------------------------- daily limit
-- alice has one test today (ack 7, moved past the one-minute limit) plus eight more: the tenth is allowed, the
-- eleventh is refused although the device's last test is more than a minute old.
UPDATE pool_platform_alerts.tests SET requested_at=clock_timestamp()-interval '2 minutes' WHERE ack_sha256=pg_temp.ack(7);
INSERT INTO pool_platform_alerts.tests (device_id,auth_user_id,ack_sha256,state,requested_at)
SELECT d.id,'alice',pg_temp.ack(100+g),'sent',clock_timestamp()-interval '2 hours' FROM pool_platform_alerts.devices d, generate_series(1,8) g
WHERE d.auth_user_id='alice';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','the tenth test of the day is allowed') FROM pool_platform_alerts.lease_test('alice',pg_temp.endpoint('alice'),pg_temp.ack(8));
RESET ROLE;
UPDATE pool_platform_alerts.tests SET requested_at=clock_timestamp()-interval '2 minutes' WHERE ack_sha256=pg_temp.ack(8);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(12)||$$')$$,'test_rate_limited');
RESET ROLE;

-- ------------------------------------------------------------------------------------- a shared browser, a gone device
-- bob signs in on alice's browser and enrolls it: from then on alice cannot test that browser, bob can.
UPDATE pool_platform_alerts.tests SET requested_at=requested_at-interval '1 day';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'CCCCCCCCCCCCCCCCCCCCCC');
RESET ROLE;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('alice','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(9)||$$')$$,'device_not_enrolled');
CREATE TEMP TABLE t3 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_test('bob',pg_temp.endpoint('alice'),pg_temp.ack(10));
SELECT pg_temp.expect_equal(to_jsonb(auth),'"CCCCCCCCCCCCCCCCCCCCCC"','bob''s test uses the keys bob enrolled') FROM t3;
-- The push service says the browser unsubscribed: the device is expired and nothing more is planned for it.
SELECT pool_platform_alerts.complete_test(test_id,lease_token,'expired',410,'gone-410') FROM t3;
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(status),'"expired"','a gone device is expired by its test') FROM pool_platform_alerts.devices WHERE endpoint=pg_temp.endpoint('alice');
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_test('bob','$$||pg_temp.endpoint('alice')||$$','$$||pg_temp.ack(11)||$$')$$,'device_not_enrolled');

-- ------------------------------------------------------------------------------------------------ status, tidy
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.status()::text ~ '(fcm\.googleapis|alice|bob|mallory|AAAAAAAA|CCCCCCCC)'),'false',
  'status holds counts, states and times only');
SELECT pg_temp.expect_equal(pool_platform_alerts.status()->'tests7d'->'requested','12','tests counted (4 handed out by lease_test, 8 seeded)');
SELECT pg_temp.expect_equal(jsonb_build_array(pool_platform_alerts.status() ? 'latency7d',pool_platform_alerts.status() ? 'lastOkRunAt',
  pool_platform_alerts.status() ? 'eventsWaiting',pool_platform_alerts.status() ? 'expiredDevices7d'),'[true,true,true,true]','Maintenance Center figures');
SELECT pg_temp.expect_equal(pool_platform_alerts.status()->'expiredDevices7d','1','one device expired this week');
RESET ROLE;
UPDATE pool_platform_alerts.tests SET requested_at=clock_timestamp()-interval '31 days';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(pool_platform_alerts.housekeeping()->'tests','12','tests older than 30 days are removed');
RESET ROLE;

ROLLBACK;
\echo POOL_ALERTS_DEVICE_TESTS_FIXTURE_PASS
