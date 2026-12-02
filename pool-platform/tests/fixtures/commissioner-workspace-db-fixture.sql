\set ON_ERROR_STOP on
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
  IF SQLERRM<>expected THEN RAISE; END IF;
END;
$$;
CREATE TEMP TABLE original_submissions AS SELECT * FROM public.pool_platform_submissions;
SELECT pg_temp.expect_equal(to_jsonb(has_function_privilege('anonymous',
 'public.pool_platform_workspace_roster(uuid)','execute')),'false','anonymous cannot call the roster');
SELECT pg_temp.expect_equal(to_jsonb(has_table_privilege('authenticated',
 'public.pool_platform_workspace_staff','SELECT,INSERT,UPDATE,DELETE')),'false','staff assignment rows are private');
SELECT pg_temp.expect_equal(to_jsonb(has_table_privilege('authenticated',
 'public.pool_platform_workspace_entry_audit','SELECT,INSERT,UPDATE,DELETE')),'false','entry audit rows are private');

SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','',true);
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_roster(NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_set_staff(NULL,NULL,NULL,NULL,NULL)','auth_required');
SELECT set_config('test.uid','cocommish_alpha',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_staff_context('b0000000-0000-4000-8000-000000000001')$q$,'commissioner_required');
SELECT pg_temp.expect_equal(public.pool_platform_commissioner_context('e2e-alpha-pickem')->'workspace_access'->'contest_operations',
 'true','legacy co-commissioner retains contest operations');

SELECT set_config('test.uid','commish_alpha',true);
SELECT to_regprocedure('public.pool_platform_workspace_invite_staff(uuid,text,text,integer)') IS NOT NULL AS has_consent \gset
\if :has_consent
-- The pool role is given by an invitation the person accepts: an address is never looked up and never granted directly.
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'pending@e2e.invalid','assistant',0)$q$,'workspace_staff_invitation_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'helper@e2e.invalid','viewer',0)$q$,'workspace_staff_invitation_required');
SELECT public.pool_platform_workspace_invite_staff('b0000000-0000-4000-8000-000000000001','  HELPER@e2e.invalid  ','viewer',168);
SELECT set_config('test.uid','workspace_helper',true);
SELECT public.pool_platform_workspace_accept_staff_invite((public.pool_platform_workspace_my_staff_invites()->0->>'id')::uuid);
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'assistant',0)$q$,'workspace_invalid_role_request');
\else
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'pending@e2e.invalid','assistant',0)$q$,'workspace_staff_account_not_ready');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'linked@e2e.invalid','assistant',0)$q$,'workspace_staff_account_not_ready');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'cocommish.alpha@e2e.invalid','viewer',0)$q$,'workspace_staff_existing_access');
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'  HELPER@e2e.invalid  ','viewer',0);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'helper@e2e.invalid','assistant',0)$q$,'workspace_staff_stale');

\endif

SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(to_jsonb(jsonb_array_length(public.pool_platform_list_commissioner_pools())),'1','only the assigned pool is listed');
SELECT pg_temp.expect_equal(public.pool_platform_commissioner_context('e2e-alpha-pickem')->'workspace_access'->'role','"viewer"','shared console uses delegated role');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-secondary')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-beta-survivor')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','QAX','QA entry')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_week_projection_snapshot('d0000000-0000-4000-8000-000000000009')$q$,'week_not_found');

SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'scorekeeper',1);
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_commissioner_context('e2e-alpha-pickem')->'workspace_access'->'review_picks',
 'true','Pick reviewer has standings access');
SELECT pg_temp.expect_equal(public.pool_platform_week_projection_snapshot('d0000000-0000-4000-8000-000000000010')->'entries',
 '[]','even a Pick reviewer sees no picks before the deadline');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','alice@e2e.invalid')$q$,'commissioner_required');

SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,'assistant',2);
SELECT set_config('test.uid','workspace_helper',true);
SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000001','QAX','QA entry');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000003','QAX','Other pool')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000101','alice@e2e.invalid')$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001',NULL,'alice@e2e.invalid','viewer',0)$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_create_season('b0000000-0000-4000-8000-000000000001',2027)$q$,'commissioner_required');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_result_history('d0000000-0000-4000-8000-000000000009')$q$,'week_not_found');

SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','alice@e2e.invalid');
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal((SELECT e->'invitation' FROM jsonb_array_elements(:'roster'::jsonb->'entries') e
 WHERE e->>'id'='e0000000-0000-4000-8000-000000000003'),'"pending"','invite status is derived from the existing email grant');
SELECT e->>'updated_at' AS before_update FROM jsonb_array_elements(:'roster'::jsonb->'entries') e
 WHERE e->>'id'='e0000000-0000-4000-8000-000000000003' \gset
SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000003','Corrected player','inactive',:'before_update','Participant requested a pause');
SELECT pg_temp.expect_error(format($q$SELECT public.pool_platform_workspace_update_entry(
 'c0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000003','Stale edit','active',%L,'Should remain inactive')$q$,:'before_update'),
 'workspace_entry_stale');
SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001') AS roster \gset
SELECT pg_temp.expect_equal((SELECT e->'invitation' FROM jsonb_array_elements(:'roster'::jsonb->'entries') e
 WHERE e->>'id'='e0000000-0000-4000-8000-000000000003'),'"not_invited"','deactivation revokes the unclaimed invitation');
SELECT pg_temp.expect_equal((SELECT e#>'{activity,0,next_name}' FROM jsonb_array_elements(:'roster'::jsonb->'entries') e
 WHERE e->>'id'='e0000000-0000-4000-8000-000000000003'),'"Corrected player"','entry audit records the correction');
SELECT e->>'updated_at' AS after_update FROM jsonb_array_elements(:'roster'::jsonb->'entries') e
 WHERE e->>'id'='e0000000-0000-4000-8000-000000000003' \gset
SELECT public.pool_platform_workspace_update_entry('c0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000003','Corrected player','active',:'after_update','Participant returned to the pool');

SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003')$q$,'invite_unavailable');
SELECT set_config('test.uid','workspace_helper',true);
SELECT public.pool_platform_create_email_invite('e0000000-0000-4000-8000-000000000003','alice@e2e.invalid');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_equal(to_jsonb((public.pool_platform_claim_email_invite('e0000000-0000-4000-8000-000000000003'))->>'entry_id'),
 '"e0000000-0000-4000-8000-000000000003"','the participant accepts the fresh invite through the existing RPC');


SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',0,
 '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":17},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}',
 repeat('a',64),'Synthetic NFL game book reference');
SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',1,
 '{"2026_09_JAX_BAL":{"status":"final","away_score":20,"home_score":27},"2026_09_CIN_ATL":{"status":"final","away_score":10,"home_score":13}}',
 repeat('b',64),'Synthetic corrected NFL game book reference','Home score transposed');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_result_history('d0000000-0000-4000-8000-000000000009')#>'{0,correction_reason}',
 '"Home score transposed"','commissioner sees the retained correction and evidence');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_result_history('d0000000-0000-4000-8000-000000000009')#>'{1,source_reference}',
 '"Synthetic NFL game book reference"','the original evidence remains available');
SELECT public.pool_platform_workspace_set_staff('b0000000-0000-4000-8000-000000000001','workspace_helper',NULL,NULL,3);
SELECT set_config('test.uid','workspace_helper',true);
SELECT pg_temp.expect_equal(public.pool_platform_list_commissioner_pools(),'[]','revocation takes effect for the same subject');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_roster('c0000000-0000-4000-8000-000000000001')$q$,'commissioner_required');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_workspace_result_history('d0000000-0000-4000-8000-000000000009')$q$,'week_not_found');
RESET ROLE;

SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','one audit row per successful roster change')
FROM public.pool_platform_workspace_entry_audit;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'4','one audit row per successful role change')
FROM public.pool_platform_workspace_staff_audit;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','no roles were written into tenant memberships')
FROM public.pool_platform_memberships WHERE auth_user_id='workspace_helper';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','submitted picks stayed byte-identical')
FROM ((SELECT * FROM public.pool_platform_submissions EXCEPT ALL SELECT * FROM original_submissions)
 UNION ALL (SELECT * FROM original_submissions EXCEPT ALL SELECT * FROM public.pool_platform_submissions)) d;

SELECT pg_temp.expect_error('UPDATE public.pool_platform_workspace_entry_audit SET reason=reason','workspace_audit_immutable');
SELECT pg_temp.expect_error('DELETE FROM public.pool_platform_workspace_staff_audit','workspace_audit_immutable');

ROLLBACK;
\echo COMMISSIONER_WORKSPACE_SQL_PASS
