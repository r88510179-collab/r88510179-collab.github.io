\set ON_ERROR_STOP on
-- Disposable PostgreSQL ONLY, in a database named pool_e2e* prepared by tests/e2e/final-results-e2e-db-fixture.sql and
-- tests/fixtures/deployed/qa-submission-paths-20261112.sql. Everything is rolled back.
--
-- Two findings of the independent review, closed by 20261126_commissioner_workspace_capacity_and_staff_consent.sql:
--   R2  a season never holds more than the 512 active or eliminated entries the standings can read, however the entries
--       come to be (created, or made active again), under concurrent requests too (tests/workspace-capacity-concurrency.test.mjs),
--       and who created an entry is recorded where nothing can rewrite it;
--   R4  a pool role is given by an invitation the invited, verified person accepts: no lookup of an address, an answer that
--       is the same for every address, an invitation that is bound, single-use, replaceable and revocable, and nothing
--       granted to anyone who did not accept.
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
-- The invitation addressed to an address that is still open, as the commissioner's staff list shows it.
-- Read as the database owner: the test reads what no browser role may, to know which invitation it is about.
CREATE FUNCTION pg_temp.open_invite(p_email text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT i.id FROM public.pool_platform_workspace_staff_invites i
  WHERE i.email_normalized=p_email AND i.claimed_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC,i.id DESC LIMIT 1
$$;

CREATE FUNCTION pg_temp.open_invite(p_email text,p_pool uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT i.id FROM public.pool_platform_workspace_staff_invites i
  WHERE i.email_normalized=p_email AND i.pool_id=p_pool AND i.claimed_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC,i.id DESC LIMIT 1
$$;

CREATE FUNCTION pg_temp.entry_id(p_season uuid,p_code text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM public.pool_platform_entries WHERE season_id=p_season AND entry_code=p_code
$$;
CREATE FUNCTION pg_temp.entry_version(p_id uuid) RETURNS timestamptz LANGUAGE sql SECURITY DEFINER AS $$
  SELECT updated_at FROM public.pool_platform_entries WHERE id=p_id
$$;

\set pool b0000000-0000-4000-8000-000000000001
\set other_pool b0000000-0000-4000-8000-000000000003
\set beta_pool b0000000-0000-4000-8000-000000000002
\set season c0000000-0000-4000-8000-000000000001
\set week d0000000-0000-4000-8000-000000000009

INSERT INTO neon_auth."user" VALUES
 ('invitee_one','invitee.one@e2e.invalid',true,false),
 ('invitee_two','invitee.two@e2e.invalid',true,false),
 ('stranger','stranger@e2e.invalid',true,false);

-- ---------------------------------------------------------------- R4: who may do what
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','the new functions and tables are closed to signed-out roles and the invitation table to signed-in ones')
FROM (SELECT 1 FROM pg_proc p WHERE p.proname IN ('pool_platform_workspace_invite_staff','pool_platform_workspace_revoke_staff_invite',
        'pool_platform_workspace_my_staff_invites','pool_platform_workspace_accept_staff_invite')
        AND (has_function_privilege('anonymous',p.oid,'EXECUTE') OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
      UNION ALL SELECT 1 FROM pg_proc p WHERE p.proname='pool_platform_workspace_staff_invite_guard'
        AND (has_function_privilege('anonymous',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
      UNION ALL SELECT 1 FROM (VALUES ('pool_platform_workspace_staff_invites'),('pool_platform_workspace_entry_created')) t(n)
        WHERE has_table_privilege('authenticated','public.'||n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
           OR has_table_privilege('anonymous','public.'||n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) x;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','invite_staff reads no account: its body never names the identity schema or the user table')
FROM pg_proc p WHERE p.proname='pool_platform_workspace_invite_staff' AND (p.prosrc ~* 'neon_auth' OR p.prosrc ~* '"user"');

SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','',true);
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_invite_staff(NULL,NULL,NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_revoke_staff_invite(NULL,NULL)','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_my_staff_invites()','auth_required');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_accept_staff_invite(NULL)','auth_required');

-- Nobody but a commissioner of this pool's tenant (owner or commissioner) may invite or withdraw an invitation.
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool','x@e2e.invalid','viewer'),'commissioner_required')
FROM unnest(ARRAY['alice','cocommish_alpha','commish_beta','workspace_helper','stranger']) AS who,
     LATERAL (SELECT set_config('test.uid',who,true)) s;
SELECT set_config('test.uid','commish_alpha',true);

-- ---------------------------------------------------------------- R4: the invitation
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool','x@e2e.invalid',role),'workspace_invalid_role_request')
FROM unnest(ARRAY['owner','commissioner','co_commissioner','admin','','VIEWER']) role;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,NULL,168)',:'pool','x@e2e.invalid'),'workspace_invalid_role_request');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,%s)',:'pool','x@e2e.invalid','viewer',hours),'workspace_invalid_role_request')
FROM unnest(ARRAY['0','721','-1','NULL']) hours;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool',email,'viewer'),'workspace_invalid_role_request')
FROM unnest(ARRAY['','not-an-address','a,b@e2e.invalid','One <a@e2e.invalid>','a@e2e..invalid']) email;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)','b0000000-0000-4000-8000-0000000000ff','x@e2e.invalid','viewer'),'commissioner_required');

-- No answer depends on whether the address has an account, is verified, has a password login, is already staff, or
-- belongs to a tenant commissioner or to the commissioner asking: every one is accepted and answered alike.
CREATE TEMP TABLE answers(email text,shape text,expires_in_hours numeric);
INSERT INTO answers SELECT e,(SELECT string_agg(k,',' ORDER BY k) FROM jsonb_object_keys(r) k),
  round(extract(epoch FROM ((r->>'expires_at')::timestamptz-now()))/3600)
FROM unnest(ARRAY['nobody.at.all@e2e.invalid','pending@e2e.invalid','linked@e2e.invalid','cocommish.alpha@e2e.invalid',
  'commish.alpha@e2e.invalid','alice@e2e.invalid','commish.beta@e2e.invalid']) e,
  LATERAL (SELECT public.pool_platform_workspace_invite_staff(:'pool',e,'viewer',168) AS r) q;
SELECT pg_temp.expect_equal(to_jsonb((SELECT count(DISTINCT shape||expires_in_hours::text) FROM answers)),'1','every address is answered alike');
SELECT pg_temp.expect_equal((SELECT to_jsonb(shape) FROM answers LIMIT 1),'"expires_at,invite_id"','the answer holds an invitation id and its expiry, nothing about the address');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'7','one open invitation per address')
FROM public.pool_platform_workspace_staff_invites WHERE claimed_at IS NULL AND revoked_at IS NULL;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);

-- Replacing: the same address invited again leaves one open invitation, the new one; the old one is revoked by the commissioner.
SELECT pg_temp.open_invite('nobody.at.all@e2e.invalid') AS first_invite \gset
SELECT public.pool_platform_workspace_invite_staff(:'pool','  NOBODY.At.All@E2E.invalid ','assistant',24);
SELECT pg_temp.open_invite('nobody.at.all@e2e.invalid') AS second_invite \gset
SELECT pg_temp.expect_equal(to_jsonb(:'first_invite'<>:'second_invite'),'true','the open invitation was replaced');
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_build_array(role,revoked_by_auth_user_id),'["viewer","commish_alpha"]','the replaced invitation records who withdrew it')
FROM public.pool_platform_workspace_staff_invites WHERE id=:'first_invite';
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'1','one open invitation per address and pool')
FROM public.pool_platform_workspace_staff_invites WHERE email_normalized='nobody.at.all@e2e.invalid' AND claimed_at IS NULL AND revoked_at IS NULL;
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------- R4: the person it was made to, and only that person
SELECT public.pool_platform_workspace_invite_staff(:'pool','invitee.one@e2e.invalid','scorekeeper',168);
SELECT public.pool_platform_workspace_invite_staff(:'other_pool','invitee.one@e2e.invalid','viewer',168);
SELECT pg_temp.open_invite('invitee.one@e2e.invalid',:'pool') AS one_invite \gset
SELECT public.pool_platform_workspace_invite_staff(:'pool','invitee.two@e2e.invalid','assistant',168);

SELECT set_config('test.uid','invitee_one',true);
SELECT pg_temp.expect_equal(to_jsonb(jsonb_array_length(public.pool_platform_workspace_my_staff_invites())),'2','the person sees the invitations made to their address');
SELECT pg_temp.expect_equal((SELECT jsonb_agg(DISTINCT k ORDER BY k) FROM jsonb_array_elements(public.pool_platform_workspace_my_staff_invites()) i, jsonb_object_keys(i) k),
  '["created_at","expires_at","id","pool_name","role"]','and only the pool name, the role and the dates: no address, pool id, slug or inviter');
SELECT pg_temp.expect_equal(public.pool_platform_list_commissioner_pools(),'[]','an invitation grants nothing until it is accepted');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-pickem')$q$,'commissioner_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_staff_context(%L)',:'pool'),'commissioner_required');
-- Someone else's invitation, one that does not exist, and an unverified or unlinked caller read the same.
SELECT set_config('test.uid','stranger',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_my_staff_invites(),'[]','another account sees none of them');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',:'one_invite'),'workspace_invite_unavailable');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_accept_staff_invite(gen_random_uuid())','workspace_invite_unavailable');
SELECT pg_temp.expect_error('SELECT public.pool_platform_workspace_accept_staff_invite(NULL)','workspace_invite_unavailable');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_staff_invite(%L,%L)',:'pool',:'one_invite'),'commissioner_required');
SELECT set_config('test.uid','workspace_pending',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_my_staff_invites(),'[]','an unverified address is offered nothing');
RESET ROLE;
INSERT INTO public.pool_platform_workspace_staff_invites(pool_id,email_normalized,role,created_by_auth_user_id,expires_at)
  VALUES (:'pool','pending@e2e.invalid','viewer','commish_alpha',now()+interval '1 day') ON CONFLICT DO NOTHING;
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',pg_temp.open_invite('pending@e2e.invalid')),'workspace_invite_unavailable');
-- (An account that also has a password or social login is no subject at all in the real database; this fixture's stand-in
-- identity cannot tell, so tests/workspace-release-rehearsal.test.mjs covers it with the real identity functions.)

-- The pool role is granted by accepting, exactly as invited, once.
SELECT set_config('test.uid','invitee_one',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_accept_staff_invite(:'one_invite'),
  '{"role":"scorekeeper","accepted":true,"pool_name":"E2E Alpha Pickem","pool_slug":"e2e-alpha-pickem"}','accepting grants the invited role');
SELECT pg_temp.expect_equal(public.pool_platform_commissioner_context('e2e-alpha-pickem')->'workspace_access'->'role','"scorekeeper"','the role is in force');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',:'one_invite'),'workspace_invite_unavailable');
SELECT pg_temp.expect_equal(to_jsonb(jsonb_array_length(public.pool_platform_workspace_my_staff_invites())),'1','the accepted one is no longer offered; the other pool one is');
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-secondary')$q$,'commissioner_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool','y@e2e.invalid','viewer'),'commissioner_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,%L,NULL,%L,1)',:'pool','invitee_one','assistant'),'commissioner_required');
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_build_array(revision,role),'[1,"scorekeeper"]','one staff row, revision 1')
FROM public.pool_platform_workspace_staff WHERE pool_id=:'pool' AND auth_user_id='invitee_one';
SELECT pg_temp.expect_equal(jsonb_build_array(actor_auth_user_id,previous_role,next_role),'["invitee_one",null,"scorekeeper"]','audited as the person who accepted')
FROM public.pool_platform_workspace_staff_audit WHERE pool_id=:'pool' AND auth_user_id='invitee_one';
SELECT pg_temp.expect_equal(jsonb_build_array(claimed_by_auth_user_id,created_by_auth_user_id),'["invitee_one","commish_alpha"]','the invitation keeps who invited and who accepted')
FROM public.pool_platform_workspace_staff_invites WHERE id=:'one_invite';
SET LOCAL ROLE authenticated;

-- An invitation made to someone who already holds a tenant-wide role is refused; one from the other tenant's commissioner
-- is theirs to accept and grants only that pool's role.
SELECT set_config('test.uid','cocommish_alpha',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',pg_temp.open_invite('cocommish.alpha@e2e.invalid')),'workspace_staff_existing_access');
SELECT set_config('test.uid','commish_beta',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_accept_staff_invite(pg_temp.open_invite('commish.beta@e2e.invalid'))->'role','"viewer"','a commissioner of another tenant may accept an invitation made to them');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_pool(%L,%L,%L)','a0000000-0000-4000-8000-000000000001','Beta in alpha','pickem'),'commissioner_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','BETAX','Not mine'),'commissioner_required');
SELECT pg_temp.expect_equal(to_jsonb(jsonb_array_length(public.pool_platform_list_commissioner_pools())),'2','their own pool and the one they were invited to, no more');
SELECT set_config('test.uid','commish_alpha',true);

-- ---------------------------------------------------------------- R4: revoke, expire, replace
SELECT public.pool_platform_workspace_invite_staff(:'pool','revoked.one@e2e.invalid','viewer',168);
SELECT pg_temp.open_invite('revoked.one@e2e.invalid') AS revoked_invite \gset
SELECT pg_temp.expect_equal(public.pool_platform_workspace_revoke_staff_invite(:'pool',:'revoked_invite'),'{"changed":true}','the commissioner withdraws an invitation');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_staff_invite(%L,%L)',:'pool',:'revoked_invite'),'workspace_invite_stale');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_staff_invite(%L,%L)',:'pool',:'one_invite'),'workspace_invite_stale');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_staff_invite(%L,%L)',:'other_pool',pg_temp.open_invite('invitee.two@e2e.invalid')),'workspace_invite_stale');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_revoke_staff_invite(%L,gen_random_uuid())',:'pool'),'workspace_invite_stale');
RESET ROLE;
INSERT INTO neon_auth."user" VALUES ('revoked_one','revoked.one@e2e.invalid',true,false);
INSERT INTO public.pool_platform_workspace_staff_invites(pool_id,email_normalized,role,created_by_auth_user_id,created_at,expires_at)
  VALUES (:'pool','expired.one@e2e.invalid','viewer','commish_alpha',now()-interval '2 days',now()-interval '1 day');
INSERT INTO neon_auth."user" VALUES ('expired_one','expired.one@e2e.invalid',true,false);
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','revoked_one',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_my_staff_invites(),'[]','a withdrawn invitation is not offered');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',:'revoked_invite'),'workspace_invite_unavailable');
SELECT set_config('test.uid','expired_one',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_my_staff_invites(),'[]','an expired invitation is not offered');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',pg_temp.open_invite('expired.one@e2e.invalid')),'workspace_invite_unavailable');
-- Replaced after it was shown: the old identifier is dead and the new one grants the new role.
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.open_invite('invitee.two@e2e.invalid') AS stale_invite \gset
SELECT public.pool_platform_workspace_invite_staff(:'pool','invitee.two@e2e.invalid','viewer',168);
SELECT set_config('test.uid','invitee_two',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',:'stale_invite'),'workspace_invite_unavailable');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_accept_staff_invite(pg_temp.open_invite('invitee.two@e2e.invalid'))->'role','"viewer"','the replacing invitation grants its own role');

-- A role someone holds is changed by invitation too: accepting a different role moves it, with a revision and an audit row.
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_invite_staff(:'pool','invitee.two@e2e.invalid','assistant',168);
SELECT set_config('test.uid','invitee_two',true);
SELECT public.pool_platform_workspace_accept_staff_invite(pg_temp.open_invite('invitee.two@e2e.invalid'));
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(to_jsonb(g.revision)||to_jsonb(g.role),'[2,"assistant"]'::jsonb,'revision 2, assistant')
FROM (SELECT (x->>'revision')::int AS revision,x->>'role' AS role FROM jsonb_array_elements(public.pool_platform_workspace_staff_context(:'pool')->'staff') x WHERE x->>'id'='invitee_two') g;
-- Removing a role stays by account and revision; giving it back needs a new invitation that the person accepts.
SELECT public.pool_platform_workspace_set_staff(:'pool','invitee_two',NULL,NULL,2);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,%L,NULL,%L,3)',:'pool','invitee_two','viewer'),'workspace_staff_invitation_required');
SELECT set_config('test.uid','invitee_two',true);
SELECT pg_temp.expect_error($q$SELECT public.pool_platform_commissioner_context('e2e-alpha-pickem')$q$,'commissioner_required');
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_invite_staff(:'pool','invitee.two@e2e.invalid','scorekeeper',168);
SELECT set_config('test.uid','invitee_two',true);
SELECT public.pool_platform_workspace_accept_staff_invite(pg_temp.open_invite('invitee.two@e2e.invalid'));
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(to_jsonb(g.revision)||to_jsonb(g.role),'[4,"scorekeeper"]'::jsonb,'granted again as revision 4')
FROM (SELECT (x->>'revision')::int AS revision,x->>'role' AS role FROM jsonb_array_elements(public.pool_platform_workspace_staff_context(:'pool')->'staff') x WHERE x->>'id'='invitee_two') g;

-- ---------------------------------------------------------------- R4: what the commissioner sees, and what set_staff no longer does
SELECT pg_temp.expect_equal((SELECT jsonb_agg(DISTINCT x->>'state' ORDER BY x->>'state') FROM jsonb_array_elements(public.pool_platform_workspace_staff_context(:'pool')->'invites') x),
  '["accepted","expired","pending","revoked"]','the staff list shows the state of each invitation')
FROM (SELECT 1) one;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,NULL,%L,%L,0)',:'pool','invitee.one@e2e.invalid','viewer'),'workspace_staff_invitation_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,%L,%L,%L,1)',:'pool','invitee_one','invitee.one@e2e.invalid','viewer'),'workspace_staff_invitation_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,NULL,%L,%L,0)',:'pool','nobody.at.all@e2e.invalid','viewer'),'workspace_staff_invitation_required');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_set_staff(:'pool','invitee_one',NULL,'assistant',1),'{"changed":true,"revision":2}','changing a role someone holds is unchanged');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_set_staff(%L,NULL,%L,%L,0)',:'pool','x@e2e.invalid','viewer'),'commissioner_required');
SELECT set_config('test.uid','commish_alpha',true);

-- A paused pool offers and accepts nothing; a tenant that is paused likewise.
SELECT public.pool_platform_workspace_invite_staff(:'pool','late.one@e2e.invalid','viewer',168);
RESET ROLE;
INSERT INTO neon_auth."user" VALUES ('late_one','late.one@e2e.invalid',true,false);
UPDATE public.pool_platform_pools SET status='paused' WHERE id=:'pool';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_invite_staff(%L,%L,%L,168)',:'pool','y@e2e.invalid','viewer'),'workspace_pool_inactive');
SELECT set_config('test.uid','late_one',true);
SELECT pg_temp.expect_equal(public.pool_platform_workspace_my_staff_invites(),'[]','nothing is offered for a paused pool');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',pg_temp.open_invite('late.one@e2e.invalid')),'workspace_invite_unavailable');
RESET ROLE;
UPDATE public.pool_platform_pools SET status='active' WHERE id=:'pool';
UPDATE public.pool_platform_tenants SET status='paused' WHERE id='a0000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_accept_staff_invite(%L)',pg_temp.open_invite('late.one@e2e.invalid')),'workspace_invite_unavailable');
RESET ROLE;
UPDATE public.pool_platform_tenants SET status='active' WHERE id='a0000000-0000-4000-8000-000000000001';

-- The invitation table is never rewritten: not by a browser role, not by its owner.
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_workspace_staff_invites SET role=%L WHERE id=%L','assistant',:'one_invite'),'workspace_audit_immutable');
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_workspace_staff_invites SET expires_at=expires_at+interval %L WHERE id=%L','1 day',pg_temp.open_invite('late.one@e2e.invalid')),'workspace_audit_immutable');
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_workspace_staff_invites SET claimed_by_auth_user_id=%L,claimed_at=now(),revoked_by_auth_user_id=%L,revoked_at=now() WHERE id=%L','late_one','x',pg_temp.open_invite('late.one@e2e.invalid')),'workspace_audit_immutable');
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_workspace_staff_invites SET revoked_at=NULL,revoked_by_auth_user_id=NULL WHERE id=%L',:'revoked_invite'),'workspace_audit_immutable');
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_workspace_staff_invites SET claimed_at=NULL,claimed_by_auth_user_id=NULL WHERE id=%L',:'one_invite'),'workspace_audit_immutable');
SELECT pg_temp.expect_error('DELETE FROM public.pool_platform_workspace_staff_invites','workspace_audit_immutable');
SELECT pg_temp.expect_error('TRUNCATE public.pool_platform_workspace_staff_invites','workspace_audit_immutable');

-- ---------------------------------------------------------------- R2: capacity
-- The standings count entries whose status is active or eliminated, and refuse more than 512 (standings_pool_too_large).
-- The creation and reactivation guards use the same number: a test reads it out of the standings' own source.
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','both standings functions refuse more than 512 active or eliminated entries')
FROM pg_proc p WHERE p.proname IN ('pool_platform_week_projection_snapshot','pool_platform_season_standings_snapshot')
  AND p.prosrc ~ $re$status IN \('active','eliminated'\)\)>512$re$;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'2','create_entry and update_entry refuse at the same number, over the same statuses')
FROM pg_proc p WHERE p.proname IN ('pool_platform_create_entry','pool_platform_workspace_update_entry')
  AND p.prosrc ~ $re$status IN \('active','eliminated'\)\)>=512$re$;

-- Fill the season to 509 active entries; 3 inactive, 1 archived and 1 eliminated more do not change what counts: 3 + 509 + 1 = 513?
-- Start: 3 entries exist (2 claimed by participants, 1 unclaimed), all active.
INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
SELECT :'season','FILL'||g,'Filler '||g,'active' FROM generate_series(1,506) g;       -- 3 + 506 = 509 active
INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
SELECT :'season','OFF'||g,'Inactive '||g,'inactive' FROM generate_series(1,3) g;
INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status) VALUES (:'season','ARCH1','Archived','archived'),(:'season','ELIM1','Eliminated','eliminated');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'510','509 active + 1 eliminated count; inactive and archived do not')
FROM public.pool_platform_entries WHERE season_id=:'season' AND status IN ('active','eliminated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT public.pool_platform_workspace_invite_staff(:'pool','cap.assistant@e2e.invalid','assistant',168);
RESET ROLE;
INSERT INTO neon_auth."user" VALUES ('cap_assistant','cap.assistant@e2e.invalid',true,false);
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','cap_assistant',true);
SELECT public.pool_platform_workspace_accept_staff_invite(pg_temp.open_invite('cap.assistant@e2e.invalid'));

SELECT public.pool_platform_create_entry(:'season','CAP511','Place 511');
SELECT public.pool_platform_create_entry(:'season','CAP512','Place 512');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','CAP513','Place 513'),'entry_limit_reached');
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','CAP513','Place 513'),'entry_limit_reached');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'512','the season holds exactly 512 active or eliminated entries')
FROM public.pool_platform_entries WHERE season_id=:'season' AND status IN ('active','eliminated');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'0','a refused creation left nothing behind')
FROM public.pool_platform_entries WHERE entry_code='CAP513';
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
-- At 512 the standings still answer (they refuse only above it).
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_season_standings_snapshot(:'pool',2026) IS NOT NULL),'true','standings read a full season');
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_week_projection_snapshot(:'week') IS NOT NULL),'true','and its weeks');
-- Another season is not affected by this one's count.
SELECT pg_temp.expect_equal(to_jsonb(public.pool_platform_create_entry('c0000000-0000-4000-8000-000000000003','OTHER1','Other pool entry') IS NOT NULL),'true','a full season does not close another');

-- Deactivation is always possible; with a place free, a creation or a reactivation takes it, and then the season is full again.
SELECT pg_temp.entry_id(:'season','FILL1') AS an_entry,pg_temp.entry_version(pg_temp.entry_id(:'season','FILL1')) AS an_version \gset
SELECT pg_temp.entry_id(:'season','OFF1') AS off_entry,pg_temp.entry_version(pg_temp.entry_id(:'season','OFF1')) AS off_version \gset
SELECT pg_temp.entry_id(:'season','OFF2') AS off2_entry,pg_temp.entry_version(pg_temp.entry_id(:'season','OFF2')) AS off2_version \gset
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_update_entry(%L,%L,%L,%L,%L,%L)',:'season',:'off_entry','Inactive 1','active',:'off_version','Back in the pool'),'entry_limit_reached');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry(:'season',:'off_entry','Inactive 1 renamed','inactive',:'off_version','Rename while inactive')->'changed','true','an inactive entry can be renamed at capacity');
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry(:'season',:'an_entry','Filler 1 renamed','active',:'an_version','Rename while active')->'changed','true','an active entry can be renamed at capacity');
SELECT pg_temp.entry_version(:'an_entry') AS an_version \gset
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry(:'season',:'an_entry','Filler 1 renamed','inactive',:'an_version','Leaves the pool')->'changed','true','deactivating is always possible');
RESET ROLE;
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'511','a place is free')
FROM public.pool_platform_entries WHERE season_id=:'season' AND status IN ('active','eliminated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.entry_version(:'off_entry') AS off_version \gset
SELECT pg_temp.expect_equal(public.pool_platform_workspace_update_entry(:'season',:'off_entry','Inactive 1 renamed','active',:'off_version','Back in the pool')->'changed','true','a reactivation takes the free place');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','CAP514','Place taken'),'entry_limit_reached');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_update_entry(%L,%L,%L,%L,%L,%L)',:'season',:'off2_entry','Inactive 2','active',:'off2_version','Back in the pool'),'entry_limit_reached');
SELECT set_config('test.uid','cap_assistant',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_update_entry(%L,%L,%L,%L,%L,%L)',:'season',:'off2_entry','Inactive 2','active',:'off2_version','Back in the pool'),'entry_limit_reached');

-- No other way in: a browser role cannot write the table, and an unauthorized caller learns nothing from the count.
SELECT pg_temp.expect_error(format('INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status) VALUES (%L,%L,%L,%L)',:'season','DIRECT','Direct','active'),'permission denied for table pool_platform_entries');
SELECT pg_temp.expect_error(format('UPDATE public.pool_platform_entries SET status=%L WHERE id=%L','active',:'off2_entry'),'permission denied for table pool_platform_entries');
SELECT set_config('test.uid','alice',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','ALICE1','Not allowed'),'commissioner_required');
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_workspace_update_entry(%L,%L,%L,%L,%L,%L)',:'season',:'off2_entry','Inactive 2','active',:'off2_version','Back in the pool'),'commissioner_required');
SELECT set_config('test.uid','commish_beta',true);
SELECT pg_temp.expect_error(format('SELECT public.pool_platform_create_entry(%L,%L,%L)',:'season','BETA1','Other tenant'),'commissioner_required');

-- ---------------------------------------------------------------- R2: who created an entry
SELECT set_config('test.uid','cap_assistant',true);
RESET ROLE;
SELECT pg_temp.expect_equal(jsonb_agg(c.actor_auth_user_id ORDER BY e.entry_code),'["cap_assistant","cap_assistant"]','the account that created each entry is recorded')
FROM public.pool_platform_workspace_entry_created c JOIN public.pool_platform_entries e ON e.id=c.entry_id WHERE e.entry_code IN ('CAP511','CAP512');
SELECT pg_temp.expect_equal(to_jsonb(count(*)),'3','one record per creation through the application (CAP511, CAP512 and the entry of the other pool); none for the fillers')
FROM public.pool_platform_workspace_entry_created;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid','commish_alpha',true);
SELECT pg_temp.expect_equal(a.item #>'{created}','true','the roster history of the entry starts with its creation')
FROM (SELECT (e->'activity'->0) AS item FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e WHERE e->>'display_name'='Place 511') a;
SELECT pg_temp.expect_equal(jsonb_build_array(a.item->>'actor',a.item->>'reason',(a.item->>'by_you')::boolean),'["cap.assistant@e2e.invalid","Entry created",false]','naming who created it, to a commissioner')
FROM (SELECT (e->'activity'->0) AS item FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e WHERE e->>'display_name'='Place 511') a;
SELECT pg_temp.expect_equal(a.item->'previous_status','null','a creation changes no status or name')
FROM (SELECT (e->'activity'->0) AS item FROM jsonb_array_elements(public.pool_platform_workspace_roster(:'season')->'entries') e WHERE e->>'display_name'='Place 511') a;
RESET ROLE;
SELECT pg_temp.expect_error('UPDATE public.pool_platform_workspace_entry_created SET actor_auth_user_id=actor_auth_user_id','workspace_audit_immutable');
SELECT pg_temp.expect_error('DELETE FROM public.pool_platform_workspace_entry_created','workspace_audit_immutable');
SELECT pg_temp.expect_error('TRUNCATE public.pool_platform_workspace_entry_created','workspace_audit_immutable');
SELECT pg_temp.expect_error(format('DELETE FROM public.pool_platform_entries WHERE id=(SELECT entry_id FROM public.pool_platform_workspace_entry_created LIMIT 1)'),
  'update or delete on table "pool_platform_entries" violates foreign key constraint "pool_platform_workspace_entry_created_entry_id_fkey" on table "pool_platform_workspace_entry_created"');

ROLLBACK;
\echo COMMISSIONER_WORKSPACE_CONSENT_SQL_PASS
