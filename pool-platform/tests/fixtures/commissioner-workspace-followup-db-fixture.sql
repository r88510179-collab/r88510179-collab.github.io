\set ON_ERROR_STOP on
-- Disposable PostgreSQL ONLY, in a database named pool_e2e* prepared by tests/e2e/final-results-e2e-db-fixture.sql
-- and tests/fixtures/deployed/qa-submission-paths-20261112.sql.
--
-- Part 1 loads the workspace as the two 20261117 migrations left it and shows each defect that
-- 20261118_commissioner_workspace_followup.sql corrects. Part 2 applies that migration and checks the corrections,
-- who may do what (every workspace action for every kind of account), the participant operations, and that no pick,
-- week or tenant membership was touched by any of it.
\set followup 0
\ir commissioner-workspace-schema.sql
\ir ../../migrations/20261103_commissioner_draft_schedule.sql
\ir ../../migrations/20261104_phase9_verified_schedule_and_open.sql

INSERT INTO neon_auth."user" VALUES
 ('workspace_second','second@e2e.invalid',true,false),
 ('bob','bob@e2e.invalid',true,false);
-- A draft week for the schedule actions, and an entry the season replay has put out.
INSERT INTO public.pool_platform_weeks(id,season_id,week,status,deadline_at,config) VALUES
 ('d0000000-0000-4000-8000-000000000014','c0000000-0000-4000-8000-000000000001',14,'draft',now()+interval '20 days','{"games":[]}');
INSERT INTO public.pool_platform_entries(id,season_id,entry_code,display_name,status) VALUES
 ('e0000000-0000-4000-8000-000000000004','c0000000-0000-4000-8000-000000000001','A4','SYNTHETIC Eliminated','eliminated');

CREATE FUNCTION pg_temp.expect_equal(actual jsonb,expected jsonb,description text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION '%: expected %, got %',description,expected,actual;
  END IF;
END;
$$;
CREATE FUNCTION pg_temp.expect_error(statement text,expected text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RAISE EXCEPTION 'Expected %',expected;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM<>expected THEN RAISE; END IF;
END;
$$;
-- What one statement is answered, with nothing it did kept: 'ok', or the refusal's text.
CREATE FUNCTION pg_temp.outcome(statement text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE statement;
    RAISE EXCEPTION USING ERRCODE='ZZ001',MESSAGE='ok';
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM;
  END;
END;
$$;
-- The stale-write token of an entry, as the roster gives it to a client. Read as the table owner so that a check of
-- a refusal does not depend on what the refused account may read.
CREATE FUNCTION pg_temp.token(p_entry uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT to_jsonb(updated_at)#>>'{}' FROM public.pool_platform_entries WHERE id=p_entry
$$;
CREATE FUNCTION pg_temp.as_owner(statement text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v text;
BEGIN EXECUTE statement INTO v; RETURN v; END;
$$;
-- One invitation of an entry in a roster answer, found by address and state. Every invitation in this file is issued
-- inside one transaction and so at one instant: their order in the list is checked in the browser suite, where each
-- is a request of its own.
CREATE FUNCTION pg_temp.invitation(p_roster jsonb,p_entry text,p_email text,p_state text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT i FROM jsonb_array_elements(p_roster->'entries') e, jsonb_array_elements(e->'invitations') i
  WHERE e->>'id'=p_entry AND i->>'email'=p_email AND i->>'state'=p_state
$$;
CREATE FUNCTION pg_temp.fingerprint() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT md5(string_agg(x,'|' ORDER BY x)) FROM (
    SELECT 'sub:'||md5(s::text) AS x FROM public.pool_platform_submissions s
    UNION ALL SELECT 'week:'||md5(w::text) FROM public.pool_platform_weeks w
    UNION ALL SELECT 'member:'||md5(m::text) FROM public.pool_platform_memberships m
    UNION ALL SELECT 'result:'||md5(r::text) FROM public.pool_platform_week_result_revisions r) t
$$;

-- =====================================================================================================================
-- Part 1: the defects, on the workspace as 20261117 left it. Nothing here is kept.
-- =====================================================================================================================
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',0,
 '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":17},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}',
 repeat('a',64),'Synthetic NFL game book reference') IS NOT NULL AS seeded;
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'helper@e2e.invalid','scorekeeper',0) IS NOT NULL AS granted;

-- 1. A Pick reviewer reads the season standings, which carry week 9's finals, but is refused week 9's finals.
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_season_standings_snapshot('b0000000-0000-4000-8000-000000000001',2026)#>'{weeks,0,result,revision}',
 '1','before: a Pick reviewer reads the recorded finals inside the season standings');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_week_result_snapshot('d0000000-0000-4000-8000-000000000009')$q$,'week_not_found');

-- 2. A display name with a right-to-left override, and a reason with a line break, are stored.
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000003','Evil'||chr(8238)||'eman','active',
 pg_temp.token('e0000000-0000-4000-8000-000000000003')::timestamptz,'line one'||chr(10)||'line two')->'changed',
 'true','before: a name with a bidirectional override and a two-line reason are accepted');

-- 4. A pool role cannot be removed while the pool is paused.
SELECT pg_temp.as_owner($q$UPDATE public.pool_platform_pools SET status='paused' WHERE id='b0000000-0000-4000-8000-000000000001' RETURNING status$q$) AS pool_now;
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,NULL,1)$q$,'workspace_pool_inactive');
RESET ROLE;

-- 3. The audit tables can be emptied by their owner.
TRUNCATE public.pool_platform_workspace_staff_audit;
TRUNCATE public.pool_platform_workspace_entry_audit;
SELECT pg_temp.expect_equal(to_jsonb((SELECT count(*) FROM public.pool_platform_workspace_staff_audit)
 +(SELECT count(*) FROM public.pool_platform_workspace_entry_audit)),'0','before: TRUNCATE emptied both audit tables');
-- 5. There is no way to withdraw an invitation on its own.
SELECT pg_temp.expect_equal(to_jsonb(to_regprocedure('public.pool_platform_workspace_revoke_invite(uuid,uuid)') IS NULL),
 'true','before: no revocation function exists');
ROLLBACK;
\echo WORKSPACE_FOLLOWUP_DEFECTS_REPRODUCED

-- =====================================================================================================================
-- Part 2: the follow-up migration, unmodified, then the checks.
-- =====================================================================================================================
\ir ../../migrations/20261118_commissioner_workspace_followup.sql

BEGIN;
SELECT pg_temp.fingerprint() AS before_fingerprint \gset

-- ---- privileges and structure --------------------------------------------------------------------------------------
SELECT pg_temp.expect_equal(
 (SELECT jsonb_agg(p.proname ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
    AND p.proname ~ '^pool_platform_workspace_' AND has_function_privilege('authenticated',p.oid,'EXECUTE')),
 '["pool_platform_workspace_result_history","pool_platform_workspace_revoke_invite","pool_platform_workspace_roster","pool_platform_workspace_set_staff","pool_platform_workspace_staff_context","pool_platform_workspace_update_entry"]',
 'a signed-in account may call exactly the six workspace RPCs');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no workspace function is executable by anonymous or PUBLIC')
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname ~ '^pool_platform_workspace_'
  AND (has_function_privilege('anonymous',p.oid,'EXECUTE')
    OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0));
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','every SECURITY DEFINER workspace function pins its search_path with pg_temp last')
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname ~ '^pool_platform_workspace_' AND p.prosecdef
  AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c ~ '^search_path=.*pg_temp$');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'4','the four workspace tables are private: row security on, no policy, no grant')
FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN ('pool_platform_workspace_staff',
    'pool_platform_workspace_staff_audit','pool_platform_workspace_entry_audit','pool_platform_workspace_invite_audit')
  AND c.relrowsecurity AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid)
  AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  AND NOT has_table_privilege('anonymous',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0);
SELECT pg_temp.expect_equal(
 (SELECT jsonb_agg(t.tgname ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN (
    'public.pool_platform_workspace_staff_audit'::regclass,'public.pool_platform_workspace_entry_audit'::regclass,
    'public.pool_platform_workspace_invite_audit'::regclass)),
 '["pool_platform_workspace_entry_audit_immutable","pool_platform_workspace_entry_audit_no_truncate","pool_platform_workspace_invite_audit_immutable","pool_platform_workspace_invite_audit_no_truncate","pool_platform_workspace_staff_audit_immutable","pool_platform_workspace_staff_audit_no_truncate"]',
 'each audit table carries a row guard and a TRUNCATE guard');

-- ---- 2. text a person typed: what is refused and what is not ---------------------------------------------------------
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_workspace_text_ok(bad.t)),'false','refused text: '||bad.why)
FROM (VALUES
  (NULL,'null'),('two'||chr(10)||'lines','line feed'),('carriage'||chr(13)||'return','carriage return'),
  ('tab'||chr(9)||'here','tab'),('bell'||chr(7),'bell'),(chr(1)||'start','first control character'),('unit'||chr(31),'last C0 control'),
  ('delete'||chr(127),'DEL'),('next'||chr(133)||'line','C1 next line'),('last'||chr(159),'last C1 control'),
  ('line'||chr(8232)||'separator','line separator'),('paragraph'||chr(8233),'paragraph separator'),
  ('embed'||chr(8234),'left-to-right embedding'),('Evil'||chr(8238)||'eman','right-to-left override'),
  ('isolate'||chr(8294),'left-to-right isolate'),('pop'||chr(8297),'pop directional isolate'),
  ('   ','spaces only'),(chr(160)||chr(160),'no-break spaces only'),(chr(8203)||chr(8205)||chr(65279),'zero-width characters only')
) AS bad(t,why);
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_workspace_text_ok(good.t)),'true','accepted text: '||good.why)
FROM (VALUES
  ('Jordan','plain'),('O''Brien-Smith Jr.','punctuation'),('José Ñandú','accents'),('山田 太郎','CJK'),
  ('Team'||chr(160)||'Nine','a no-break space inside a name'),('family '||chr(128104)||chr(8205)||chr(128105)||chr(8205)||chr(128103),'an emoji joined with zero-width joiners'),
  (chr(1605)||chr(1740)||chr(8204)||chr(1582)||chr(1608)||chr(1575)||chr(1607)||chr(1605),'a Persian word with its zero-width non-joiner'),
  ('abc '||chr(8207)||chr(1513)||chr(1500)||chr(1493)||chr(1501),'a right-to-left mark before Hebrew'),
  (chr(32)||'x','the last character before the visible range is a space'),(chr(8239)||'x'||chr(8298),'the characters just outside the refused ranges')
) AS good(t,why);

SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000003',%L,'active',%L,'A reviewed reason')$q$,'Evil'||chr(8238)||'eman',pg_temp.token('e0000000-0000-4000-8000-000000000003')),'invalid_entry_name');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000003','A fine name','active',%L,%L)$q$,pg_temp.token('e0000000-0000-4000-8000-000000000003'),'line one'||chr(10)||'line two'),'workspace_invalid_entry_reason');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','CTRL1',%L)$q$,'New'||chr(10)||'Line'),'invalid_entry_name');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','CTRL2',%L)$q$,chr(160)),'invalid_entry_name');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.as_owner($q$SELECT display_name FROM public.pool_platform_entries WHERE id='e0000000-0000-4000-8000-000000000003'$q$)),
 '"SYNTHETIC Unclaimed"','a refused name changed nothing');
SELECT pg_temp.expect_equal(public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','jose1','  José Ñandú  ')->'display_name',
 '"José Ñandú"','an ordinary accented name is created, trimmed');
-- Entry codes are one per season whatever their case; display names may repeat and the code tells them apart.
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','JOSE1','Someone else')$q$,'duplicate_entry_code');
SELECT pg_temp.expect_equal(public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','JOSE2','José Ñandú')->'entry_code',
 '"JOSE2"','a second entry may carry the same display name under its own code');
RESET ROLE;

-- ---- who may do what: every action for every kind of account ------------------------------------------------------
-- Each statement is tried and whatever it did is undone, so the order of rows and accounts does not matter. A refusal
-- that names the reason (stale_result_revision, invalid_payload, ...) means the account WAS authorized and the request
-- was turned down for what it asked; commissioner_required, week_not_found, season_not_found and entry_not_owned are
-- the answers an account without that authority gets, the same as for something that does not exist.
CREATE TEMP TABLE matrix(n int,action text,statement text,viewer text,scorekeeper text,assistant text,revoked text,
  cocommish text,commish text,beta text,alice text,nobody text);
GRANT SELECT ON matrix TO authenticated;
INSERT INTO matrix VALUES
 (1,'open the pool',$q$SELECT public.pool_platform_commissioner_context('e2e-alpha-pickem')$q$,
   'ok','ok','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (2,'read the roster',$q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')$q$,
   'ok','ok','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (3,'read picks of a closed week',$q$SELECT public.pool_platform_week_projection_snapshot('d0000000-0000-4000-8000-000000000009')$q$,
   'week_not_found','ok','ok','week_not_found','ok','ok','week_not_found','ok','auth_required'),
 (4,'read recorded finals of a closed week',$q$SELECT public.pool_platform_week_result_snapshot('d0000000-0000-4000-8000-000000000009')$q$,
   'week_not_found','ok','ok','week_not_found','ok','ok','week_not_found','ok','auth_required'),
 (5,'read season standings',$q$SELECT public.pool_platform_season_standings_snapshot('b0000000-0000-4000-8000-000000000001',2026)$q$,
   'season_not_found','ok','ok','season_not_found','ok','ok','season_not_found','ok','auth_required'),
 (6,'read the final-score revisions and their evidence',$q$SELECT public.pool_platform_workspace_result_history('d0000000-0000-4000-8000-000000000009')$q$,
   'week_not_found','week_not_found','week_not_found','week_not_found','ok','ok','week_not_found','week_not_found','auth_required'),
 (7,'read the pool staff and role history',$q$SELECT public.pool_platform_workspace_staff_context('b0000000-0000-4000-8000-000000000001')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','commissioner_required','commissioner_required','auth_required'),
 (8,'add a participant entry',$q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','MATRIX1','Matrix entry')$q$,
   'commissioner_required','commissioner_required','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (9,'issue an invitation',$q$SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','second@e2e.invalid')$q$,
   'commissioner_required','commissioner_required','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (10,'revoke an invitation',$q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003')$q$,
   'commissioner_required','commissioner_required','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (11,'correct a name or change participation',$q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003','Matrix rename','inactive','%TOKEN%','Matrix probe reason')$q$,
   'commissioner_required','commissioner_required','ok','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (12,'assign a pool role',$q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'second@e2e.invalid','assistant',0)$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','commissioner_required','commissioner_required','auth_required'),
 (13,'record or correct final scores',$q$SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',2147483647,'{"2026_09_JAX_BAL":{"status":"final","away_score":1,"home_score":0},"2026_09_CIN_ATL":{"status":"final","away_score":1,"home_score":0}}',repeat('c',64),'Matrix probe evidence',NULL)$q$,
   'week_not_found','week_not_found','week_not_found','week_not_found','stale_result_revision','stale_result_revision','week_not_found','week_not_found','auth_required'),
 (14,'enter a pick for a participant',$q$SELECT public.pool_platform_submit_entry('d0000000-0000-4000-8000-000000000010','e0000000-0000-4000-8000-000000000003','commissioner_manual','{"acceptance_probe":true}')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','invalid_payload','invalid_payload','commissioner_required','commissioner_required','auth_required'),
 (15,'import picks',$q$SELECT public.pool_platform_submit_batch('d0000000-0000-4000-8000-000000000010','commissioner_import','[]')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (16,'create a draft week',$q$SELECT public.pool_platform_create_draft_week('c0000000-0000-4000-8000-000000000001',20,now()+interval '30 days',NULL)$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (17,'save a draft schedule',$q$SELECT public.pool_platform_save_draft_schedule('d0000000-0000-4000-8000-000000000014','{"scheduleSource":"commissioner_manual","scheduleVerification":"pending","tiebreakRequired":false,"games":[{}]}')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','invalid_draft_schedule','invalid_draft_schedule','commissioner_required','commissioner_required','auth_required'),
 (18,'preview the verified schedule',$q$SELECT public.pool_platform_verified_schedule_preview('d0000000-0000-4000-8000-000000000014')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (19,'import the verified schedule',$q$SELECT public.pool_platform_apply_verified_schedule('d0000000-0000-4000-8000-000000000014',repeat('a',64),false)$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','schedule_source_not_synced','schedule_source_not_synced','commissioner_required','commissioner_required','auth_required'),
 (20,'open a week for picks',$q$SELECT public.pool_platform_open_verified_week('d0000000-0000-4000-8000-000000000014',repeat('a',64),true)$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','schedule_source_stale','schedule_source_stale','commissioner_required','commissioner_required','auth_required'),
 (21,'add a season',$q$SELECT public.pool_platform_create_season('b0000000-0000-4000-8000-000000000001',2031)$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','ok','commissioner_required','commissioner_required','auth_required'),
 (22,'create a pool',$q$SELECT public.pool_platform_create_pool('a0000000-0000-4000-8000-000000000001','Matrix pool','pickem')$q$,
   'commissioner_required','commissioner_required','commissioner_required','commissioner_required','commissioner_required','ok','commissioner_required','commissioner_required','auth_required'),
 (23,'submit a pick as the entry''s owner',$q$SELECT public.pool_platform_submit_entry('d0000000-0000-4000-8000-000000000010','e0000000-0000-4000-8000-000000000001','participant','{"acceptance_probe":true}')$q$,
   'entry_not_owned','entry_not_owned','entry_not_owned','entry_not_owned','entry_not_owned','entry_not_owned','entry_not_owned','invalid_payload','auth_required');

-- Runs every row as one account and returns the rows whose answer is not the expected one.
CREATE FUNCTION pg_temp.matrix_mismatches(p_column text,p_uid text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  r record;
  v_got text;
  v_expected text;
  v_wrong jsonb := '[]'::jsonb;
BEGIN
  PERFORM set_config('test.uid',p_uid,true);
  FOR r IN SELECT * FROM matrix ORDER BY n LOOP
    v_expected:=to_jsonb(r)->>p_column;
    v_got:=pg_temp.outcome(replace(r.statement,'%TOKEN%',pg_temp.token('e0000000-0000-4000-8000-000000000003')));
    IF v_got IS DISTINCT FROM v_expected THEN
      v_wrong:=v_wrong||jsonb_build_array(format('%s as %s: expected %s, got %s',r.action,p_column,v_expected,v_got));
    END IF;
  END LOOP;
  RETURN v_wrong;
END;
$$;

SET LOCAL ROLE authenticated;
-- State the matrix runs against: week 9 has recorded finals and entry A3 has a pending invitation.
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',0,
 '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":17},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}',
 repeat('a',64),'Synthetic NFL game book reference') IS NOT NULL AS seeded;
SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','alice@e2e.invalid') IS NOT NULL AS invited;
SELECT pg_temp.fingerprint() AS seeded_fingerprint \gset

SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('alice','alice'),'[]','an entry owner who is no commissioner');
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('beta','commish_beta'),'[]','the owner of another tenant');
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('nobody',''),'[]','a request that resolves no subject');
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('cocommish','cocommish_alpha'),'[]','a tenant co-commissioner keeps contest operations and roster management, without staff management');
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('commish','commish_alpha'),'[]','a tenant commissioner keeps every authority');
-- The delegated account takes each role in turn, then none.
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'helper@e2e.invalid','viewer',0)->'revision' AS revision;
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('viewer','workspace_helper'),'[]','View only');
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'scorekeeper',1)->'revision' AS revision;
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('scorekeeper','workspace_helper'),'[]','Pick reviewer');
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'assistant',2)->'revision' AS revision;
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('assistant','workspace_helper'),'[]','Roster assistant');
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,NULL,3)->'revision' AS revision;
SELECT pg_temp.expect_equal(pg_temp.matrix_mismatches('revoked','workspace_helper'),'[]','a former assistant after the role was removed');
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_list_commissioner_pools(),'[]','a former assistant is offered no pool');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.fingerprint()),to_jsonb(:'seeded_fingerprint'::text),
 'the whole matrix changed no pick, week, membership or result');

-- ---- 1. recorded finals for the delegated reviewers ---------------------------------------------------------------
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'scorekeeper',4)->'revision' AS revision;
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_week_result_snapshot('d0000000-0000-4000-8000-000000000009'),
 '{"week_id":"d0000000-0000-4000-8000-000000000009","status":"commissioner_attested_not_official","revision":1,"results":{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":17},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}}',
 'a Pick reviewer reads the recorded finals of a closed week: no attester, digest or evidence in them');
SELECT pg_temp.expect_equal(public.pool_platform_week_result_snapshot('d0000000-0000-4000-8000-000000000010')->'status',
 '"sealed"','and nothing of a week before its deadline');
SELECT pg_temp.expect_equal(public.pool_platform_week_projection_snapshot('d0000000-0000-4000-8000-000000000010')->'entries',
 '[]','no pick of an open week is shown to a Pick reviewer before the deadline');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_week_result_snapshot('d0000000-0000-4000-8000-000000000109')$q$,'week_not_found');

-- ---- 5 and 6. invitations: issue, see, reissue, revoke, claim --------------------------------------------------------
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'assistant',5)->'revision' AS revision;
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'second@e2e.invalid','viewer',0)->'revision' AS revision;
SELECT set_config('test.uid','workspace_helper',true);
-- The Roster assistant reissues the pending invitation to another address: the earlier one stops working.
SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','second@e2e.invalid')->>'delivery' AS reissued;
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal(:'roster'::jsonb->'invite_management','true','the roster says an invitation can be revoked here');
SELECT pg_temp.expect_equal(e->'invitation','"pending"','the entry shows a pending invitation')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_equal(e->'invite'->'email','"second@e2e.invalid"','a roster manager sees whom the open invitation is for')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_equal(jsonb_path_query_array(e->'invitations','$[*].state'),'["pending","revoked"]','the reissue revoked the earlier invitation; both are listed, the open one first')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_equal(jsonb_build_array(mine->'invited_by_you',mine->'invited_by',theirs->'invited_by_you',theirs->'invited_by',theirs->'revoked_by_staff'),
 '[true,null,false,null,false]','an assistant is told which invitation was its own, and no other account''s address')
FROM (SELECT pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','second@e2e.invalid','pending') AS mine,
        pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','alice@e2e.invalid','revoked') AS theirs) i;
SELECT pg_temp.expect_equal(e->'invite','null','an accepted entry has no open invitation to show')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000001';
-- The first recipient's link is dead; the entry itself was not touched by any of this.
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
-- A viewer of the same pool learns the status and nothing else about the invitation.
SELECT set_config('test.uid','workspace_second',true);
SELECT pg_temp.expect_equal(jsonb_build_array(r->'editable',r->'invite_management',e->'invitation',e->'invite',e->'invitations',e->'activity'),
 '[false,false,"pending",null,[],[]]','View only sees that an invitation is pending, not for whom, and no history')
FROM public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') r,
  jsonb_array_elements(r->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003')$q$,'commissioner_required');

-- Revocation: by the assistant, once.
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.token('e0000000-0000-4000-8000-000000000003') AS token_before_revoke \gset
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003'),
 '{"changed":true,"revoked":1}','the pending invitation is revoked');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003'),
 '{"changed":false,"revoked":0}','revoking again changes nothing');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.token('e0000000-0000-4000-8000-000000000003')),to_jsonb(:'token_before_revoke'::text),
 'revoking an invitation leaves the entry row as it was, so an open editor does not go stale');
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal(jsonb_build_array(e->'invitation',e->'invite'),'["not_invited",null]','the roster shows the entry as not invited')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_equal(jsonb_build_array(i->'revoked_by_staff',i->'revoked_by_you',i->'revoked_by',i->'revoked_at' IS NOT NULL),'[true,true,null,true]',
 'and that the assistant itself revoked the invitation')
FROM (SELECT pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','second@e2e.invalid','revoked') AS i) x;
SELECT set_config('test.uid','workspace_second',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
-- What the commissioner sees of the same history: the addresses of the accounts that acted.
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal(jsonb_build_array(theirs->'invited_by',theirs->'revoked_by',theirs->'revoked_by_you',mine->'invited_by_you',mine->'invited_by',mine->'revoked_by_staff',mine->'revoked_by'),
 '["helper@e2e.invalid","helper@e2e.invalid",false,true,"commish.alpha@e2e.invalid",false,null]',
 'the commissioner reads who issued and who revoked each invitation; one replaced by a newer invitation names no revoker')
FROM (SELECT pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','second@e2e.invalid','revoked') AS theirs,
        pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','alice@e2e.invalid','revoked') AS mine) i;
-- Refused for everyone who may not manage the roster, in the same words whether or not the entry exists.
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.outcome(s)),'"commissioner_required"','revocation refused: '||why)
FROM (VALUES
  ($q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000003','e0000000-0000-4000-8000-000000000003')$q$,'the entry under another season of the same tenant'),
  ($q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000101')$q$,'an entry of another tenant under this season'),
  ($q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000000')$q$,'an entry that does not exist'),
  ($q$SELECT public.pool_platform_workspace_revoke_invite('00000000-0000-4000-8000-000000000000','e0000000-0000-4000-8000-000000000003')$q$,'a season that does not exist'),
  ($q$SELECT public.pool_platform_workspace_revoke_invite(NULL,NULL)$q$,'nothing named')
) AS t(s,why);
SELECT set_config('test.uid','commish_beta',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')$q$,'commissioner_required');

-- An invitation that expired is shown as expired, with whom it was for, and can be cleared.
SELECT set_config('test.uid','workspace_helper',true);
SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','bob@e2e.invalid',1)->>'delivery' AS invited_for_an_hour;
SELECT pg_temp.as_owner($q$UPDATE public.pool_platform_email_invite_grants SET expires_at=now()-interval '1 minute'
  WHERE entry_id='e0000000-0000-4000-8000-000000000003' AND revoked_at IS NULL AND claimed_at IS NULL RETURNING 'expired by the table owner'$q$) AS note;
SELECT pg_temp.expect_equal(jsonb_build_array(e->'invitation',e->'invite'->'email',e#>'{invitations,0,state}',e#>'{invitations,0,email}'),
 '["expired","bob@e2e.invalid","expired","bob@e2e.invalid"]','an expired invitation is shown as expired, with its address, first in the list')
FROM jsonb_array_elements(public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')->'entries') e
WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT set_config('test.uid','bob',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003')->'revoked',
 '1','an expired invitation is cleared the same way');

-- Claims: only the invited, verified address; once; and never a second owner.
SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','bob@e2e.invalid')->>'delivery' AS invited_again;
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
SELECT set_config('test.uid','workspace_pending',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_email_unverified');
SELECT set_config('test.uid','bob',true);
SELECT pg_temp.expect_equal(public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003'),
 '{"entry_id":"e0000000-0000-4000-8000-000000000003","claimed":true}','the invited, verified account claims the entry');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','second@e2e.invalid')$q$,'entry_unavailable');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003'),
 '{"changed":false,"revoked":0}','an accepted invitation is not something that can be revoked');
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal(jsonb_build_array(e->'invitation',e->'invite',jsonb_array_length(e->'invitations')),'["accepted",null,4]','the roster shows the entry as accepted, with all four invitations it ever had')
FROM jsonb_array_elements(:'roster'::jsonb->'entries') e WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_equal(jsonb_build_array(i->'claimed_at' IS NOT NULL,i->'revoked_at',i->'revoked_by_staff'),'[true,null,false]','and which invitation was accepted')
FROM (SELECT pg_temp.invitation(:'roster'::jsonb,'e0000000-0000-4000-8000-000000000003','bob@e2e.invalid','accepted') AS i) x;

-- ---- roster edits: reasons, staleness, protected entries, participation and what a participant can then do -------
-- Bob picks for the open week, is then deactivated, and comes back.
SELECT set_config('test.uid','bob',true);
SELECT public.pool_platform_submit_entry('d0000000-0000-4000-8000-000000000010','e0000000-0000-4000-8000-000000000003','participant',
 '{"picks":{"2026_10_BUF_MIA":"away","2026_10_DAL_NYG":"home"}}')->>'code' AS bobs_pick;
SELECT pg_temp.as_owner($q$SELECT md5(string_agg(s::text,'|' ORDER BY s.id)) FROM public.pool_platform_submissions s WHERE s.entry_id='e0000000-0000-4000-8000-000000000003'$q$) AS bobs_picks_before \gset
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.token('e0000000-0000-4000-8000-000000000003') AS stale_token \gset
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003',
 'SYNTHETIC Robert','inactive',:'stale_token','Participant asked to sit out')->'changed','true','the assistant renames and deactivates a claimed entry');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003',
 'Written over','active',%L,'A second editor with the old page')$q$,:'stale_token'),'workspace_entry_stale');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.as_owner($q$SELECT owner_auth_user_id||'/'||status||'/'||display_name FROM public.pool_platform_entries WHERE id='e0000000-0000-4000-8000-000000000003'$q$)),
 '"bob/inactive/SYNTHETIC Robert"','the claim owner is kept; the stale edit wrote nothing');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.as_owner($q$SELECT md5(string_agg(s::text,'|' ORDER BY s.id)) FROM public.pool_platform_submissions s WHERE s.entry_id='e0000000-0000-4000-8000-000000000003'$q$)),
 to_jsonb(:'bobs_picks_before'::text),'the deactivated entry''s picks are byte-identical');
SELECT set_config('test.uid','bob',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_submit_entry('d0000000-0000-4000-8000-000000000010','e0000000-0000-4000-8000-000000000003','participant','{"picks":{"2026_10_BUF_MIA":"home","2026_10_DAL_NYG":"home"}}')$q$,'entry_not_active');
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_participant_context('e2e-alpha-pickem',2026,10),'$.entries[*].entry_code'),
 '["A2"]','an inactive entry is not offered to its owner for picks; the owner''s other entry still is');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_equal(to_jsonb(NOT jsonb_path_exists(public.pool_platform_season_standings_snapshot('b0000000-0000-4000-8000-000000000001',2026),
 '$.entries[*] ? (@.entry_id == "e0000000-0000-4000-8000-000000000003")')),'true','an inactive entry is left out of the standings other participants read');
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003',
 'SYNTHETIC Robert','active',pg_temp.token('e0000000-0000-4000-8000-000000000003')::timestamptz,'Participant is back')->'changed','true','the entry is reactivated');
SELECT set_config('test.uid','bob',true);
SELECT pg_temp.expect_equal(jsonb_path_query_first(public.pool_platform_participant_context('e2e-alpha-pickem',2026,10),
   '$.entries[*] ? (@.id == "e0000000-0000-4000-8000-000000000003").submission.payload'),
 '{"picks":{"2026_10_BUF_MIA":"away","2026_10_DAL_NYG":"home"}}','the reactivated entry has the pick it had before');
-- The history a roster manager reads: newest first, with who made each change as far as that reader may know.
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(jsonb_build_array(jsonb_array_length(e->'activity'),e#>'{activity,0,reason}',e#>'{activity,0,by_you}',e#>'{activity,0,actor}',
   e#>'{activity,1,previous_name}',e#>'{activity,1,next_name}',e#>'{activity,1,next_status}'),
 '[2,"Participant is back",true,null,"SYNTHETIC Unclaimed","SYNTHETIC Robert","inactive"]','the assistant reads its own two changes, newest first')
FROM jsonb_array_elements(public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')->'entries') e
WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT set_config('test.uid','cocommish_alpha',true);
SELECT pg_temp.expect_equal(jsonb_build_array(e#>'{activity,0,by_you}',e#>'{activity,0,actor}'),'[false,null]','a co-commissioner is told it was not their own change, and no address')
FROM jsonb_array_elements(public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')->'entries') e
WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(jsonb_build_array(e#>'{activity,0,by_you}',e#>'{activity,0,actor}'),'[false,"helper@e2e.invalid"]','the commissioner reads which staff account made the change')
FROM jsonb_array_elements(public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')->'entries') e
WHERE e->>'id'='e0000000-0000-4000-8000-000000000003';
-- An entry the season has put out, and requests that name nothing valid.
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000004','Back in','active',%L,'Trying to revive an eliminated entry')$q$,
 pg_temp.token('e0000000-0000-4000-8000-000000000004')),'workspace_entry_protected');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003','SYNTHETIC Robert','archived',%L,'An unknown status')$q$,
 pg_temp.token('e0000000-0000-4000-8000-000000000003')),'workspace_invalid_entry_status');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003','SYNTHETIC Bobby','active',%L,'why')$q$,
 pg_temp.token('e0000000-0000-4000-8000-000000000003')),'workspace_invalid_entry_reason');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000003','e0000000-0000-4000-8000-000000000003','Wrong season','active',%L,'The entry under another season')$q$,
 pg_temp.token('e0000000-0000-4000-8000-000000000003')),'commissioner_required');
-- Cross-pool: the assistant of one pool reads nothing of the tenant's other pool or of another tenant.
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(jsonb_path_query_array(public.pool_platform_list_commissioner_pools(),'$[*].slug'),'["e2e-alpha-pickem"]','only the assigned pool is listed');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.outcome(s)),'"commissioner_required"','no reach into another pool: '||why)
FROM (VALUES
  ($q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000003')$q$,'roster of the tenant''s other pool'),
  ($q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000002')$q$,'roster of another tenant'),
  ($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-secondary')$q$,'opening the tenant''s other pool'),
  ($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000003','REACH1','Other pool')$q$,'adding an entry to the tenant''s other pool'),
  ($q$SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000101','second@e2e.invalid')$q$,'inviting to an entry of another tenant')
) AS t(s,why);

-- ---- 4. pool roles and a paused pool -----------------------------------------------------------------------------
SELECT pg_temp.as_owner($q$UPDATE public.pool_platform_pools SET status='paused' WHERE id='b0000000-0000-4000-8000-000000000001' RETURNING status$q$) AS pool_now;
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_list_commissioner_pools(),'[]','a paused pool is not offered to its delegated staff');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')$q$,'commissioner_required');
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_second',NULL,'assistant',1)$q$,'workspace_pool_inactive');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'bob@e2e.invalid','viewer',0)$q$,'workspace_pool_inactive');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,NULL,6),
 '{"changed":true,"revision":7}','a role is removed while the pool is paused');
SELECT pg_temp.as_owner($q$UPDATE public.pool_platform_pools SET status='active' WHERE id='b0000000-0000-4000-8000-000000000001' RETURNING status$q$) AS pool_now;
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_list_commissioner_pools(),'[]','and the removal holds when the pool is active again');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-pickem')$q$,'commissioner_required');
SELECT set_config('test.uid','workspace_second',true);
SELECT pg_temp.expect_equal(public.pool_platform_commissioner_context('e2e-alpha-pickem')->'workspace_access'->'role','"viewer"','the other assignment came back unchanged with the pool');
-- An archived pool: nothing to manage, for anyone.
SELECT pg_temp.as_owner($q$UPDATE public.pool_platform_pools SET status='archived' WHERE id='b0000000-0000-4000-8000-000000000003' RETURNING status$q$) AS secondary_now;
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000003',NULL,'helper@e2e.invalid','viewer',0)$q$,'commissioner_required');
-- Requests that are refused whatever the pool's state.
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.outcome(s)),to_jsonb(expected),'role request refused: '||why)
FROM (VALUES
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'commish.alpha@e2e.invalid','viewer',0)$q$,'workspace_staff_existing_access','assigning a role to oneself'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'cocommish.alpha@e2e.invalid','assistant',0)$q$,'workspace_staff_existing_access','a tenant co-commissioner already has more'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'helper@e2e.invalid','owner',0)$q$,'workspace_invalid_role_request','a tenant role is not a pool role'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'pending@e2e.invalid','viewer',0)$q$,'workspace_staff_account_not_ready','an unverified address'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'nobody@e2e.invalid','viewer',0)$q$,'workspace_staff_account_not_ready','an address with no account'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','never_assigned',NULL,'assistant',1)$q$,'workspace_staff_stale','an account id that was never assigned'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_second',NULL,'assistant',9)$q$,'workspace_staff_stale','a role change from an old page'),
  ($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000002',NULL,'helper@e2e.invalid','viewer',0)$q$,'commissioner_required','a pool of another tenant')
) AS t(s,expected,why);
RESET ROLE;

-- ---- 3. the records are kept: counts, actors, and no way to change them --------------------------------------------
SELECT pg_temp.expect_equal((SELECT jsonb_agg(jsonb_build_array(a.auth_user_id,a.revision,a.previous_role,a.next_role,a.actor_auth_user_id) ORDER BY a.auth_user_id,a.revision)
  FROM public.pool_platform_workspace_staff_audit a),
 '[["workspace_helper",1,null,"viewer","commish_alpha"],["workspace_helper",2,"viewer","scorekeeper","commish_alpha"],["workspace_helper",3,"scorekeeper","assistant","commish_alpha"],["workspace_helper",4,"assistant",null,"commish_alpha"],["workspace_helper",5,null,"scorekeeper","commish_alpha"],["workspace_helper",6,"scorekeeper","assistant","commish_alpha"],["workspace_helper",7,"assistant",null,"commish_alpha"],["workspace_second",1,null,"viewer","commish_alpha"]]',
 'one audit row for every grant, role change and removal, with who made it; a refused request left none');
SELECT pg_temp.expect_equal((SELECT jsonb_agg(jsonb_build_array(a.actor_auth_user_id,a.previous_status,a.next_status,a.previous_name,a.next_name,a.reason) ORDER BY a.performed_at)
  FROM public.pool_platform_workspace_entry_audit a),
 '[["workspace_helper","active","inactive","SYNTHETIC Unclaimed","SYNTHETIC Robert","Participant asked to sit out"],["workspace_helper","inactive","active","SYNTHETIC Robert","SYNTHETIC Robert","Participant is back"]]',
 'one audit row for every roster edit that was made, none for a refused or stale one');
SELECT pg_temp.expect_equal((SELECT jsonb_agg(jsonb_build_array(a.actor_auth_user_id,a.action,g.email_normalized) ORDER BY a.performed_at)
  FROM public.pool_platform_workspace_invite_audit a JOIN public.pool_platform_email_invite_grants g ON g.id=a.grant_id),
 '[["workspace_helper","revoked","second@e2e.invalid"],["workspace_helper","revoked","bob@e2e.invalid"]]',
 'one audit row for every invitation revoked on its own, with who revoked it');
SELECT pg_temp.expect_equal((SELECT jsonb_agg(jsonb_build_array(g.email_normalized,g.created_by_auth_user_id,g.claimed_by_auth_user_id,g.revoked_at IS NOT NULL)
    ORDER BY g.email_normalized,g.claimed_by_auth_user_id IS NOT NULL)
  FROM public.pool_platform_email_invite_grants g),
 '[["alice@e2e.invalid","commish_alpha",null,true],["bob@e2e.invalid","workspace_helper",null,true],["bob@e2e.invalid","workspace_helper","bob",false],["second@e2e.invalid","workspace_helper",null,true]]',
 'every invitation ever issued is still on record with its issuer and its fate');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no delegated role was written into tenant memberships')
FROM public.pool_platform_memberships WHERE auth_user_id IN ('workspace_helper','workspace_second','bob');
SELECT pg_temp.expect_equal(to_jsonb(pg_temp.outcome(s)),'"workspace_audit_immutable"','the record cannot be changed: '||s)
FROM (VALUES
  ('UPDATE public.pool_platform_workspace_staff_audit SET next_role=next_role'),
  ('DELETE FROM public.pool_platform_workspace_staff_audit'),
  ('TRUNCATE public.pool_platform_workspace_staff_audit'),
  ('UPDATE public.pool_platform_workspace_entry_audit SET reason=reason'),
  ('DELETE FROM public.pool_platform_workspace_entry_audit'),
  ('TRUNCATE public.pool_platform_workspace_entry_audit'),
  ('UPDATE public.pool_platform_workspace_invite_audit SET action=action'),
  ('DELETE FROM public.pool_platform_workspace_invite_audit'),
  ('TRUNCATE public.pool_platform_workspace_invite_audit'),
  ('TRUNCATE public.pool_platform_workspace_staff_audit,public.pool_platform_workspace_entry_audit,public.pool_platform_workspace_invite_audit')
) AS t(s);
-- What the whole of part 2 did to picks, weeks, memberships and results: Bob's one pick for the open week, and the
-- one seeded result revision. Nothing else.
SELECT pg_temp.expect_equal(
 (SELECT jsonb_agg(d ORDER BY d) FROM (
    SELECT 'new submission by '||s.submitted_by_auth_user_id||' via '||s.source AS d FROM public.pool_platform_submissions s
      WHERE s.id NOT IN ('f0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000002','f0000000-0000-4000-8000-000000000101')
    UNION ALL SELECT 'result revision '||r.revision||' by '||r.attested_by_auth_user_id FROM public.pool_platform_week_result_revisions r) x),
 '["new submission by bob via participant","result revision 1 by commish_alpha"]',
 'apart from one participant pick and one seeded result, no pick or result was written');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','the three picks that existed at the start are byte-identical')
FROM (VALUES ('f0000000-0000-4000-8000-000000000001'::uuid,1),('f0000000-0000-4000-8000-000000000002',1),('f0000000-0000-4000-8000-000000000101',1)) AS o(id,revision)
LEFT JOIN public.pool_platform_submissions s ON s.id=o.id AND s.revision=o.revision AND s.updated_at=s.submitted_at
WHERE s.id IS NULL;

ROLLBACK;
\echo COMMISSIONER_WORKSPACE_FOLLOWUP_SQL_PASS
