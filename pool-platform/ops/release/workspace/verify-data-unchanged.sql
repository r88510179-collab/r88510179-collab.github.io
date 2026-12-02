-- Called inside a Commissioner Workspace release transaction, after data-fingerprint.sql and after the changes.
-- A table that was there before and is there now must hold exactly the rows it held. A table the script created
-- must be empty, and a table the script removed must have been empty. Anything else stops the transaction, which
-- rolls back everything the script did.
DO $unchanged$
DECLARE
  v_before jsonb := (SELECT fingerprint FROM pool_workspace_before);
  v_after jsonb := pg_temp.pool_workspace_fingerprint();
  v_problem text;
BEGIN
  IF v_before IS NULL OR v_before='{}'::jsonb THEN RAISE EXCEPTION 'workspace_release_changed_existing_rows: nothing was recorded before the change'; END IF;
  SELECT string_agg(k||' '||COALESCE(v_before->>k,'absent')||' -> '||COALESCE(v_after->>k,'absent'),'; ' ORDER BY k) INTO v_problem
  FROM (SELECT jsonb_object_keys(v_before) AS k UNION SELECT jsonb_object_keys(v_after)) keys
  WHERE CASE WHEN (v_before ? k) AND (v_after ? k) THEN (v_before->>k)<>(v_after->>k)
             ELSE split_part(COALESCE(v_before->>k,v_after->>k),':',1)<>'0' END;
  IF v_problem IS NOT NULL THEN RAISE EXCEPTION 'workspace_release_changed_existing_rows: %',v_problem; END IF;
  RAISE NOTICE 'existing application rows unchanged: %',v_after;
END
$unchanged$;
