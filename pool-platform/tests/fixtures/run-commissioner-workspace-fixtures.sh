#!/usr/bin/env bash
# The Commissioner Workspace SQL checks, in four disposable databases of the PostgreSQL the PG* variables name
# (a loopback or socket host only; each database is dropped first, so the script can be run again):
#   1. the workspace as the two 20261117 migrations leave it (a backend the follow-up was not applied to);
#   2. the same checks with the follow-up and review corrections applied;
#   3. the follow-up's own checks: each defect shown on the earlier schema, then every correction, who may do what
#      for every kind of account, the participant operations and the audit records;
#   4. the review corrections: stale turns in staff and invitation management, archived finals and visible text;
#   5. entry capacity and attribution, and pool roles by invitation (tests/fixtures/commissioner-workspace-consent-db-fixture.sql).
set -euo pipefail
for host in "${PGHOST:-}" "${PGHOSTADDR:-}"; do
  case "$host" in *,*) echo 'refusing multiple hosts' >&2; exit 64;; ''|/*|localhost|127.0.0.1|::1) ;; *) echo 'refusing a PostgreSQL host that is not this machine' >&2; exit 64 ;; esac
done
if [[ -n "${PGSERVICE:-}" || "${PGDATABASE:-}" == *'='* || "${PGDATABASE:-}" == *'://'* ]]; then
  echo 'refusing service or connection-string database override' >&2; exit 64
fi
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
admin="${PGDATABASE:-postgres}"
run(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
prepare(){
  run -d "$admin" -c "DROP DATABASE IF EXISTS $1 WITH (FORCE)" -c "CREATE DATABASE $1"
  run -d "$1" -f "$here/../e2e/final-results-e2e-db-fixture.sql" >/dev/null
  run -d "$1" -f "$here/deployed/qa-submission-paths-20261112.sql" >/dev/null
}
run -d "$admin" -Atc 'SHOW server_version'
prepare pool_e2e_workspace_before_followup
run -d pool_e2e_workspace_before_followup -v followup=0 -f "$here/commissioner-workspace-db-fixture.sql"
prepare pool_e2e_workspace_sql
run -d pool_e2e_workspace_sql -f "$here/commissioner-workspace-db-fixture.sql"
prepare pool_e2e_workspace_followup_sql
run -d pool_e2e_workspace_followup_sql -f "$here/commissioner-workspace-followup-db-fixture.sql"
prepare pool_e2e_workspace_review_sql
run -d pool_e2e_workspace_review_sql -f "$here/commissioner-workspace-review-db-fixture.sql"
prepare pool_e2e_workspace_consent_sql
run -d pool_e2e_workspace_consent_sql -f "$here/commissioner-workspace-consent-db-fixture.sql"
echo COMMISSIONER_WORKSPACE_FIXTURES_PASS
