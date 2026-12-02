\set ON_ERROR_STOP on
-- Disposable PostgreSQL ONLY, in a database named pool_e2e* prepared by tests/e2e/final-results-e2e-db-fixture.sql and
-- tests/fixtures/deployed/qa-submission-paths-20261112.sql (run-pool-alerts-fixtures.sh does both). The Commissioner
-- Workspace and migrations/20261127_pool_alerts.sql are applied first; every check then runs in one transaction that
-- is rolled back.
--
-- Two tenants: Alpha (commissioners commish_alpha and cocommish_alpha; participants alice and bob in the Pick'em pool;
-- a second Alpha pool with no participants) and Beta (owner commish_beta; participant carol in the Survivor pool).
-- mallory belongs to nothing.
\ir commissioner-workspace-schema.sql
\ir ../../migrations/20261127_pool_alerts.sql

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
-- Reads the test needs and no browser or sender may make (owner context).
CREATE FUNCTION pg_temp.deliveries(p_kind text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('user',d.auth_user_id,'state',d.state,'error',d.last_error) ORDER BY d.auth_user_id,d.id),'[]')
  FROM pool_platform_alerts.deliveries d JOIN pool_platform_alerts.events e ON e.id=d.event_id WHERE e.kind=p_kind
$$;
CREATE FUNCTION pg_temp.users_of(p_event bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT COALESCE(jsonb_agg(d.auth_user_id ORDER BY d.auth_user_id),'[]') FROM pool_platform_alerts.deliveries d WHERE d.event_id=p_event
$$;
CREATE FUNCTION pg_temp.last_event(p_kind text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT max(id) FROM pool_platform_alerts.events WHERE kind=p_kind
$$;
CREATE FUNCTION pg_temp.endpoint(p_name text) RETURNS text LANGUAGE sql AS $$
  SELECT 'https://fcm.googleapis.com/fcm/send/'||p_name||':APA91b'||repeat('x',60)
$$;
CREATE FUNCTION pg_temp.key() RETURNS text LANGUAGE sql AS $$ SELECT 'B'||repeat('A',86) $$;
CREATE FUNCTION pg_temp.as_user(p_uid text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('test.uid',p_uid,true); END $$;
CREATE FUNCTION pg_temp.same_set(a jsonb,b jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT to_jsonb(a @> b AND b @> a) $$;

\set alpha b0000000-0000-4000-8000-000000000001
\set alpha_other b0000000-0000-4000-8000-000000000003
\set beta b0000000-0000-4000-8000-000000000002
\set alpha_season c0000000-0000-4000-8000-000000000001

INSERT INTO neon_auth."user" VALUES
 ('bob','bob@e2e.invalid',true,false),('carol','carol@e2e.invalid',true,false),('mallory','mallory@e2e.invalid',true,false);
INSERT INTO public.pool_platform_workspace_staff(pool_id,auth_user_id,role,revision) VALUES
 (:'alpha','workspace_helper','assistant',1),(:'alpha','workspace_linked','viewer',1);

-- ------------------------------------------------------------------------------------------------ who may do what
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no alerts table, sequence or schema is reachable from a browser role')
FROM (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN (VALUES ('anonymous'),('authenticated'),('pool_platform_alerts_sender')) r(role)
      WHERE n.nspname='pool_platform_alerts' AND c.relkind IN ('r','S')
        AND (has_table_privilege(r.role,c.oid,'SELECT') OR has_table_privilege(r.role,c.oid,'INSERT') OR has_table_privilege(r.role,c.oid,'UPDATE') OR has_table_privilege(r.role,c.oid,'DELETE'))
      UNION ALL SELECT 1 WHERE has_schema_privilege('anonymous','pool_platform_alerts','USAGE') OR has_schema_privilege('authenticated','pool_platform_alerts','USAGE')) x;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','every browser RPC is callable when signed in and never when signed out')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname LIKE 'pool_platform_alerts_%'
  AND (has_function_privilege('anonymous',p.oid,'EXECUTE') OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
       OR has_function_privilege('pool_platform_alerts_sender',p.oid,'EXECUTE'));
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'8','eight browser RPCs')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'pool_platform_alerts_%';
SELECT pg_temp.expect_equal(jsonb_agg(p.proname ORDER BY p.proname),
  '["complete","finish_run","housekeeping","identity","is_dispatcher","lease","plan","retry_failed","set_sending","start_run","status"]',
  'the sender may run exactly its own functions, and no browser role may run any of them')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='pool_platform_alerts' AND has_function_privilege('pool_platform_alerts_sender',p.oid,'EXECUTE')
  AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT has_function_privilege('anonymous',p.oid,'EXECUTE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no internal helper (membership, preference, capture) is executable by any client role')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN (VALUES ('anonymous'),('authenticated'),('pool_platform_alerts_sender')) r(role)
WHERE n.nspname='pool_platform_alerts' AND p.proname IN ('is_member','wants','text_ok','member_pools','capture_week','capture_result')
  AND has_function_privilege(r.role,p.oid,'EXECUTE');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','the sender role cannot read or change any pool table')
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'pool_platform_%'
  AND (has_table_privilege('pool_platform_alerts_sender',c.oid,'SELECT') OR has_table_privilege('pool_platform_alerts_sender',c.oid,'UPDATE'));
SELECT pg_temp.expect_equal(to_jsonb(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolinherit),'false',
  'the sender role cannot log in until the owner allows it, and holds no special right')
FROM pg_roles WHERE rolname='pool_platform_alerts_sender';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','sealed picks: no alerts function so much as names submissions, picks or entry names')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE (n.nspname='pool_platform_alerts' OR p.proname LIKE 'pool_platform_alerts_%')
  AND (p.prosrc ~* 'pool_platform_submissions' OR p.prosrc ~* 'submission_audit' OR p.prosrc ~* 'e\.display_name' OR p.prosrc ~* 'payload->');

-- -------------------------------------------------------------------------------------- auth_required comes first
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_config()','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_register_device(NULL,NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_remove_device(NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_my_settings(NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_set_preferences(NULL,NULL,NULL,NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_post_announcement(NULL,NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_withdraw_announcement(NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_alerts_announcements(NULL)','auth_required');
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_config()->'available','false','alerts are unavailable until the owner records environment and key');
RESET ROLE;

-- The first plan records where history ends: nothing that happened before alerts were switched on is announced.
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(pool_platform_alerts.plan(200)->'baseline','true','first plan is the baseline');
RESET ROLE;
UPDATE pool_platform_alerts.settings SET environment='test',vapid_public_key=pg_temp.key();

-- ----------------------------------------------------------------------------------------------------- enrollment
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_config(),jsonb_build_object('available',true,'vapidPublicKey',pg_temp.key()),'config for a signed-in member');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_register_device('https://push.example.com/abcdefghijklmnopqrstu','$$||pg_temp.key()||$$','AAAAAAAAAAAAAAAAAAAAAA')$$,'invalid_push_subscription');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_register_device('http://fcm.googleapis.com/fcm/send/abcdefghijk','$$||pg_temp.key()||$$','AAAAAAAAAAAAAAAAAAAAAA')$$,'invalid_push_subscription');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_register_device('$$||pg_temp.endpoint('alice')||$$','AAAA','AAAAAAAAAAAAAAAAAAAAAA')$$,'invalid_push_subscription');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA'),'{"enrolled":true}','alice enrolls her phone without any other step');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'BBBBBBBBBBBBBBBBBBBBBB'),'{"enrolled":true}','enrolling again refreshes the same device');
SELECT pg_temp.as_user('bob');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('bob'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('carol');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('carol'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_remove_device(pg_temp.endpoint('bob')),'{"removed":false}','carol cannot remove bob''s device');
SELECT pg_temp.as_user('commish_alpha');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('commish-alpha'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('mallory');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('mallory'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.as_user('workspace_linked');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('viewer'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
RESET ROLE;
UPDATE pool_platform_alerts.settings SET max_devices_per_user=2;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('mallory');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('mallory-2'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_register_device('$$||pg_temp.endpoint('mallory-3')||$$','$$||pg_temp.key()||$$','AAAAAAAAAAAAAAAAAAAAAA')$$,'device_limit_reached');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_remove_device(pg_temp.endpoint('mallory-2')),'{"removed":true}','a member removes her own device');
RESET ROLE;
UPDATE pool_platform_alerts.settings SET max_devices_per_user=8;
-- Every device was enrolled well before anything below happens (a device never hears about what preceded it).
UPDATE pool_platform_alerts.devices SET created_at=clock_timestamp()-interval '1 hour';

-- ------------------------------------------------------------------------------------- membership and preferences
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_alerts_my_settings(pg_temp.endpoint('alice')),'$.pools[*].slug'),
  '["e2e-alpha-pickem"]','alice sees only the pool she plays in');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_my_settings(pg_temp.endpoint('alice'))->'deviceEnrolled','true','her device is enrolled');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_my_settings(pg_temp.endpoint('bob'))->'deviceEnrolled','false','another account''s device is not hers');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_set_preferences('b0000000-0000-4000-8000-000000000002',false,NULL,NULL,NULL)$$,'pool_not_found');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_set_preferences('b0000000-0000-4000-8000-000000000099',false,NULL,NULL,NULL)$$,'pool_not_found');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_set_preferences('b0000000-0000-4000-8000-000000000003',false,NULL,NULL,NULL)$$,'pool_not_found');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_set_preferences(:'alpha',false,NULL,NULL,NULL),
  jsonb_build_object('poolId',:'alpha','weekOpen',false,'picksVisible',true,'results',true,'announcements',true),'alice turns week-open alerts off for her pool');
SELECT pg_temp.as_user('carol');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_set_preferences('b0000000-0000-4000-8000-000000000001',NULL,NULL,NULL,false)$$,'pool_not_found');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_announcements('b0000000-0000-4000-8000-000000000001')$$,'pool_not_found');
SELECT pg_temp.as_user('commish_alpha');
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_alerts_my_settings(NULL),'$.pools[*].slug'),
  '["e2e-alpha-secondary","e2e-alpha-pickem"]','tenant staff see every pool of their tenant and no other (by name)');
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_alerts_my_settings(NULL),'$.pools[*].staff'),'[true,true]','as staff');
SELECT pg_temp.as_user('commish_beta');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_set_preferences('b0000000-0000-4000-8000-000000000001',NULL,NULL,NULL,false)$$,'pool_not_found');
SELECT pg_temp.as_user('mallory');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_my_settings(NULL)->'pools','[]','someone in no pool sees no pool');

-- ---------------------------------------------------------------------------------------------------- announcements
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Hello all','Participants cannot post')$$,'announcement_not_allowed');
SELECT pg_temp.as_user('workspace_helper');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Hello all','Assistants cannot post')$$,'announcement_not_allowed');
SELECT pg_temp.as_user('workspace_linked');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Hello all','Viewers cannot post')$$,'announcement_not_allowed');
SELECT pg_temp.as_user('commish_beta');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Hello all','Another tenant cannot post')$$,'announcement_not_allowed');
SELECT pg_temp.as_user('commish_alpha');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Hi','too short a title')$$,'invalid_announcement');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Bad'||chr(8238)||'title','direction override')$$,'invalid_announcement');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Two'||chr(10)||'lines','a title is one line')$$,'invalid_announcement');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','Week 12 reminder','')$$,'invalid_announcement');
SELECT public.pool_platform_alerts_post_announcement(:'alpha','Week 12 reminder','Picks lock Sunday at 1 PM.'||chr(10)||'Good luck!');
RESET ROLE;
SELECT pg_temp.expect_equal(pg_temp.deliveries('announcement'),'[]','nothing is delivered before the sender plans');

-- ------------------------------------------------------------------------------- planning: only members who want it
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(pool_platform_alerts.plan(200)->'deliveries','4','one delivery per enrolled device of an Alpha member');
RESET ROLE;
SELECT pg_temp.expect_equal(pg_temp.users_of(pg_temp.last_event('announcement')),'["alice","bob","commish_alpha","workspace_linked"]',
  'Alpha participants and staff (a viewer too); never Beta''s carol or mallory');

-- Sending off: nothing is handed out.
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','sending starts switched off') FROM pool_platform_alerts.lease(50,120);
SELECT pool_platform_alerts.set_sending(true,'fixture');
RESET ROLE;

-- Between planning and sending: bob's entry is archived (no longer a member), the viewer's role is taken away.
UPDATE public.pool_platform_entries SET status='archived' WHERE owner_auth_user_id='bob';
UPDATE public.pool_platform_workspace_staff SET role=NULL,revision=2 WHERE auth_user_id='workspace_linked';
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE leased ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease(50,120);
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','only the members who still belong are handed out') FROM leased;
SELECT pg_temp.expect_equal(pg_temp.deliveries('announcement'),
  '[{"user":"alice","error":null,"state":"sending"},{"user":"bob","error":"not-a-member","state":"cancelled"},{"user":"commish_alpha","error":null,"state":"sending"},{"user":"workspace_linked","error":"not-a-member","state":"cancelled"}]',
  'revocation is enforced at send time');
SELECT pg_temp.expect_equal(jsonb_agg(DISTINCT payload),'[{"v":1,"kind":"announcement","name":"E2E Alpha Pickem","pool":"e2e-alpha-pickem"}]',
  'the lock screen gets the kind and the pool, never the announcement text') FROM leased;
SELECT pg_temp.expect_equal(to_jsonb(bool_and(urgency='high' AND ttl BETWEEN 60 AND 86400 AND topic ~ '^[0-9a-f]{32}$')),'true','push options') FROM leased;

-- Completion only lands with the lease that handed it out.
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.complete(l.delivery_id,gen_random_uuid(),'sent',201,NULL,NULL)),'false','a stale lease cannot complete')
FROM leased l LIMIT 1;
SELECT pg_temp.expect_equal(to_jsonb(bool_and(pool_platform_alerts.complete(l.delivery_id,l.lease_token,'sent',201,NULL,NULL))),'true','sent') FROM leased l;
RESET ROLE;
DROP TABLE leased;

-- -------------------------------------------------------------- week opened, deadline passed, results, other tenant
UPDATE public.pool_platform_entries SET status='active' WHERE owner_auth_user_id='bob';
INSERT INTO public.pool_platform_weeks(id,season_id,week,status,deadline_at,config) VALUES
 ('d0000000-0000-4000-8000-000000000014',:'alpha_season',14,'draft',now()+interval '3 days','{}'),
 ('d0000000-0000-4000-8000-000000000015',:'alpha_season',15,'open',clock_timestamp()-interval '10 minutes','{}');
UPDATE public.pool_platform_weeks SET status='open' WHERE id='d0000000-0000-4000-8000-000000000014';
INSERT INTO public.pool_platform_week_result_revisions(week_id,revision,results,source_sha256,attested_by_auth_user_id) VALUES
 ('d0000000-0000-4000-8000-000000000013',1,'{}',repeat('a',64),'commish_alpha');
INSERT INTO public.pool_platform_week_result_revisions(week_id,revision,results,source_sha256,attested_by_auth_user_id,correction_reason) VALUES
 ('d0000000-0000-4000-8000-000000000013',2,'{}',repeat('b',64),'commish_alpha','Corrected the Sunday night score');
INSERT INTO public.pool_platform_weeks(id,season_id,week,status,deadline_at,config) VALUES
 ('d0000000-0000-4000-8000-000000000110','c0000000-0000-4000-8000-000000000002',10,'draft',now()+interval '4 days','{}');
UPDATE public.pool_platform_weeks SET status='open' WHERE id='d0000000-0000-4000-8000-000000000110';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(pool_platform_alerts.plan(200)-'more'-'baseline','{"stale":0,"events":6,"deadlines":1,"deliveries":14,"superseded":3}',
  'weeks 14 and 15 opened, week 15''s deadline passed, two result revisions (the first superseded), a Beta week opened');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','a future deadline is not an event: picks stay sealed')
FROM pool_platform_alerts.events WHERE kind='picks_visible' AND week_id='d0000000-0000-4000-8000-000000000014';
SELECT pg_temp.expect_equal(pg_temp.users_of(e.id),'["bob","commish_alpha"]','alice turned week-open alerts off for this pool')
FROM pool_platform_alerts.events e WHERE e.kind='week_open' AND e.week_id='d0000000-0000-4000-8000-000000000014';
SELECT pg_temp.expect_equal(pg_temp.users_of(e.id),'["alice","bob","commish_alpha"]','picks visible after the deadline')
FROM pool_platform_alerts.events e WHERE e.kind='picks_visible';
SELECT pg_temp.expect_equal(pg_temp.users_of(e.id),'["carol"]','a Beta week reaches Beta''s member only (commish_beta enrolled no device)')
FROM pool_platform_alerts.events e WHERE e.week_id='d0000000-0000-4000-8000-000000000110';
SET LOCAL ROLE pool_platform_alerts_sender;
CREATE TEMP TABLE leased ON COMMIT DROP AS SELECT * FROM pool_platform_alerts.lease(50,120);
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','superseded results are never handed out')
FROM pool_platform_alerts.deliveries d JOIN pool_platform_alerts.events e ON e.id=d.event_id WHERE e.result_revision=1 AND d.state<>'cancelled';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'11','eleven current deliveries handed out') FROM leased;
SELECT pg_temp.expect_equal(pg_temp.same_set(jsonb_agg(DISTINCT l.payload),
  '[{"v":1,"kind":"week_open","name":"E2E Beta Survivor","pool":"e2e-beta-survivor","week":10,"season":2026},'
  '{"v":1,"kind":"week_open","name":"E2E Alpha Pickem","pool":"e2e-alpha-pickem","week":14,"season":2026},'
  '{"v":1,"kind":"week_open","name":"E2E Alpha Pickem","pool":"e2e-alpha-pickem","week":15,"season":2026},'
  '{"v":1,"kind":"picks_visible","name":"E2E Alpha Pickem","pool":"e2e-alpha-pickem","week":15,"season":2026},'
  '{"v":1,"kind":"results_corrected","name":"E2E Alpha Pickem","pool":"e2e-alpha-pickem","week":13,"season":2026,"revision":2}]'),'true',
  'every payload: kind, pool, season, week (and result revision); no pick, entry, name or score') FROM leased l;
CREATE TEMP TABLE carol_lease ON COMMIT DROP AS SELECT l.* FROM leased l JOIN pool_platform_alerts.deliveries d ON d.id=l.delivery_id WHERE d.auth_user_id='carol';
GRANT SELECT ON carol_lease TO pool_platform_alerts_sender;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(bool_and(pool_platform_alerts.complete(l.delivery_id,l.lease_token,'expired',410,'gone-410',NULL))),'true','410')
FROM carol_lease l;
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(status),'"expired"','a 410 expires the device') FROM pool_platform_alerts.devices WHERE auth_user_id='carol';
DROP TABLE leased;

-- ------------------------------------------------------------------- a shared browser, a withdrawal, a banned account
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('commish_alpha');
SELECT public.pool_platform_alerts_post_announcement(:'alpha','Payment reminder','Please settle up before week 15.');
RESET ROLE;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pool_platform_alerts.plan(200);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('carol');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_register_device(pg_temp.endpoint('alice'),pg_temp.key(),'CCCCCCCCCCCCCCCCCCCCCC'),'{"enrolled":true}',
  'carol signs in on alice''s browser and enrolls it');
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_my_settings(pg_temp.endpoint('alice'))->'deviceEnrolled','false','the browser is no longer alice''s');
RESET ROLE;
UPDATE neon_auth."user" SET banned=true WHERE id='bob';
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','only the commissioner''s own device still gets the payment reminder') FROM pool_platform_alerts.lease(50,120);
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_agg(jsonb_build_object('user',d.auth_user_id,'state',d.state,'error',d.last_error) ORDER BY d.auth_user_id),
  '[{"user":"alice","error":"device-reassigned","state":"cancelled"},{"user":"bob","error":"not-a-member","state":"cancelled"},{"user":"commish_alpha","error":null,"state":"sending"}]',
  'the previous account''s alert never reaches a browser someone else enrolled; a banned account gets nothing')
FROM pool_platform_alerts.deliveries d WHERE d.event_id=pg_temp.last_event('announcement');

-- A sender crashed while contacting the commissioner's phone (its lease ran out), and before the next cycle someone else
-- enrolled that browser: the retry is not handed out, because the device no longer belongs to the member it was for.
UPDATE pool_platform_alerts.deliveries SET lease_until=clock_timestamp()-interval '1 second' WHERE state='sending' AND auth_user_id='commish_alpha';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('cocommish_alpha');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('commish-alpha'),pg_temp.key(),'DDDDDDDDDDDDDDDDDDDDDD');
RESET ROLE;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','an expired lease on a browser someone else now owns is not retried') FROM pool_platform_alerts.lease(50,120);
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_build_object('open',count(*) FILTER (WHERE state IN ('pending','retry','sending')),
    'deviceChanged',count(*) FILTER (WHERE state='cancelled' AND last_error='device-changed')),'{"open":0,"deviceChanged":5}',
  'all five crashed deliveries on that browser are closed as device-changed')
FROM pool_platform_alerts.deliveries WHERE auth_user_id='commish_alpha';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('commish_alpha');
SELECT public.pool_platform_alerts_register_device(pg_temp.endpoint('commish-alpha-2'),pg_temp.key(),'AAAAAAAAAAAAAAAAAAAAAA');
RESET ROLE;
UPDATE pool_platform_alerts.devices SET created_at=clock_timestamp()-interval '1 hour' WHERE auth_user_id='commish_alpha';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('commish_alpha');
SELECT public.pool_platform_alerts_post_announcement(:'alpha','Typo fixed','This one will be withdrawn.');
RESET ROLE;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pool_platform_alerts.set_sending(false,'fixture');
SELECT pool_platform_alerts.plan(200);
RESET ROLE;
CREATE TEMP TABLE typo ON COMMIT DROP AS SELECT id FROM pool_platform_alerts.announcements WHERE title='Typo fixed';
GRANT SELECT ON typo TO authenticated;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('commish_beta');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_alerts_withdraw_announcement(%L,%L)',:'alpha',(SELECT id FROM typo)),'announcement_not_allowed');
SELECT pg_temp.as_user('cocommish_alpha');
SELECT pg_temp.expect_equal(public.pool_platform_alerts_withdraw_announcement(:'alpha',(SELECT id FROM typo)),'{"withdrawn":true}','a co-commissioner withdraws it');
SELECT pg_temp.as_user('alice');
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_alerts_announcements(:'alpha'),'$[*].title'),'["Payment reminder","Week 12 reminder"]',
  'members read announcements in the app; a withdrawn one is gone');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','a withdrawn announcement is never sent')
FROM pool_platform_alerts.deliveries d JOIN pool_platform_alerts.events e ON e.id=d.event_id JOIN typo t ON t.id=e.announcement_id
WHERE d.state NOT IN ('cancelled');

-- --------------------------------------------------------------------------------------- rate limit, dispatch, status
UPDATE pool_platform_alerts.settings SET max_announcements_per_pool_per_day=3;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('commish_alpha');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_post_announcement('b0000000-0000-4000-8000-000000000001','One too many','Limit reached')$$,'announcement_limit_reached');
RESET ROLE;
SET LOCAL ROLE pool_platform_alerts_sender;
SELECT pg_temp.expect_equal(jsonb_build_array(pool_platform_alerts.is_dispatcher('commish_alpha'),pool_platform_alerts.is_dispatcher('workspace_helper'),
  pool_platform_alerts.is_dispatcher('alice'),pool_platform_alerts.is_dispatcher('workspace_linked'),pool_platform_alerts.is_dispatcher('mallory'),
  pool_platform_alerts.is_dispatcher(NULL)),'[true,true,false,false,false,false]','only people who run a pool may ask for an immediate cycle');
SELECT pg_temp.expect_equal(to_jsonb(pool_platform_alerts.status()::text ~ '(fcm\.googleapis|alice|carol|mallory|Payment|reminder)'),'false',
  'status holds counts and states only');
SELECT pg_temp.expect_equal(pool_platform_alerts.identity()->'environment','"test"','identity names the environment');
SELECT pg_temp.expect_error('SELECT count(*) FROM pool_platform_alerts.devices','permission denied for table devices');
SELECT pg_temp.expect_error('SELECT count(*) FROM public.pool_platform_submissions','permission denied for table pool_platform_submissions');
SELECT pg_temp.expect_error($$SELECT pool_platform_alerts.is_member('b0000000-0000-4000-8000-000000000001','alice')$$,'permission denied for function is_member');
SELECT pg_temp.expect_error($$SELECT public.pool_platform_alerts_announcements('b0000000-0000-4000-8000-000000000001')$$,'permission denied for function pool_platform_alerts_announcements');
RESET ROLE;

-- A failing capture never blocks the pool: with the alerts tables gone the week still opens.
SAVEPOINT capture_fails_open;
INSERT INTO public.pool_platform_weeks(id,season_id,week,status,deadline_at,config) VALUES
 ('d0000000-0000-4000-8000-000000000016',:'alpha_season',16,'draft',now()+interval '9 days','{}');
ALTER TABLE pool_platform_alerts.events RENAME TO events_moved;
UPDATE public.pool_platform_weeks SET status='open' WHERE id='d0000000-0000-4000-8000-000000000016';
SELECT pg_temp.expect_equal(to_jsonb(status),'"open"','the week opened although alerts could not record it') FROM public.pool_platform_weeks WHERE id='d0000000-0000-4000-8000-000000000016';
ROLLBACK TO SAVEPOINT capture_fails_open;

ROLLBACK;
\echo POOL_ALERTS_FIXTURE_PASS
