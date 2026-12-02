#!/usr/bin/env bash
# The Pool Alerts SQL checks (tests/fixtures/pool-alerts-db-fixture.sql) in a disposable database of the PostgreSQL
# the PG* variables name (a loopback or socket host only; the database is dropped first, so the script can be run again):
# two tenants, who may enroll, choose, post and read, what the sender may touch, revocation at send time, sealed picks.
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
run -d "$admin" -Atc 'SHOW server_version'
run -d "$admin" -c "DROP DATABASE IF EXISTS pool_e2e_alerts_sql WITH (FORCE)" -c "CREATE DATABASE pool_e2e_alerts_sql"
run -d pool_e2e_alerts_sql -f "$here/../e2e/final-results-e2e-db-fixture.sql" >/dev/null
run -d pool_e2e_alerts_sql -f "$here/deployed/qa-submission-paths-20261112.sql" >/dev/null
run -d pool_e2e_alerts_sql -f "$here/pool-alerts-db-fixture.sql"
# Rollback removes everything it added and nothing else; the migration then applies again on the same database.
run -d pool_e2e_alerts_sql -f "$here/../../ops/alerts/rollback-20261127-pool-alerts.sql"
left="$(run -d pool_e2e_alerts_sql -Atc "SELECT (SELECT count(*) FROM pg_namespace WHERE nspname='pool_platform_alerts')
  + (SELECT count(*) FROM pg_proc WHERE proname LIKE 'pool_platform_alerts%')
  + (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'pool_platform_alerts%')
  + (SELECT count(*) FROM pg_roles WHERE rolname='pool_platform_alerts_sender')")"
[[ "$left" == 0 ]] || { echo "rollback left $left Pool Alerts objects" >&2; exit 1; }
[[ "$(run -d pool_e2e_alerts_sql -Atc "SELECT count(*) FROM public.pool_platform_weeks")" -gt 0 ]] || { echo 'rollback touched pool data' >&2; exit 1; }
run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261127_pool_alerts.sql"
echo POOL_ALERTS_ROLLBACK_AND_REAPPLY_PASS

# The device-test follow-up (20261128) on top: it refuses a second run; its checks pass; its rollback gives back exactly
# the catalog 20261127 alone installs (ops/alerts/fingerprint.sql); it then applies again; and the full rollback still
# removes everything Pool Alerts ever added.
fingerprint(){ run -d pool_e2e_alerts_sql -At -f "$here/../../ops/alerts/fingerprint.sql" | grep -v '^\(BEGIN\|COMMIT\)$'; }
before="$(fingerprint)"
run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261128_pool_alerts_device_tests.sql"
if run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261128_pool_alerts_device_tests.sql" 2>/tmp/pool-alerts-second-apply.$$; then
  echo 'the device-test migration applied twice' >&2; exit 1
fi
grep -q 'pool_alerts_device_tests_already_applied' /tmp/pool-alerts-second-apply.$$ || { cat /tmp/pool-alerts-second-apply.$$ >&2; exit 1; }
rm -f /tmp/pool-alerts-second-apply.$$
with_tests="$(fingerprint)"
[[ "$with_tests" != "$before" ]] || { echo 'the device-test migration changed nothing' >&2; exit 1; }
run -d pool_e2e_alerts_sql -f "$here/pool-alerts-device-tests-fixture.sql"
run -d pool_e2e_alerts_sql -f "$here/../../ops/alerts/rollback-20261128-pool-alerts-device-tests.sql"
[[ "$(fingerprint)" == "$before" ]] || { echo 'the device-test rollback did not restore the 20261127 catalog exactly' >&2; diff <(echo "$before") <(fingerprint) >&2; exit 1; }
run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261128_pool_alerts_device_tests.sql"
[[ "$(fingerprint)" == "$with_tests" ]] || { echo 'the device-test migration did not reapply to the same catalog' >&2; exit 1; }
echo "$with_tests" | head -2
echo POOL_ALERTS_DEVICE_TESTS_ROLLBACK_AND_REAPPLY_PASS

# The device-check follow-up (20261129) on top: the same proof. It refuses a second run; its checks pass; its rollback
# gives back exactly the catalog 20261127 and 20261128 install; it then applies again to the same catalog.
run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261129_pool_alerts_device_checks.sql"
if run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261129_pool_alerts_device_checks.sql" 2>/tmp/pool-alerts-second-apply.$$; then
  echo 'the device-check migration applied twice' >&2; exit 1
fi
grep -q 'pool_alerts_device_checks_already_applied' /tmp/pool-alerts-second-apply.$$ || { cat /tmp/pool-alerts-second-apply.$$ >&2; exit 1; }
rm -f /tmp/pool-alerts-second-apply.$$
with_checks="$(fingerprint)"
[[ "$with_checks" != "$with_tests" ]] || { echo 'the device-check migration changed nothing' >&2; exit 1; }
run -d pool_e2e_alerts_sql -f "$here/pool-alerts-device-checks-fixture.sql"
run -d pool_e2e_alerts_sql -f "$here/../../ops/alerts/rollback-20261129-pool-alerts-device-checks.sql"
[[ "$(fingerprint)" == "$with_tests" ]] || { echo 'the device-check rollback did not restore the 20261128 catalog exactly' >&2; diff <(echo "$with_tests") <(fingerprint) >&2; exit 1; }
run -d pool_e2e_alerts_sql -f "$here/../../migrations/20261129_pool_alerts_device_checks.sql"
[[ "$(fingerprint)" == "$with_checks" ]] || { echo 'the device-check migration did not reapply to the same catalog' >&2; exit 1; }
echo "$with_checks" | head -2
echo POOL_ALERTS_DEVICE_CHECKS_ROLLBACK_AND_REAPPLY_PASS
run -d pool_e2e_alerts_sql -f "$here/../../ops/alerts/rollback-20261127-pool-alerts.sql"
left="$(run -d pool_e2e_alerts_sql -Atc "SELECT (SELECT count(*) FROM pg_namespace WHERE nspname='pool_platform_alerts')
  + (SELECT count(*) FROM pg_proc WHERE proname LIKE 'pool_platform_alerts%')
  + (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'pool_platform_alerts%')
  + (SELECT count(*) FROM pg_roles WHERE rolname='pool_platform_alerts_sender')")"
[[ "$left" == 0 ]] || { echo "full rollback with the follow-up applied left $left Pool Alerts objects" >&2; exit 1; }
echo POOL_ALERTS_FULL_ROLLBACK_WITH_FOLLOWUP_PASS
run -d "$admin" -c "DROP DATABASE IF EXISTS pool_e2e_alerts_sql WITH (FORCE)"
echo POOL_ALERTS_FIXTURES_PASS
