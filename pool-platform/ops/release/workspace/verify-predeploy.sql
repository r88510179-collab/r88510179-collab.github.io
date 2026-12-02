-- Called inside the predeployment transaction, after the baseline check and before anything changes. Conditions that
-- must hold for the Workspace to be installed at all, beyond the schema being the released one.
--
-- An original (bearer-token) invitation that is still outstanding while the original claim function can still be called
-- is not something the Workspace can withdraw: withdrawing an invitation and deactivating an entry in the Workspace act on
-- verified-email invitations only, and the original claim function does not look at the entry's status. Whoever holds the
-- token could claim an entry a commissioner had deactivated. Retire the original invitations first (retire-legacy-invites.sql
-- in the released runbook, which itself refuses while one is outstanding), or let the outstanding ones be claimed or expire.
DO $predeploy$
DECLARE
  v_outstanding bigint;
BEGIN
  IF NOT has_function_privilege('authenticated','public.pool_platform_claim_entry_invite(text)','EXECUTE') THEN RETURN; END IF;
  SELECT count(*) INTO v_outstanding FROM public.pool_platform_entry_invites i
    JOIN public.pool_platform_entries e ON e.id=i.entry_id JOIN public.pool_platform_seasons s ON s.id=e.season_id
    JOIN public.pool_platform_pools p ON p.id=s.pool_id JOIN public.pool_platform_tenants t ON t.id=p.tenant_id
    WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND e.owner_auth_user_id IS NULL
      AND e.status='active' AND s.status IN ('setup','active') AND p.status='active' AND t.status='active';
  IF v_outstanding>0 THEN
    RAISE EXCEPTION 'workspace_release_predeploy_refused: % original invitation(s) are outstanding and the original claim function is still callable by a browser; retire or settle them first',v_outstanding;
  END IF;
END
$predeploy$;
