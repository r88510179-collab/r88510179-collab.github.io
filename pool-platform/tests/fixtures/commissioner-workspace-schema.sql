\set ON_ERROR_STOP on
-- Apply after final-results-e2e-db-fixture.sql and only to a disposable database.
-- Pass -v followup=0 to load only the two 20261117 workspace migrations, or -v review_fixes=0 to
-- load through 20261118_commissioner_workspace_followup.sql.
\if :{?followup}
\else
\set followup 1
\endif
\if :{?review_fixes}
\else
\set review_fixes 1
\endif
DO $$
BEGIN
  IF current_database() !~ '^pool_e2e[a-z0-9_]*$'
    OR NOT EXISTS(SELECT 1 FROM public.e2e_disposable_marker WHERE purpose='disposable-e2e-only')
    THEN RAISE EXCEPTION 'disposable_e2e_database_required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anonymous') THEN CREATE ROLE anonymous; END IF;
END;
$$;

CREATE SCHEMA neon_auth;
CREATE TABLE neon_auth."user" (
  id text PRIMARY KEY,email text NOT NULL,"emailVerified" boolean NOT NULL,banned boolean
);
CREATE TABLE neon_auth.account ("userId" text NOT NULL REFERENCES neon_auth."user"(id));
INSERT INTO neon_auth."user" VALUES
 ('workspace_helper','helper@e2e.invalid',true,false),
 ('workspace_pending','pending@e2e.invalid',false,false),
 ('workspace_linked','linked@e2e.invalid',true,false),
 ('commish_alpha','commish.alpha@e2e.invalid',true,false),
 ('cocommish_alpha','cocommish.alpha@e2e.invalid',true,false),
 ('commish_beta','commish.beta@e2e.invalid',true,false),
 ('alice','alice@e2e.invalid',true,false);
INSERT INTO neon_auth.account VALUES ('workspace_linked');

CREATE FUNCTION public.pool_platform_current_user_email() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT email FROM neon_auth."user" WHERE id=public.pool_platform_current_user_id()
$$;
CREATE FUNCTION public.pool_platform_current_user_has_verified_email(p_email_normalized text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM neon_auth."user"
    WHERE id=public.pool_platform_current_user_id() AND email=p_email_normalized AND "emailVerified"=true)
$$;

INSERT INTO public.pool_platform_pools(id,tenant_id,slug,display_name,pool_type) VALUES
 ('b0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000001',
  'e2e-alpha-secondary','E2E Alpha Other Pool','pickem');
INSERT INTO public.pool_platform_seasons(id,pool_id,season,status) VALUES
 ('c0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000003',2026,'active');

\ir ../../migrations/20261103_commissioner_entry_create.sql
\ir ../../migrations/20261104_phase9_pool_season_onboarding.sql
\ir ../../migrations/20261104_phase9_sso_safe_email_invites.sql
\ir ../../migrations/20261117_commissioner_workspace_access.sql
\ir ../../migrations/20261117_commissioner_workspace_operations.sql
\if :followup
\ir ../../migrations/20261118_commissioner_workspace_followup.sql
\if :review_fixes
\ir ../../migrations/20261119_commissioner_workspace_review_fixes.sql
\ir ../../migrations/20261125_commissioner_workspace_lock_order.sql
\ir ../../migrations/20261126_commissioner_workspace_capacity_and_staff_consent.sql
\endif
\endif
