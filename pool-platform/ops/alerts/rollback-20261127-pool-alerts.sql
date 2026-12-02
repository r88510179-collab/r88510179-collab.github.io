-- Removes Pool Alerts (migrations/20261127_pool_alerts.sql) completely: the capture triggers, the browser RPCs, the
-- private schema with every device, preference, announcement and delivery in it, and the sender role. Pools, weeks,
-- entries, picks and results are not touched. Run as the database owner, after a backup branch (docs/POOL_ALERTS.md).
-- The sender role holds only USAGE on the Pool Alerts schema, EXECUTE on its functions and its own settings, all of which
-- go with the schema and the role. There is no DROP OWNED BY: on Neon (PostgreSQL 16+) the owner that created the role
-- holds an ADMIN-only membership (no INHERIT, no SET), and DROP OWNED then fails with "permission denied to drop
-- objects" (verified on the staging branch, 2026-11-29). If anything else still depends on the role, DROP ROLE refuses
-- and, the script being one transaction, nothing is committed.
BEGIN;
DROP TRIGGER IF EXISTS pool_platform_alerts_week_open ON public.pool_platform_weeks;
DROP TRIGGER IF EXISTS pool_platform_alerts_results ON public.pool_platform_week_result_revisions;
DROP FUNCTION IF EXISTS public.pool_platform_alerts_config();
DROP FUNCTION IF EXISTS public.pool_platform_alerts_register_device(text,text,text);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_remove_device(text);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_my_settings(text);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_set_preferences(uuid,boolean,boolean,boolean,boolean);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_post_announcement(uuid,text,text);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_withdraw_announcement(uuid,uuid);
DROP FUNCTION IF EXISTS public.pool_platform_alerts_announcements(uuid);
-- The device-check follow-up's one browser RPC (migrations/20261129_pool_alerts_device_checks.sql), when it is applied.
DROP FUNCTION IF EXISTS public.pool_platform_alerts_request_check(text,text);
DROP SCHEMA IF EXISTS pool_platform_alerts CASCADE;
DO $role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA public FROM pool_platform_alerts_sender';
    EXECUTE 'DROP ROLE pool_platform_alerts_sender';
  END IF;
END
$role$;
COMMIT;
