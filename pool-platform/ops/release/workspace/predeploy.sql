\set ON_ERROR_STOP on
-- Commissioner Workspace predeployment. One transaction: any error, including a failed check, rolls back every
-- statement and leaves the database as it was. It checks the target and that the schema is exactly the released
-- Commercial schema and that no original invitation could still be claimed, blocks writes to the existing tables,
-- applies the Workspace migrations in manifest order (migrations.sql, built from them: see manifest.json), and commits
-- only if the schema and the browser privileges are exactly the reviewed ones, the six new tables are empty and no
-- existing row changed.
--   psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/predeploy.sql
BEGIN;
\ir ../verify-target.sql
SELECT set_config('pool_release.workspace_expect','baseline',true) AS expecting \gset workspace_
\ir verify-schema.sql
\ir verify-predeploy.sql
\ir data-fingerprint.sql
\ir migrations.sql
SELECT set_config('pool_release.workspace_expect','installed',true) AS expecting,
       set_config('pool_release.workspace_fresh','yes',true) AS fresh \gset workspace_
\ir verify-schema.sql
\ir verify-data-unchanged.sql
COMMIT;
