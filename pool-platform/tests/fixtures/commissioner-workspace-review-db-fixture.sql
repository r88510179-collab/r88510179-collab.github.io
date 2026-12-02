\set ON_ERROR_STOP on
-- This uses the disposable fixture schema and rolls back all test data.
\ir commissioner-workspace-schema.sql

BEGIN;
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
  IF SQLERRM IS DISTINCT FROM expected THEN RAISE; END IF;
END;
$$;

\set pool b0000000-0000-4000-8000-000000000001
\set tenant a0000000-0000-4000-8000-000000000001
\set season c0000000-0000-4000-8000-000000000001
\set entry e0000000-0000-4000-8000-000000000003
\set week d0000000-0000-4000-8000-000000000009
\set future_week d0000000-0000-4000-8000-000000000010
\set finals '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":17},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}'
\set correction '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":27},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}'
SELECT updated_at AS entry_version FROM public.pool_platform_entries WHERE id=:'entry' \gset

SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','review helpers and inner attestation remain private')
FROM pg_proc p WHERE p.oid IN (
    'public.pool_platform_workspace_email(text)'::regprocedure,
    'public.pool_platform_workspace_lock_players(uuid)'::regprocedure,
    'public.pool_platform_workspace_revoke_invite_locked(uuid,uuid,uuid)'::regprocedure,
    'public.pool_platform_attest_week_final_results(uuid,integer,jsonb,text,text)'::regprocedure)
  AND (has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anonymous',p.oid,'EXECUTE'));
SELECT pg_temp.expect_equal(to_jsonb(has_function_privilege('anonymous',
    'public.pool_platform_workspace_revoke_invite(uuid,uuid,uuid)','EXECUTE')),
  'false','signed-out database roles cannot revoke an invitation');

-- Locale-independent rejection of blank names and audit input while retaining international visible names.
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_workspace_text_ok(repeat(chr(code),12))),
  'false','blank text rejected at code point '||code)
FROM unnest(ARRAY[32,160,173,1564,5760,6158,8192,8195,8202,8203,8204,8205,8206,8207,8239,8287,8288,12288,65279]) code;
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_workspace_text_ok('سمی'||chr(8204)||'را')),
  'true','name containing a non-joiner is visible');

SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','',true);
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_revoke_invite(NULL,NULL,NULL)','auth_required');
SELECT set_config('test.uid','commish_alpha',true);

SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_create_entry(%L,%L,repeat(chr(8195),12))',:'season','REVIEW'),'invalid_entry_name');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_create_pool(%L,repeat(chr(12288),12),%L)',:'tenant','pickem'),'invalid_pool_name');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_workspace_update_entry(%L,%L,repeat(chr(8195),12),%L,%L,%L)',
  :'season',:'entry','active',:'entry_version','A reviewed change'),'invalid_entry_name');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_workspace_update_entry(%L,%L,%L,%L,%L,repeat(chr(8195),12))',
  :'season',:'entry','A visible name','active',:'entry_version'),'workspace_invalid_entry_reason');

SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_attest_week_final_results_with_source(%L,0,%L,repeat(%L,64),repeat(chr(8195),12))',
  :'week',:'finals','a'),'invalid_result_source_reference');
SELECT public.pool_platform_attest_week_final_results_with_source(:'week',0,:'finals',
  repeat('a',64),'Synthetic game book reference');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_attest_week_final_results_with_source(%L,1,%L,repeat(%L,64),%L,repeat(chr(12288),12))',
  :'week',:'correction','b','Synthetic corrected game book'),'correction_reason_required');
SELECT public.pool_platform_attest_week_final_results_with_source(:'week',1,:'correction',
  repeat('b',64),'Synthetic corrected game book','Home score transposed');

-- An old revision from a stale removal confirmation must leave the newer assignment and audit intact.
SELECT public.pool_platform_workspace_invite_staff(:'pool','  HELPER@e2e.invalid  ','viewer',168);
SELECT set_config('test.uid','workspace_helper',true);
SELECT public.pool_platform_workspace_accept_staff_invite((public.pool_platform_workspace_my_staff_invites()->0->>'id')::uuid);
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff(:'pool','workspace_helper',NULL,'assistant',1);
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_workspace_set_staff(%L,%L,NULL,NULL,1)',:'pool','workspace_helper'),'workspace_staff_stale');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_staff_context(:'pool')#>'{staff,0,role}',
  '"assistant"','stale removal did not erase the current role');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool','two,mail@e2e.invalid','assistant'),
  'workspace_invalid_role_request');

SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_email_invite(%L,%L)',:'entry',bad.email),
  'invalid_invite_email')
FROM (VALUES ('a,b@e2e.invalid'), ('One <a@e2e.invalid>'), ('a@e2e..invalid'), ('a..b@e2e.invalid'),
  ('a@-e2e.invalid'), ('a@e2e-.invalid'), ('a@e2e.invalid.'),
  ('a'||chr(8203)||'@e2e.invalid'), (chr(8490)||'@e2e.invalid'),
  (repeat('a',65)||'@e2e.invalid'), ('a@'||repeat('d',64)||'.invalid'), (NULL)) bad(email);

SELECT public.pool_platform_create_email_invite(:'entry','  O''NEIL+QA@EXAMPLE.INVALID  ');
SELECT e#>>'{invite,id}' AS first_grant,e#>'{invite,email}' AS original_recipient
FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e
WHERE e->>'id'=:'entry' \gset
SELECT pg_temp.expect_equal(:'original_recipient'::jsonb,'"o''neil+qa@example.invalid"',
  'punctuation and address tags survive normalization');

SELECT public.pool_platform_create_email_invite(:'entry','alice@e2e.invalid');
SELECT e#>>'{invite,id}' AS second_grant
FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e
WHERE e->>'id'=:'entry' \gset
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_invite(%L,%L,%L)',
  :'season',:'entry',:'first_grant'),'workspace_invite_stale');
SELECT set_config('test.uid','commish_beta',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_invite(%L,%L,%L)',
  :'season',:'entry',:'first_grant'),'commissioner_required');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_equal(public.pool_platform_claim_email_invite(:'entry')->'claimed','true',
  'the replacement remains available to the intended verified recipient');
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite(:'season',:'entry',:'second_grant')->'changed',
  'false','a grant claimed during review cannot be revoked');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite(:'season',:'entry')->'changed',
  'false','legacy current-invitation revocation retains its no-op behavior');

SELECT public.pool_platform_create_entry(:'season','REVOKE','Synthetic Revoke Entry')->>'id' AS revoke_entry \gset
SELECT public.pool_platform_create_email_invite(:'revoke_entry','alice@e2e.invalid');
SELECT e#>>'{invite,id}' AS revoke_grant
FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e
WHERE e->>'id'=:'revoke_entry' \gset
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_invite(%L,%L,NULL)',
  :'season',:'revoke_entry'),'workspace_invite_stale');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_invite(:'season',:'revoke_entry',:'revoke_grant')->'changed',
  'true','the operator can revoke the invitation they reviewed');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_claim_email_invite(%L)',:'revoke_entry'),'invite_unavailable');

RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','only revoking the reviewed grant produced an audit row')
FROM public.pool_platform_workspace_invite_audit;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','stale staff removal did not produce an audit row')
FROM public.pool_platform_workspace_staff_audit;

-- Archived-season finals are readable as history, while the write boundary and deadline are unchanged.
UPDATE public.pool_platform_seasons SET status='archived' WHERE id=:'season';
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_result_history(:'week')#>'{0,revision}',
  '2','commissioner reads the current revision in the archive');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_result_history(:'week')#>'{1,source_reference}',
  '"Synthetic game book reference"','commissioner reads original evidence in the archive');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_result_history(%L)',:'future_week'),'week_not_found');
SELECT pg_temp.expect_error(format(
  'SELECT public.pool_platform_attest_week_final_results_with_source(%L,2,%L,repeat(%L,64),%L,%L)',
  :'week',:'finals','c','Synthetic archived game book','Return to prior score'),'week_not_found');
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_week_result_snapshot(:'week')->'revision',
  '2','roster assistant can read archived finals without private history');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_result_history(%L)',:'week'),'week_not_found');
SELECT set_config('test.uid','commish_beta',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_result_history(%L)',:'week'),'week_not_found');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','only the two validated revisions were stored')
FROM public.pool_platform_week_result_revisions;

ROLLBACK;
\echo COMMISSIONER_WORKSPACE_REVIEW_SQL_PASS
