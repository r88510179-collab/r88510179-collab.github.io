\set ON_ERROR_STOP on
-- Disposable PostgreSQL ONLY: run by run-pool-alerts-fixtures.sh after 20261127, 20261128 and
-- 20261129_pool_alerts_device_checks.sql are applied to the pool_e2e* database. Every check runs in one transaction that
-- is rolled back. What it proves: only a member's own enrolled device can ask to be checked; the owner's checks reach
-- only a device that asked within 24 hours and still belongs to the asking account; release, repeat and correction name
-- only a pool that member belongs to and wants results from, and a repeat is exactly the release again; a receipt needs
-- the value only the device could read; the owner's lists carry codes, platforms and times, never an endpoint, an account
-- or a pool; group sending stays paused throughout.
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
CREATE FUNCTION pg_temp.apple(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT 'https://web.push.apple.com/'||p_name||repeat('Q',60)
$$;
CREATE FUNCTION pg_temp.key() RETURNS text LANGUAGE sql AS $$ SELECT 'B'||repeat('A',86) $$;
CREATE FUNCTION pg_temp.as_user(p_uid text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('test.uid',p_uid,true); END $$;
CREATE FUNCTION pg_temp.ack(p_n integer) RETURNS text LANGUAGE sql AS $$ SELECT encode(sha256(convert_to('check-'||p_n,'UTF8')),'hex') $$;
CREATE FUNCTION pg_temp.device(p_endpoint text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM pool_platform_alerts.devices WHERE endpoint=p_endpoint
$$;
CREATE FUNCTION pg_temp.check_row(p_ack text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('scenario',scenario,'kind',kind,'state',state,'status',last_status,'sent',sent_at IS NOT NULL,
    'received',received_at IS NOT NULL,'repeat',received_repeat,'opened',opened_at IS NOT NULL,'verdict',owner_result)
  FROM pool_platform_alerts.checks WHERE ack_sha256=p_ack
$$;

\set alpha b0000000-0000-4000-8000-000000000001
\set alpha_season c0000000-0000-4000-8000-000000000001

INSERT INTO neon_auth."user" VALUES ('bob','bob@e2e.invalid',true,false),('mallory','mallory@e2e.invalid',true,false);

-- ------------------------------------------------------------------------------------------------ who may do what
SELECT pg_temp.expect_equal(jsonb_agg(p.proname ORDER BY p.proname),
  '["ack_check","ack_test","check_candidates","complete","complete_check","complete_test","confirm_check","finish_run","housekeeping","identity","is_dispatcher","lease","lease_check","lease_test","plan","recent_checks","retry_failed","set_sending","start_run","status"]',
  'the sender may run exactly its own functions (14 before, plus the six check functions), and no browser role may run any')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='pool_platform_alerts' AND has_function_privilege('pool_platform_alerts_sender',p.oid,'EXECUTE')
  AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT has_function_privilege('anonymous',p.oid,'EXECUTE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','the code and push-service helpers are internal: nobody outside may call them')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN (VALUES ('anonymous'),('authenticated'),('pool_platform_alerts_sender')) r(role)
WHERE n.nspname='pool_platform_alerts' AND p.proname IN ('device_code','push_service') AND has_function_privilege(r.role,p.oid,'EXECUTE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no client role and not the sender can read or change check requests or checks')
FROM (VALUES ('anonymous'),('authenticated'),('pool_platform_alerts_sender')) r(role)
CROSS JOIN (VALUES ('pool_platform_alerts.checks'),('pool_platform_alerts.check_requests')) t(name)
WHERE has_table_privilege(r.role,t.name,'SELECT') OR has_table_privilege(r.role,t.name,'INSERT')
   OR has_table_privilege(r.role,t.name,'UPDATE') OR has_table_privilege(r.role,t.name,'DELETE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'9','nine browser RPCs: the eight of 20261127 and the device-check request')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'pool_platform_alerts_%';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','every browser RPC is callable when signed in and never when signed out or by the sender')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname LIKE 'pool_platform_alerts_%'
  AND (has_function_privilege('anonymous',p.oid,'EXECUTE') OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
       OR has_function_privilege('pool_platform_alerts_sender',p.oid,'EXECUTE'));

-- The device code is the Personal Pool's: pinned to nfl-pool/push/core.mjs deviceCodeFromDigest on the same ids.
SELECT pg_temp.expect_equal(jsonb_build_array(pool_platform_alerts.device_code('6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f'),
  pool_platform_alerts.device_code('00000000-0000-4000-8000-000000000000'),pool_platform_alerts.device_code('ffffffff-ffff-4fff-bfff-ffffffffffff')),
  '["7BBP-SBWX","3OAF-LYHA","M3DK-BUJE"]','device codes equal the Personal Pool''s');
SELECT pg_temp.expect_equal(jsonb_build_array(pool_platform_alerts.push_service(pg_temp.endpoint('x')),pool_platform_alerts.push_service(pg_temp.apple('x')),
  pool_platform_alerts.push_service('https://updates.push.services.mozilla.com/wpush/v2/x'),pool_platform_alerts.push_service('https://wns2-bl2p.notify.windows.com/w/?token=x'),
  pool_platform_alerts.push_service('https://example.com/x')),'["fcm","apple","mozilla","wns",null]','push services by host');

-- Nothing can be checked before the owner records the environment and the key.
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check(gen_random_uuid(),'test','$$||pg_temp.ack(0)||$$','owner-token')$$,'alerts_not_configured');
SELECT pool_platform_alerts.plan(200);
RESET ROLE;
UPDATE pool_platform_alerts.settings SET environment='test',vapid_public_key=pg_temp.key();

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT public.pool_platform_alerts_register_device(pg_temp.apple('alice'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('bob'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('mallory');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('mallory'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');

-- --------------------------------------------------------------------------------------- asking to be checked
SELECT pg_temp.as_user('');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('alice')||$$','android')$$,'auth_required');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check(NULL,'watch')$$,'auth_required');
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('alice')||$$','watch')$$,'invalid_platform');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('bob')||$$','android')$$,'device_not_enrolled');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('nobody')||$$','android')$$,'device_not_enrolled');
CREATE TEMP TABLE asked(answer jsonb) ON COMMIT DROP;
GRANT INSERT ON asked TO authenticated;
INSERT INTO asked SELECT public.pool_platform_alerts_request_check(pg_temp.endpoint('alice'),'android');
INSERT INTO asked SELECT public.pool_platform_alerts_request_check(pg_temp.apple('alice'),'ios');
SELECT pg_temp.as_user('bob');
INSERT INTO asked SELECT public.pool_platform_alerts_request_check(pg_temp.endpoint('bob'),'desktop');
-- mallory belongs to no pool: she cannot ask (a check of release, repeat or correction needs one), so she cannot crowd the
-- owner's list either.
SELECT pg_temp.as_user('mallory');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('mallory')||$$','android')$$,'no_pool_for_check');
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_agg(answer - 'code'),'[{"requested":true,"listedForHours":24},{"requested":true,"listedForHours":24},{"requested":true,"listedForHours":24}]',
  'each member asks for their own device') FROM asked;
-- Listed anyway (written here directly, as if she had left her pool after asking), a banned account is never shown.
INSERT INTO pool_platform_alerts.check_requests (device_id, auth_user_id, platform) VALUES (pg_temp.device(pg_temp.endpoint('mallory')),'mallory','android');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','the card shows the same code the owner sees') FROM asked
WHERE answer->>'code'=pool_platform_alerts.device_code(pg_temp.device(pg_temp.endpoint('alice')));
UPDATE neon_auth."user" SET banned=true WHERE id='mallory';

SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal((SELECT jsonb_agg(jsonb_build_object('platform',e->>'platform','push',e->>'pushService','status',e->>'status')
    ORDER BY e->>'platform',e->>'pushService') FROM jsonb_array_elements(pool_platform_alerts.check_candidates()) e),
  '[{"push":"fcm","platform":"android","status":"active"},{"push":"fcm","platform":"desktop","status":"active"},{"push":"apple","platform":"ios","status":"active"}]',
  'the owner sees each device that asked, with its platform and push service; never a banned account''s');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.check_candidates()::text ~ '(googleapis|apple\.com|alice|bob|mallory|AAAAAAAA|e2e-alpha)'),'false',
  'the owner''s device list holds no endpoint, key, account or pool');
SELECT pg_temp.expect_equal(to_jsonb((SELECT count(*) FROM jsonb_array_elements(pool_platform_alerts.check_candidates()) e WHERE e->>'code' ~ '^[A-Z2-7]{4}-[A-Z2-7]{4}$')),
  '3','every listed device has a code');
RESET ROLE;

-- ------------------------------------------------------------------------------------------------ the four checks
CREATE TEMP TABLE ids ON COMMIT DROP AS SELECT pg_temp.device(pg_temp.endpoint('alice')) AS alice_android,
  pg_temp.device(pg_temp.apple('alice')) AS alice_ios, pg_temp.device(pg_temp.endpoint('bob')) AS bob, pg_temp.device(pg_temp.endpoint('mallory')) AS mallory;
GRANT SELECT ON ids TO pool_platform_alerts_sender;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb((SELECT sending_enabled FROM (SELECT (pool_platform_alerts.identity()->>'sendingEnabled')::boolean AS sending_enabled) x)),'false',
  'group sending is paused throughout');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check(NULL,'test','$$||pg_temp.ack(1)||$$','owner-token')$$,'invalid_check_request');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','reboot','$$||pg_temp.ack(1)||$$','owner-token')$$,'invalid_check_request');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','test','not-a-digest','owner-token')$$,'invalid_check_request');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check(gen_random_uuid(),'test','$$||pg_temp.ack(1)||$$','owner-token')$$,'device_not_enrolled');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT mallory FROM ids)||$$','test','$$||pg_temp.ack(1)||$$','owner-token')$$,'device_not_enrolled');

CREATE TEMP TABLE c1 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_android FROM ids),'test',pg_temp.ack(1),'owner-token');
SELECT pg_temp.expect_equal(jsonb_build_object('payload',payload,'endpoint',endpoint=pg_temp.endpoint('alice'),'keys',auth='AAAAAAAAAAAAAAAAAAAAAA'),
  '{"payload":{"v":1,"kind":"test"},"endpoint":true,"keys":true}','a test names nothing') FROM c1;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','release','$$||pg_temp.ack(2)||$$','owner-token')$$,'check_rate_limited');
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
SET LOCAL ROLE pool_platform_alerts_sender;
-- No results recorded yet: the release names alice's one pool, with no week.
CREATE TEMP TABLE c2 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_android FROM ids),'release',pg_temp.ack(2),'owner-token');
SELECT pg_temp.expect_equal(payload,'{"v":1,"kind":"results_final","pool":"e2e-alpha-pickem","name":"E2E Alpha Pickem","revision":1}','a release names alice''s own pool') FROM c2;
RESET ROLE;
-- Results of week 9 revision 2 recorded for her pool: release names them, repeat is exactly the release, correction too.
INSERT INTO pool_platform_alerts.events (pool_id,kind,week_id,season,week,result_revision)
SELECT :'alpha','results_corrected',w.id,2026,9,2 FROM public.pool_platform_weeks w WHERE w.season_id=:'alpha_season' AND w.week=9;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE c3 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_android FROM ids),'release',pg_temp.ack(3),'owner-token');
SELECT pg_temp.expect_equal(payload,'{"v":1,"kind":"results_final","pool":"e2e-alpha-pickem","name":"E2E Alpha Pickem","season":2026,"week":9,"revision":2}',
  'a release names the newest results of her pool') FROM c3;
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
-- Another event after the release: a repeat still sends exactly what the release sent.
INSERT INTO pool_platform_alerts.events (pool_id,kind,week_id,season,week,result_revision)
SELECT :'alpha','results_corrected',w.id,2026,9,3 FROM public.pool_platform_weeks w WHERE w.season_id=:'alpha_season' AND w.week=9;
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE c4 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_android FROM ids),'repeat',pg_temp.ack(4),'owner-token');
SELECT pg_temp.expect_equal(c4.payload,c3.payload,'a repeat is exactly the release') FROM c4,c3;
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE c5 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_android FROM ids),'correction',pg_temp.ack(5),'owner-token');
SELECT pg_temp.expect_equal(payload,'{"v":1,"kind":"results_corrected","pool":"e2e-alpha-pickem","name":"E2E Alpha Pickem","season":2026,"week":9,"revision":3}',
  'a correction names the corrected results') FROM c5;
-- dora plays in no pool: she cannot ask for a check. Listed anyway (as if she had left her pool after asking), she can be
-- sent a test, never a pool's alert.
RESET ROLE;
INSERT INTO neon_auth."user" VALUES ('dora','dora@e2e.invalid',true,false);
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('dora');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('dora'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_request_check('$$||pg_temp.endpoint('dora')||$$','android')$$,'no_pool_for_check');
RESET ROLE;
INSERT INTO pool_platform_alerts.check_requests (device_id, auth_user_id, platform) VALUES (pg_temp.device(pg_temp.endpoint('dora')),'dora','android');
CREATE TEMP TABLE dora ON COMMIT DROP AS SELECT pg_temp.device(pg_temp.endpoint('dora')) AS id;
GRANT SELECT ON dora TO pool_platform_alerts_sender;
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE c6 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT id FROM dora),'test',pg_temp.ack(6),'owner-token');
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT id FROM dora)||$$','release','$$||pg_temp.ack(7)||$$','owner-token')$$,'no_pool_for_check');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT id FROM dora)||$$','repeat','$$||pg_temp.ack(7)||$$','owner-token')$$,'no_pool_for_check');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT id FROM dora)||$$','correction','$$||pg_temp.ack(7)||$$','owner-token')$$,'no_pool_for_check');
RESET ROLE;
-- alice turns results off for her pool: no release, repeat or correction can name it any more; a test still works.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT public.pool_platform_alerts_set_preferences(:'alpha',NULL,NULL,false,NULL);
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','release','$$||pg_temp.ack(8)||$$','owner-token')$$,'no_pool_for_check');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','repeat','$$||pg_temp.ack(8)||$$','owner-token')$$,'no_pool_for_check');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT public.pool_platform_alerts_set_preferences(:'alpha',NULL,NULL,true,NULL);
RESET ROLE;

-- --------------------------------------------------------------------------------------------- completion, receipts
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete_check(check_id,gen_random_uuid(),'sent',201,NULL)),'false','a stale lease cannot complete a check') FROM c3;
SELECT pg_temp.expect_error($$SELECT pool_platform_alerts.complete_check(1,gen_random_uuid(),'retry',503,NULL)$$,'invalid_outcome');
SELECT pool_platform_alerts.complete_check(check_id,lease_token,'sent',201,NULL) FROM c1;
SELECT pool_platform_alerts.complete_check(check_id,lease_token,'sent',201,NULL) FROM c3;
SELECT pool_platform_alerts.complete_check(check_id,lease_token,'sent',201,NULL) FROM c4;
SELECT pool_platform_alerts.complete_check(check_id,lease_token,'failed',503,'server-503') FROM c5;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete_check(check_id,lease_token,'sent',201,NULL)),'false','a lease completes once') FROM c3;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_check(pg_temp.ack(99),'received',false)),'false','an unknown receipt is ignored');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_check('xyz','received',false)),'false','a malformed receipt is ignored');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_check(pg_temp.ack(3),'deleted',false)),'false','only received and opened exist');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_check(pg_temp.ack(5),'received',false)),'false','no receipt for a check that was not sent');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_test(pg_temp.ack(3),'received')),'false','a check value is not a member''s test');
SELECT pool_platform_alerts.ack_check(pg_temp.ack(1),'received',NULL), pool_platform_alerts.ack_check(pg_temp.ack(1),'opened',NULL);
SELECT pool_platform_alerts.ack_check(pg_temp.ack(3),'received',false), pool_platform_alerts.ack_check(pg_temp.ack(3),'opened',NULL);
SELECT pool_platform_alerts.ack_check(pg_temp.ack(4),'received',true), pool_platform_alerts.ack_check(pg_temp.ack(4),'received',false);
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_build_array(pg_temp.check_row(pg_temp.ack(1)),pg_temp.check_row(pg_temp.ack(3)),pg_temp.check_row(pg_temp.ack(4)),pg_temp.check_row(pg_temp.ack(5))),
  '[{"kind":"test","sent":true,"state":"sent","repeat":false,"opened":true,"status":201,"verdict":null,"received":true,"scenario":"test"},
    {"kind":"results_final","sent":true,"state":"sent","repeat":false,"opened":true,"status":201,"verdict":null,"received":true,"scenario":"release"},
    {"kind":"results_final","sent":true,"state":"sent","repeat":true,"opened":false,"status":201,"verdict":null,"received":true,"scenario":"repeat"},
    {"kind":"results_corrected","sent":false,"state":"failed","repeat":null,"opened":false,"status":503,"verdict":null,"received":false,"scenario":"correction"}]',
  'accepted, received (and whether it repeated an identical alert; the first receipt decides), opened');

-- ----------------------------------------------------------------------------------------- the owner's list, verdicts
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.recent_checks()::text ~ '(googleapis|apple\.com|alice|bob|mallory|AAAAAAAA|e2e-alpha|Alpha Pickem)'),'false',
  'the owner''s check list holds no endpoint, key, account or pool');
SELECT pg_temp.expect_equal((SELECT jsonb_agg(e->>'scenario' ORDER BY (e->>'id')::bigint) FROM jsonb_array_elements(pool_platform_alerts.recent_checks()) e),
  '["test","release","release","repeat","correction","test"]','every check of the last 48 hours, newest first in the list');
SELECT pg_temp.expect_equal((SELECT e - 'id' - 'code' - 'created_at' - 'sent_at' - 'received_at' - 'opened_at' FROM jsonb_array_elements(pool_platform_alerts.recent_checks()) e
    WHERE e->>'scenario'='repeat'),
  '{"week":9,"state":"sent","season":2026,"platform":"android","revision":2,"last_error":null,"owner_note":null,"last_status":201,"pushService":"fcm",
    "confirmed_at":null,"owner_result":null,"requested_by":"owner-token","received_repeat":true,"scenario":"repeat"}','the fields the Maintenance Center reads');
SELECT pg_temp.expect_equal(pool_platform_alerts.confirm_check(check_id,'pass','auto: received and opened',  'owner-token'),
  jsonb_build_object('id',check_id,'received',true,'opened',true),'the owner''s verdict') FROM c3;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.confirm_check(999999,'pass',NULL,'owner-token') IS NULL),'true','an unknown check');
SELECT pg_temp.expect_error($$SELECT pool_platform_alerts.confirm_check(1,'maybe',NULL,'owner-token')$$,'invalid_check_verdict');
SELECT pool_platform_alerts.confirm_check(check_id,'fail',E'line\nbreak <b>',  'owner-token') FROM c5;
SELECT pg_temp.expect_equal((SELECT jsonb_build_object('result',e->'owner_result','note',e->'owner_note') FROM jsonb_array_elements(pool_platform_alerts.recent_checks()) e
    WHERE e->>'scenario'='correction'),'{"note":"line break <b>","result":"fail"}','a note keeps no control character');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','each verdict is in the audit log') FROM pool_platform_alerts.audit_log WHERE action='device-check-verdict';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'6','each check handed out is in the audit log') FROM pool_platform_alerts.audit_log WHERE action='device-check';

-- A receipt older than a day proves nothing and is ignored.
UPDATE pool_platform_alerts.checks SET created_at=clock_timestamp()-interval '25 hours',received_at=NULL WHERE ack_sha256=pg_temp.ack(1);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.ack_check(pg_temp.ack(1),'received',false)),'false','a day-old receipt is ignored');
RESET ROLE;

-- ------------------------------------------------------------------------------------------------- daily limit
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
INSERT INTO pool_platform_alerts.checks (device_id,auth_user_id,platform,push_service,ack_sha256,scenario,kind,state,requested_by,created_at)
SELECT (SELECT alice_ios FROM ids),'alice','ios','apple',pg_temp.ack(200+g),'test','test','sent','owner-token',clock_timestamp()-interval '2 hours'
FROM generate_series(1,59) g;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','the sixtieth check of the day is allowed') FROM pool_platform_alerts.lease_check((SELECT alice_ios FROM ids),'test',pg_temp.ack(9),'owner-token');
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds' WHERE ack_sha256=pg_temp.ack(9);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_ios FROM ids)||$$','test','$$||pg_temp.ack(10)||$$','owner-token')$$,'check_rate_limited');
RESET ROLE;

-- ------------------------------------------------------------------------- a shared browser, a request that ran out
-- bob signs in on alice's Android browser and enrolls it: alice's request no longer lists it, so no check reaches it.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'CCCCCCCCCCCCCCCCCCCCCC');
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '10 seconds';
CREATE TEMP TABLE shared_code ON COMMIT DROP AS SELECT pool_platform_alerts.device_code((SELECT alice_android FROM ids)) AS code;
GRANT SELECT ON shared_code TO pool_platform_alerts_sender;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb((SELECT count(*) FROM jsonb_array_elements(pool_platform_alerts.check_candidates()) e
  WHERE e->>'code'=(SELECT code FROM shared_code))),'0','a browser enrolled by someone else leaves the list');
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT alice_android FROM ids)||$$','test','$$||pg_temp.ack(11)||$$','owner-token')$$,'device_not_enrolled');
RESET ROLE;
-- A request older than 24 hours lists nothing.
UPDATE pool_platform_alerts.check_requests SET requested_at=clock_timestamp()-interval '25 hours' WHERE device_id=(SELECT bob FROM ids);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_error($$SELECT * FROM pool_platform_alerts.lease_check('$$||(SELECT bob FROM ids)||$$','test','$$||pg_temp.ack(12)||$$','owner-token')$$,'device_not_enrolled');
-- The push service says the iPhone unsubscribed: the device is expired and leaves the list.
RESET ROLE;
UPDATE pool_platform_alerts.checks SET created_at=created_at-interval '1 day' WHERE device_id=(SELECT alice_ios FROM ids);
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE c7 ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease_check((SELECT alice_ios FROM ids),'release',pg_temp.ack(13),'owner-token');
SELECT pool_platform_alerts.complete_check(check_id,lease_token,'expired',410,'gone-410') FROM c7;
SELECT pg_temp.expect_equal(to_jsonb(jsonb_array_length(pool_platform_alerts.check_candidates())),'1','only dora''s phone is still listed: reassigned, out-of-time and gone devices left');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(status),'"expired"','a gone device is expired by its check') FROM pool_platform_alerts.devices WHERE id=(SELECT alice_ios FROM ids);

-- Turning alerts off removes the device and, with it, its requests and checks; status() is untouched by this release.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_remove_device(pg_temp.endpoint('alice'));
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb((SELECT count(*) FROM pool_platform_alerts.checks WHERE device_id=(SELECT alice_android FROM ids))
  + (SELECT count(*) FROM pool_platform_alerts.check_requests WHERE device_id=(SELECT alice_android FROM ids))),'0','a removed device takes its checks with it');
SELECT pg_temp.expect_equal(pool_platform_alerts.status()->'tests7d'->'requested','0','members'' own tests are counted apart from the owner''s checks');

-- Records older than 30 days are removed when the next check is handed out.
UPDATE pool_platform_alerts.checks SET created_at=clock_timestamp()-interval '31 days';
UPDATE pool_platform_alerts.devices SET status='active' WHERE id=(SELECT alice_ios FROM ids);
UPDATE pool_platform_alerts.check_requests SET requested_at=clock_timestamp() WHERE device_id=(SELECT alice_ios FROM ids);
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT count(*) FROM pool_platform_alerts.lease_check((SELECT alice_ios FROM ids),'test',pg_temp.ack(14),'owner-token');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','only the new check is left') FROM pool_platform_alerts.checks;

-- A few accounts cannot crowd the owner's phones out of the list: at most the 3 newest requests of each account, and
-- the 50 newest in all, are listed.
DELETE FROM pool_platform_alerts.check_requests;
UPDATE pool_platform_alerts.settings SET max_devices_per_user=10;
INSERT INTO neon_auth."user" SELECT 'flood'||g,'flood'||g||'@e2e.invalid',true,false FROM generate_series(1,20) g;
SET LOCAL ROLE authenticated;
DO $flood$ BEGIN
  FOR g IN 1..20 LOOP FOR d IN 1..5 LOOP
    PERFORM pg_temp.as_user('flood'||g);
    PERFORM public.pool_platform_alerts_register_device(pg_temp.endpoint('flood'||g||'-'||d),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
  END LOOP; END LOOP;
END $flood$;
RESET ROLE;
INSERT INTO pool_platform_alerts.check_requests (device_id, auth_user_id, platform, requested_at)
SELECT d.id, d.auth_user_id, 'android', clock_timestamp() - make_interval(secs => row_number() OVER (ORDER BY d.endpoint)) FROM pool_platform_alerts.devices d WHERE d.auth_user_id LIKE 'flood%';
CREATE TEMP TABLE listed ON COMMIT DROP AS SELECT d.auth_user_id FROM jsonb_array_elements(pool_platform_alerts.check_candidates()) e
  JOIN pool_platform_alerts.devices d ON pool_platform_alerts.device_code(d.id)=e->>'code';
SELECT pg_temp.expect_equal(jsonb_build_object('listed',(SELECT count(*) FROM listed),'requests',(SELECT count(*) FROM pool_platform_alerts.check_requests),
  'mostPerAccount',(SELECT max(n) FROM (SELECT count(*) n FROM listed GROUP BY auth_user_id) x)),
  '{"listed":50,"requests":100,"mostPerAccount":3}','100 requests from 20 accounts: 50 listed, never more than 3 of one account');

ROLLBACK;
\echo POOL_ALERTS_DEVICE_CHECKS_FIXTURE_PASS
