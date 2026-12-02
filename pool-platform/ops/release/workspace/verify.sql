\set ON_ERROR_STOP on
-- Read-only. Proves, at any time, that the schema is exactly one of the three reviewed states (baseline, installed
-- or closed: see verify-schema.sql), or stops and names the first thing that is not. For the record after a release
-- step, after the Data API was refreshed, on a restored copy, or weeks later to show nothing has drifted.
--   psql -X -v state=installed -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/verify.sql
BEGIN TRANSACTION READ ONLY;
\ir ../verify-target.sql
SELECT set_config('pool_release.workspace_expect',:'state',true) AS expecting,
       set_config('pool_release.workspace_fresh','no',true) AS fresh \gset workspace_
\ir verify-schema.sql
COMMIT;
