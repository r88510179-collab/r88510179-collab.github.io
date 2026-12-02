-- Called inside a Commissioner Workspace release transaction. One check of the whole application schema against one
-- of the three states this release was reviewed in, chosen by the script that includes it:
--   baseline   the Commercial database as ops/release/predeploy.sql leaves it (the release published from c6a2c96),
--              with the two original invitation functions either still callable by a browser or already retired by
--              ops/release/retire-legacy-invites.sql. The six Workspace migrations were rehearsed on exactly this.
--   installed  the baseline with the six Workspace migrations applied: 19 functions and 6 tables are new, 10 of
--              the released functions have their Workspace bodies, and 11 Workspace functions are callable by a
--              signed-in browser.
--   closed     as installed, with the released bodies back and no Workspace function callable by a browser: what
--              close-workspace.sql leaves. Nine of the ten are exactly the released functions; the tenth,
--              pool_platform_create_entry, is the released body plus the 512-entry capacity guard (closed-functions.sql), so
--              that closing the Workspace does not let a season outgrow what the standings can read. The six tables and
--              every row in them are still there.
-- Anything else stops the transaction, which rolls back everything the script did. Nothing here writes.
-- The stop is workspace_release_baseline_mismatch for baseline and workspace_release_postcondition_failed otherwise.
DO $verify$
DECLARE
  v_state constant text := current_setting('pool_release.workspace_expect',true);
  -- Whether the six Workspace tables must be empty: yes straight after predeployment, no once people have used it.
  v_fresh constant boolean := COALESCE(current_setting('pool_release.workspace_fresh',true),'')='yes';
  v_fail constant text := CASE WHEN current_setting('pool_release.workspace_expect',true)='baseline'
    THEN 'workspace_release_baseline_mismatch' ELSE 'workspace_release_postcondition_failed' END;
  -- One value per function: SHA-256 of its language, SECURITY DEFINER, volatility, result type, configuration
  -- (search_path) and body. The 32 functions of the released core, as predeploy.sql leaves them.
  v_core constant jsonb := '{
    "pool_platform_apply_verified_schedule(p_week_id uuid, p_expected_source_sha256 text, p_tiebreak_required boolean)":"392ccac83e8b36f88cb8fa20c9c5713a07cdd424e6769a80963cbef599c6b386",
    "pool_platform_attest_week_final_results(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_correction_reason text)":"3a3addc6f38d108c590e816cf415713caa2117bf6f71755d47181e1019dae68c",
    "pool_platform_attest_week_final_results_with_source(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_source_reference text, p_correction_reason text)":"bf3abcb9aa7dafd0437894aa8159037c202ab71633312d61a9d92a34d11a36ea",
    "pool_platform_can_read_pool(p_pool_id uuid)":"a8cca7d735e4ba0402e5d1f031c133c8b2ee93da22b34c881adddc458478a7e8",
    "pool_platform_can_read_season(p_season_id uuid)":"574f4272d6c5aabda4fe644dcac3d1ea7a7dc469e79ff35a23cdd725706a975e",
    "pool_platform_claim_email_invite(p_entry_id uuid)":"aff7354e07e8ab2c5ba6fb3e6814850240599dc74f4743eafc96dcf57c1d8f7e",
    "pool_platform_claim_entry_invite(p_invite_token text)":"c4b276c479e9c286f5abcf0718a71f387afea80110bfb11dbe91aae0da9c16e1",
    "pool_platform_commissioner_context(p_pool_slug text)":"5f5e52bfc88c8bd707bf9ffbf8ad9e546c3811c8e0d698cd5b5cd7dacf80b92e",
    "pool_platform_create_draft_week(p_season_id uuid, p_week integer, p_deadline_at timestamp with time zone, p_opens_at timestamp with time zone)":"a74ecc8dba665ee18e348a7aba5d0cc65d28e62141c212c00ed08869a24b5b18",
    "pool_platform_create_email_invite(p_entry_id uuid, p_email text, p_expires_hours integer)":"cef33a98efd0d3a11aacb83ed79a26cf1cd19e2f4d50bac34099c1dfc0971a86",
    "pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)":"89a9e5847a30f6eaf95b8662a4d45192985e8009e02d21fc58ea8d275e4869ad",
    "pool_platform_create_entry_invite(p_entry_id uuid, p_email text, p_expires_hours integer)":"e1ec97b1264167ba1e3eab9ebcf82d21c18e844b00c92d5117f367deb27219df",
    "pool_platform_create_pool(p_tenant_id uuid, p_display_name text, p_pool_type text)":"6187963ea6b8a59cfc33fd464a6bf01d5e306e76e2fee2219aa1050e01c64a19",
    "pool_platform_create_season(p_pool_id uuid, p_season integer)":"4b8839950b19af28847154e174d5ee63d424fde84b9ba8e54c4d3298e8959d93",
    "pool_platform_current_user_email()":"cba7e2ffc0d4c90693cef0a655af12106884a5757090e1198ff99266d4eab85b",
    "pool_platform_current_user_has_verified_email(p_email_normalized text)":"d903ffd4b6b28948b81baf710bb490a64fcbe9db1f94cd27a7f14db642210e1b",
    "pool_platform_current_user_id()":"777433a58368e76ae4802645f9c249ed49c8e19ed72ce1049e47ba2864dc1413",
    "pool_platform_forbid_result_revision_change()":"f3dd5bde6e23a74b1d05069cdd51fc4e68f01987284a09d1c8116aa602984afd",
    "pool_platform_guard_submission_source()":"104ff1158fa22ba3803336c6cb67b731ed737fb01b18d776c49277128cce5684",
    "pool_platform_is_tenant_commissioner(p_tenant_id uuid)":"68030ede58662611ce15425a7698598279fba696c3668c8c7539bd490e70a2c6",
    "pool_platform_list_commissioner_pools()":"f9ce2551e1721f357abb3a873980a559e55989a63a5417df9af32168f7843aad",
    "pool_platform_list_participant_pools()":"8ad7282fc89498e35c241af3d20aa61a884fa38804a3bb9107302ce01cfcab13",
    "pool_platform_open_verified_week(p_week_id uuid, p_expected_source_sha256 text, p_confirm boolean)":"af4421c1798efb7fc2eb6cac770863c72a9d1031ec3911b4185d0421f125b72d",
    "pool_platform_participant_context(p_pool_slug text, p_season integer, p_week integer)":"ca97b25f634df6fa3aa085dc8bd3ac54a6437f0f73ab4008995e61f17b460d29",
    "pool_platform_payload_valid(p_pool_type text, p_week_config jsonb, p_entry_id uuid, p_week_id uuid, p_payload jsonb)":"37661bbc3a67b3c1a7d1b696a13dc10282d40a5fc5e729c5375805ca2d7eea58",
    "pool_platform_save_draft_schedule(p_week_id uuid, p_config jsonb)":"6cf737fc1e1abdb9e1d854ef96b7777ba6e19a4b5519bd539cdf90ae3084e062",
    "pool_platform_season_standings_snapshot(p_pool_id uuid, p_season integer)":"be52c5330b14fc8bcc4a8efdd9c5266082fe85a3d5dc62dae96b6a47de18b9a3",
    "pool_platform_submit_batch(p_week_id uuid, p_source text, p_items jsonb)":"e0e3e289897855a51f00fa88993befa3c37a2369ad5e7441aa551b30a35e7359",
    "pool_platform_submit_entry(p_week_id uuid, p_entry_id uuid, p_source text, p_payload jsonb)":"957635fdc567888d60dd7f91fb9400daad5a48ad8a9b6bc489433b161e6fbd4e",
    "pool_platform_verified_schedule_preview(p_week_id uuid)":"b41cb1b33f53e24ec5d3d1b4c21579789a0c895a9ad4cda1c41732d196942dfc",
    "pool_platform_week_projection_snapshot(p_week_id uuid)":"611472672a3263f592d2f5a56c78fac4102fdadd50b32c92453657a4cd335b76",
    "pool_platform_week_result_snapshot(p_week_id uuid)":"04df7e54507a077266c369c0fc75143466320e75c7cb1a296da806d6812d9b37"
  }';
  -- What the six migrations leave: 19 new functions, and the Workspace bodies of 10 released ones.
  v_workspace constant jsonb := '{
    "pool_platform_attest_week_final_results(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_correction_reason text)":"dd382050ab298fbe45fd6e3f35e2637714a45efa544e89185a4bbbd49530d55b",
    "pool_platform_attest_week_final_results_with_source(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_source_reference text, p_correction_reason text)":"93676d63218732d18b59a1ef6c6c39fdb756519516e1c22c9b46c7c209a43919",
    "pool_platform_commissioner_context(p_pool_slug text)":"356a6f2f300d4bbf29e0de11e999e4da445b7160be5ff79130e5142f411577d7",
    "pool_platform_create_email_invite(p_entry_id uuid, p_email text, p_expires_hours integer)":"2a006708654f12a22c85d63850d0118e546fc970641edf74db03c4d992c9d7bd",
    "pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)":"3a95200736a6b93a4e63d40af2640bd3152226bfe26184643f74c217e168e506",
    "pool_platform_create_pool(p_tenant_id uuid, p_display_name text, p_pool_type text)":"c4d40c907063677a07bef44fcdd93967ee23aaa749c6db802a30602077716b02",
    "pool_platform_list_commissioner_pools()":"b9522ea751284dfc39df40bb831780cd6befdf1f08364ce1b349b44c86845479",
    "pool_platform_season_standings_snapshot(p_pool_id uuid, p_season integer)":"ddb33d8e8544d36184430f4d4eb1bf85a5cd4bf2df43d3d4e56cb4ebb28a534a",
    "pool_platform_week_projection_snapshot(p_week_id uuid)":"462507254a68ae75449e4d446bff3c14709669caa3d273c9fa2f5b34b9ba15d8",
    "pool_platform_week_result_snapshot(p_week_id uuid)":"66b7d1f4d23f39e1705746094e387580b0ce4107d2fe7aecb54bb41cf62a01d9",
    "pool_platform_workspace_accept_staff_invite(p_invite_id uuid)":"9d904f809172451bd0099f10dd0065d26c0d8f7e2f98309d43b3716f13268b74",
    "pool_platform_workspace_audit_immutable()":"471890eef265f343a4cf0fceb2b37a1348d51cea31e857ac1d5ba963b441116a",
    "pool_platform_workspace_can(p_pool_id uuid, p_capability text)":"bdd871110d484f335463c2d1059ede6e0603c8c900550339e1bd56fe9a9222a2",
    "pool_platform_workspace_email(p_email text)":"5e5fd7c74eb808c0b3b5aff46d6bf67a844f5d27fd44c3b4b9ad574a1a867add",
    "pool_platform_workspace_invite_staff(p_pool_id uuid, p_email text, p_role text, p_expires_hours integer)":"f874ff30b79b5bacd538e44e38d401d77d50602da71ff3194e0a57d8da48ed0e",
    "pool_platform_workspace_lock_players(p_pool_id uuid)":"665a9dd9b5e1e263ebc0814dafb8cc5a36cb100212d2b962ea657ffbc55ba49f",
    "pool_platform_workspace_my_staff_invites()":"2fe2a09d413ddf1164dfbafbee89ae01e006fd10698b3c499d4c45a182409b18",
    "pool_platform_workspace_result_history(p_week_id uuid)":"05478acb1569ed1fe1dbadccbb8055bcd1dc6935f55fd62cc68a2be30535343b",
    "pool_platform_workspace_revoke_invite(p_season_id uuid, p_entry_id uuid)":"b52cbc7057c0801d7db4a0791a5823fa7e6a2d78428b94a595619805ffc73c05",
    "pool_platform_workspace_revoke_invite(p_season_id uuid, p_entry_id uuid, p_expected_grant_id uuid)":"2be73f458a95e34f2dc6baf8cabfcd962aa8419a2edba6d4e5fda147ad7326b9",
    "pool_platform_workspace_revoke_invite_locked(p_season_id uuid, p_entry_id uuid, p_expected_grant_id uuid)":"6aa0fddfc8938531d8e39b9602eb62a51da6d8cad86b3437b019ebe535dc9197",
    "pool_platform_workspace_revoke_staff_invite(p_pool_id uuid, p_invite_id uuid)":"9ef77c2dda60ba9a66942ea19bc6469e9783658e03aa286754eeec0ef025fd81",
    "pool_platform_workspace_role(p_pool_id uuid)":"73099f0a04935b6a2a4733cba27d932c3b4c4d3f933e5d4bde1bd0452352cf15",
    "pool_platform_workspace_roster(p_season_id uuid)":"fd62e38a7be75afb8a96a13a459225c262cac002003b1a89f90cf0d1d4e0557a",
    "pool_platform_workspace_set_staff(p_pool_id uuid, p_user_id text, p_email text, p_role text, p_expected_revision integer)":"79d8b6766084f85cbc690d08d9b08d832b90d76682ee6d18af95bcfe981fb71e",
    "pool_platform_workspace_staff_context(p_pool_id uuid)":"99f0611d1b3dc9b39c4c3632a997a3b6b43d233dee73c01aa88ec06f65739506",
    "pool_platform_workspace_staff_invite_guard()":"b4c0a67d4190148a91c6c690d38632e3c6557eafd41ff0d2872d053fb3f7ba0f",
    "pool_platform_workspace_text_ok(p_text text)":"91f9439f521bacdcb44522bb1028babbc70b3e573ee70a224aa76e9d5f512936",
    "pool_platform_workspace_update_entry(p_season_id uuid, p_entry_id uuid, p_display_name text, p_status text, p_expected_updated_at timestamp with time zone, p_reason text)":"3b22b2414ea71828b146782ff223fbfab0f79e25c98c2d1a5b709242166efaf5"
  }';
  -- What close-workspace.sql leaves in place of the released body of the one function that keeps a guard while the
  -- Workspace is closed: the released body plus the capacity check (ops/release/workspace/closed-functions.sql).
  v_closed constant jsonb := '{
    "pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)":"14e0f492784f6dc97572794386ee45bc8cbf8509ebcbb4ab600eee66c14e1c92"
  }';
  -- Released functions a signed-in browser may call, whatever the state.
  v_core_browser constant text[] := ARRAY[
    'pool_platform_apply_verified_schedule(p_week_id uuid, p_expected_source_sha256 text, p_tiebreak_required boolean)',
    'pool_platform_attest_week_final_results_with_source(p_week_id uuid, p_expected_revision integer, p_results jsonb, p_source_sha256 text, p_source_reference text, p_correction_reason text)',
    'pool_platform_can_read_pool(p_pool_id uuid)',
    'pool_platform_can_read_season(p_season_id uuid)',
    'pool_platform_claim_email_invite(p_entry_id uuid)',
    'pool_platform_commissioner_context(p_pool_slug text)',
    'pool_platform_create_draft_week(p_season_id uuid, p_week integer, p_deadline_at timestamp with time zone, p_opens_at timestamp with time zone)',
    'pool_platform_create_email_invite(p_entry_id uuid, p_email text, p_expires_hours integer)',
    'pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)',
    'pool_platform_create_pool(p_tenant_id uuid, p_display_name text, p_pool_type text)',
    'pool_platform_create_season(p_pool_id uuid, p_season integer)',
    'pool_platform_current_user_id()',
    'pool_platform_is_tenant_commissioner(p_tenant_id uuid)',
    'pool_platform_list_commissioner_pools()',
    'pool_platform_list_participant_pools()',
    'pool_platform_open_verified_week(p_week_id uuid, p_expected_source_sha256 text, p_confirm boolean)',
    'pool_platform_participant_context(p_pool_slug text, p_season integer, p_week integer)',
    'pool_platform_save_draft_schedule(p_week_id uuid, p_config jsonb)',
    'pool_platform_season_standings_snapshot(p_pool_id uuid, p_season integer)',
    'pool_platform_submit_batch(p_week_id uuid, p_source text, p_items jsonb)',
    'pool_platform_submit_entry(p_week_id uuid, p_entry_id uuid, p_source text, p_payload jsonb)',
    'pool_platform_verified_schedule_preview(p_week_id uuid)',
    'pool_platform_week_projection_snapshot(p_week_id uuid)',
    'pool_platform_week_result_snapshot(p_week_id uuid)'];
  -- The two original invitation functions: callable until retire-legacy-invites.sql, both or neither.
  v_legacy constant text[] := ARRAY[
    'pool_platform_claim_entry_invite(p_invite_token text)',
    'pool_platform_create_entry_invite(p_entry_id uuid, p_email text, p_expires_hours integer)'];
  -- Workspace functions a signed-in browser may call while the Workspace is installed and not closed.
  v_workspace_browser constant text[] := ARRAY[
    'pool_platform_workspace_result_history(p_week_id uuid)',
    'pool_platform_workspace_revoke_invite(p_season_id uuid, p_entry_id uuid)',
    'pool_platform_workspace_revoke_invite(p_season_id uuid, p_entry_id uuid, p_expected_grant_id uuid)',
    'pool_platform_workspace_roster(p_season_id uuid)',
    'pool_platform_workspace_set_staff(p_pool_id uuid, p_user_id text, p_email text, p_role text, p_expected_revision integer)',
    'pool_platform_workspace_staff_context(p_pool_id uuid)',
    'pool_platform_workspace_update_entry(p_season_id uuid, p_entry_id uuid, p_display_name text, p_status text, p_expected_updated_at timestamp with time zone, p_reason text)',
    'pool_platform_workspace_accept_staff_invite(p_invite_id uuid)',
    'pool_platform_workspace_invite_staff(p_pool_id uuid, p_email text, p_role text, p_expires_hours integer)',
    'pool_platform_workspace_my_staff_invites()',
    'pool_platform_workspace_revoke_staff_invite(p_pool_id uuid, p_invite_id uuid)'
  ];
  v_readable constant text[] := ARRAY['pool_platform_entries','pool_platform_entry_invites','pool_platform_memberships',
    'pool_platform_pools','pool_platform_seasons','pool_platform_submission_audit','pool_platform_submissions',
    'pool_platform_tenants','pool_platform_weeks'];
  v_core_closed constant text[] := ARRAY['pool_platform_email_invite_grants','pool_platform_verified_schedule_catalog',
    'pool_platform_week_operations_audit','pool_platform_week_result_evidence','pool_platform_week_result_revisions'];
  v_workspace_tables constant text[] := ARRAY['pool_platform_workspace_entry_audit','pool_platform_workspace_entry_created',
    'pool_platform_workspace_invite_audit','pool_platform_workspace_staff_invites',
    'pool_platform_workspace_staff','pool_platform_workspace_staff_audit'];
  -- Every trigger on an application table, as table.trigger: the pick-source guard and the append-only guards on
  -- recorded results; then the Workspace's, which refuse UPDATE, DELETE and TRUNCATE on its three audit tables.
  v_core_triggers constant text[] := ARRAY[
    'pool_platform_submissions.pool_platform_submission_source_guard',
    'pool_platform_week_result_evidence.pool_platform_result_evidence_immutable',
    'pool_platform_week_result_evidence.pool_platform_result_evidence_no_truncate',
    'pool_platform_week_result_revisions.pool_platform_result_revisions_immutable',
    'pool_platform_week_result_revisions.pool_platform_result_revisions_no_truncate'];
  v_workspace_triggers constant text[] := ARRAY[
    'pool_platform_workspace_entry_audit.pool_platform_workspace_entry_audit_immutable',
    'pool_platform_workspace_entry_audit.pool_platform_workspace_entry_audit_no_truncate',
    'pool_platform_workspace_entry_created.pool_platform_workspace_entry_created_immutable',
    'pool_platform_workspace_entry_created.pool_platform_workspace_entry_created_no_truncate',
    'pool_platform_workspace_invite_audit.pool_platform_workspace_invite_audit_immutable',
    'pool_platform_workspace_invite_audit.pool_platform_workspace_invite_audit_no_truncate',
    'pool_platform_workspace_staff_audit.pool_platform_workspace_staff_audit_immutable',
    'pool_platform_workspace_staff_audit.pool_platform_workspace_staff_audit_no_truncate',
    'pool_platform_workspace_staff_invites.pool_platform_workspace_staff_invites_guard',
    'pool_platform_workspace_staff_invites.pool_platform_workspace_staff_invites_no_truncate'];
  v_functions jsonb;
  v_tables text[];
  v_triggers text[];
  v_actual jsonb;
  v_found text[];
  v_problem text;
  v_legacy_open boolean;
  r record;
BEGIN
  IF v_state IS NULL OR v_state NOT IN ('baseline','installed','closed')
    THEN RAISE EXCEPTION 'workspace_release_postcondition_failed: no expected state was named'; END IF;
  -- jsonb || keeps the right-hand value of a key both sides have: for closed, the released body wins over the Workspace's for
  -- the ten replaced functions, and the closed-state body wins over the released one for create_entry.
  v_functions := CASE v_state WHEN 'baseline' THEN v_core WHEN 'installed' THEN v_core||v_workspace ELSE v_workspace||v_core||v_closed END;
  v_tables := CASE WHEN v_state='baseline' THEN v_readable||v_core_closed ELSE v_readable||v_core_closed||v_workspace_tables END;
  v_triggers := CASE WHEN v_state='baseline' THEN v_core_triggers ELSE v_core_triggers||v_workspace_triggers END;

  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('authenticated','anonymous'))<>2
    THEN RAISE EXCEPTION '%: the Data API roles authenticated and anonymous must both exist',v_fail; END IF;

  -- Functions: exactly the reviewed set, each with exactly the reviewed attributes and body.
  SELECT COALESCE(jsonb_object_agg(p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
           encode(sha256(convert_to(concat_ws(E'\n',l.lanname,p.prosecdef::text,p.provolatile::text,pg_get_function_result(p.oid),
             COALESCE(array_to_string(p.proconfig,','),''),p.prosrc),'UTF8')),'hex')),'{}'::jsonb)
    INTO v_actual
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
  WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_%';
  IF v_actual IS DISTINCT FROM v_functions THEN
    SELECT string_agg(k||CASE WHEN NOT (v_functions ? k) THEN ' exists but is not part of this state'
                              WHEN NOT (v_actual ? k) THEN ' is missing'
                              ELSE ' is not the reviewed function (body, search_path, SECURITY DEFINER, volatility or result)' END,'; ' ORDER BY k)
      INTO v_problem
    FROM (SELECT jsonb_object_keys(v_functions) AS k UNION SELECT jsonb_object_keys(v_actual)) keys
    WHERE (v_functions->>k) IS DISTINCT FROM (v_actual->>k);
    RAISE EXCEPTION '%: %',v_fail,v_problem;
  END IF;

  -- Who may call them: nobody without signing in; a signed-in browser exactly the reviewed ones; and everything a
  -- browser can call runs as its owner with a search path of its own.
  FOR r IN SELECT p.oid,p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS f,p.prosecdef,p.proowner,
             COALESCE(array_to_string(p.proconfig,','),'') AS config,
             EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) x WHERE x.grantee=0) AS open_to_public
           FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
           WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_%' ORDER BY 2 LOOP
    IF r.proowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user)
      THEN RAISE EXCEPTION '%: % is not owned by %',v_fail,r.f,current_user; END IF;
    IF r.open_to_public OR has_function_privilege('anonymous',r.oid,'EXECUTE')
      THEN RAISE EXCEPTION '%: % is callable without signing in',v_fail,r.f; END IF;
    IF r.f=ANY(v_legacy) THEN
      IF v_legacy_open IS NULL THEN v_legacy_open := has_function_privilege('authenticated',r.oid,'EXECUTE');
      ELSIF v_legacy_open IS DISTINCT FROM has_function_privilege('authenticated',r.oid,'EXECUTE')
        THEN RAISE EXCEPTION '%: only one of the two original invitation functions is callable by a browser',v_fail; END IF;
    ELSIF has_function_privilege('authenticated',r.oid,'EXECUTE') IS DISTINCT FROM
          (r.f=ANY(v_core_browser) OR (v_state='installed' AND r.f=ANY(v_workspace_browser)))
      THEN RAISE EXCEPTION '%: % has the wrong browser access',v_fail,r.f; END IF;
    IF has_function_privilege('authenticated',r.oid,'EXECUTE') AND (NOT r.prosecdef OR r.config NOT LIKE 'search_path=%')
      THEN RAISE EXCEPTION '%: % must be SECURITY DEFINER with a fixed search_path',v_fail,r.f; END IF;
  END LOOP;

  -- Tables: exactly the reviewed set, row-level security on every one, and no browser role beyond reading the nine.
  SELECT COALESCE(array_agg(c.relname::text ORDER BY c.relname),ARRAY[]::text[]) INTO v_found
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname LIKE 'pool\_platform\_%';
  IF v_found IS DISTINCT FROM (SELECT array_agg(t ORDER BY t) FROM unnest(v_tables) t)
    THEN RAISE EXCEPTION '%: tables found are %',v_fail,array_to_string(v_found,', '); END IF;
  FOR r IN SELECT c.oid,n.nspname||'.'||c.relname AS t,c.relname::text AS name,c.relkind,c.relrowsecurity,c.relowner,
             EXISTS (SELECT 1 FROM aclexplode(COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 's' ELSE 'r' END::"char",c.relowner))) x WHERE x.grantee=0) AS open_to_public
           FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE c.relkind IN ('r','p','S') AND ((n.nspname='public' AND c.relname LIKE 'pool\_platform\_%')
              OR (n.nspname='pool_platform_private')) ORDER BY 2 LOOP
    IF r.open_to_public THEN RAISE EXCEPTION '%: % is granted to PUBLIC',v_fail,r.t; END IF;
    IF r.relkind='S' THEN
      IF has_sequence_privilege('authenticated',r.oid,'USAGE') OR has_sequence_privilege('authenticated',r.oid,'SELECT')
         OR has_sequence_privilege('authenticated',r.oid,'UPDATE') OR has_sequence_privilege('anonymous',r.oid,'USAGE')
         OR has_sequence_privilege('anonymous',r.oid,'SELECT') OR has_sequence_privilege('anonymous',r.oid,'UPDATE')
        THEN RAISE EXCEPTION '%: a browser role can use sequence %',v_fail,r.t; END IF;
      CONTINUE;
    END IF;
    IF r.name=ANY(v_workspace_tables) AND r.relowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user)
      THEN RAISE EXCEPTION '%: % is not owned by %',v_fail,r.t,current_user; END IF;
    IF NOT r.relrowsecurity THEN RAISE EXCEPTION '%: % has no row-level security',v_fail,r.t; END IF;
    IF has_any_column_privilege('anonymous',r.oid,'SELECT') OR has_any_column_privilege('anonymous',r.oid,'INSERT')
       OR has_any_column_privilege('anonymous',r.oid,'UPDATE') OR has_table_privilege('anonymous',r.oid,'DELETE')
       OR has_table_privilege('anonymous',r.oid,'TRUNCATE') OR has_any_column_privilege('anonymous',r.oid,'REFERENCES')
       OR has_table_privilege('anonymous',r.oid,'TRIGGER')
      THEN RAISE EXCEPTION '%: % is reachable without signing in',v_fail,r.t; END IF;
    IF has_any_column_privilege('authenticated',r.oid,'INSERT') OR has_any_column_privilege('authenticated',r.oid,'UPDATE')
       OR has_table_privilege('authenticated',r.oid,'DELETE') OR has_table_privilege('authenticated',r.oid,'TRUNCATE')
       OR has_any_column_privilege('authenticated',r.oid,'REFERENCES') OR has_table_privilege('authenticated',r.oid,'TRIGGER')
      THEN RAISE EXCEPTION '%: a signed-in browser can write %',v_fail,r.t; END IF;
    IF has_any_column_privilege('authenticated',r.oid,'SELECT') IS DISTINCT FROM (r.t LIKE 'public.%' AND r.name=ANY(v_readable))
      THEN RAISE EXCEPTION '%: % has the wrong browser read access',v_fail,r.t; END IF;
  END LOOP;
  IF NOT COALESCE((SELECT c.relrowsecurity FROM pg_class c WHERE c.oid=to_regclass('pool_platform_private.auth_issuer')),false)
     OR (SELECT count(*) FROM pool_platform_private.auth_issuer)<>1
    THEN RAISE EXCEPTION '%: pool_platform_private.auth_issuer must have row-level security and hold exactly one issuer',v_fail; END IF;

  -- Policies: the nine reviewed read policies on the nine readable tables and nothing else. A table without a
  -- policy shows a browser role no row even if a grant strayed onto it.
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND NOT (tablename=ANY(v_readable)))
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=ANY(v_readable))<>9
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname IN ('public','pool_platform_private')
                AND (cmd<>'SELECT' OR roles::text<>'{authenticated}'))
    THEN RAISE EXCEPTION '%: the row-level policies are not the nine reviewed read policies',v_fail; END IF;

  -- Triggers: exactly the reviewed ones, every one enabled. They are what makes recorded results and the Workspace
  -- audit tables append-only, for the owner as for anyone.
  SELECT COALESCE(array_agg(c.relname||'.'||t.tgname ORDER BY c.relname,t.tgname),ARRAY[]::text[]) INTO v_found
  FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE NOT t.tgisinternal AND n.nspname IN ('public','pool_platform_private');
  IF v_found IS DISTINCT FROM (SELECT array_agg(t ORDER BY t) FROM unnest(v_triggers) t)
    THEN RAISE EXCEPTION '%: triggers found are %',v_fail,array_to_string(v_found,', '); END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE NOT t.tgisinternal AND n.nspname IN ('public','pool_platform_private') AND t.tgenabled<>'O')
    THEN RAISE EXCEPTION '%: a trigger is disabled',v_fail; END IF;
  IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE NOT t.tgisinternal AND c.relname IN ('pool_platform_week_result_revisions','pool_platform_week_result_evidence')
        AND t.tgfoid='public.pool_platform_forbid_result_revision_change()'::regprocedure)<>4
    THEN RAISE EXCEPTION '%: the append-only guards on recorded results are incomplete',v_fail; END IF;
  IF v_state<>'baseline' THEN
    -- Each audit table: a row trigger before UPDATE or DELETE and a statement trigger before TRUNCATE, both raising.
    IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        WHERE NOT t.tgisinternal AND c.relname IN ('pool_platform_workspace_staff_audit','pool_platform_workspace_entry_audit','pool_platform_workspace_invite_audit',
          'pool_platform_workspace_entry_created','pool_platform_workspace_staff_invites')
          AND t.tgfoid='public.pool_platform_workspace_audit_immutable()'::regprocedure
          AND ((t.tgname LIKE '%\_immutable' AND (t.tgtype & 1)=1 AND (t.tgtype & 2)=2 AND (t.tgtype & 8)=8 AND (t.tgtype & 16)=16)
            OR (t.tgname LIKE '%\_no\_truncate' AND (t.tgtype & 1)=0 AND (t.tgtype & 2)=2 AND (t.tgtype & 32)=32)))<>9
      THEN RAISE EXCEPTION '%: the append-only guards on the Workspace audit tables are incomplete',v_fail; END IF;
    -- The invitation table: a row may be claimed or revoked once, and never otherwise changed or deleted.
    IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        WHERE NOT t.tgisinternal AND c.relname='pool_platform_workspace_staff_invites'
          AND t.tgfoid='public.pool_platform_workspace_staff_invite_guard()'::regprocedure
          AND t.tgname='pool_platform_workspace_staff_invites_guard'
          AND (t.tgtype & 1)=1 AND (t.tgtype & 2)=2 AND (t.tgtype & 8)=8 AND (t.tgtype & 16)=16)<>1
      THEN RAISE EXCEPTION '%: the guard on the staff invitations is incomplete',v_fail; END IF;
    IF v_fresh AND (EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff)
       OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff_audit)
       OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_entry_audit)
       OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_invite_audit)
       OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_entry_created)
       OR EXISTS (SELECT 1 FROM public.pool_platform_workspace_staff_invites))
      THEN RAISE EXCEPTION '%: a new Workspace table already holds rows',v_fail; END IF;
  END IF;
  RAISE NOTICE 'schema and privileges are the reviewed "%" state: % functions, % tables, % triggers, original invitation functions %',
    v_state,(SELECT count(*) FROM jsonb_object_keys(v_functions)),cardinality(v_tables),cardinality(v_triggers),
    CASE WHEN v_legacy_open THEN 'callable' ELSE 'retired' END;
END
$verify$;
