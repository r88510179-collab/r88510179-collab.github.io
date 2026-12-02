#!/usr/bin/env bash
# Rehearsal of the backup role's updates after W3 and after the Pool Alerts migrations (C2's stage), on a disposable
# local PostgreSQL 18 with synthetic data only: the live-shaped replica and released core exactly as
# ops/backup/commercial-backup.mjs builds its "final" rehearsal shape, the role made by the ORIGINAL backup-role.sql
# (blob 05220053, as production's was made on 2026-11-28) and updated by the CURRENT one (blob aa0b3640).
# Reads, at every step, the Pool Alerts catalog fingerprint that alerts-sender/release.mjs compares with
# alerts-sender/release-manifest.json before EVERY operation (preflight, status, verify, stage, activate, pause, resume,
# rollback), and the Workspace's own checks. Production is never contacted.
#   PGHOST=127.0.0.1 PGPORT=<port> PGUSER=<superuser> PGPASSWORD=<...> bash rehearse-role-updates.sh
# The cluster must be a throwaway one: the database neondb and the roles pool_platform_backup and
# pool_platform_alerts_sender are dropped and recreated.
set -euo pipefail
case "${PGHOST:-}" in 127.0.0.1|localhost) ;; *) echo 'PGHOST must be a local throwaway cluster' >&2; exit 2 ;; esac
APP="$(cd "$(dirname "$0")/../../../.." && pwd)"
cd "$APP"
T=(-v expected_project=rehearsal-project -v expected_branch=br-rehearsal)
ERR="$(mktemp)"; trap 'rm -f "$ERR"' EXIT
q()   { psql -X -q -v ON_ERROR_STOP=1 -d neondb "$@"; }
own() { PGOPTIONS='-c role=neondb_owner' psql -X -q -v ON_ERROR_STOP=1 -d neondb "$@"; }
fp()  { own -At -f ops/alerts/fingerprint.sql 2>/dev/null | grep '^schema_sha256=' | cut -d= -f2 | cut -d'|' -f1; }
step(){ local name=$1; shift; if own "${T[@]}" "$@" >/dev/null 2>"$ERR"; then echo "  $name: ok"; else echo "  $name: REFUSED: $(grep -m1 -oE 'ERROR: .{0,160}' "$ERR")"; fi; }
known(){ case "$1" in "$(jq -r .fingerprintBefore alerts-sender/release-manifest.json)") echo 'manifest: before';;
  "$(jq -r '.migrations[0].fingerprintAfter' alerts-sender/release-manifest.json)") echo 'manifest: after 20261127';;
  "$(jq -r '.migrations[1].fingerprintAfter' alerts-sender/release-manifest.json)") echo 'manifest: after 20261128';;
  *) echo 'NO reviewed state: release.mjs stops every operation ("the Pool Alerts catalog matches no reviewed state")';; esac; }
show(){ local f; f="$(fp)"; echo "  pool alerts fingerprint ${f:0:12}…  ($(known "$f"))"; }
fresh(){
  psql -X -q -d postgres -c 'DROP DATABASE IF EXISTS neondb WITH (FORCE)'
  for r in pool_platform_backup pool_platform_alerts_sender; do psql -X -q -d postgres -c "DROP ROLE IF EXISTS $r"; done
  psql -X -q -d postgres -c 'CREATE DATABASE neondb'
  q --single-transaction -f tests/release/production-replica-schema.sql >/dev/null 2>&1
  q --single-transaction -f tests/release/production-replica-data.sql >/dev/null 2>&1
  q -c 'ALTER ROLE neondb_owner CREATEROLE BYPASSRLS' >/dev/null 2>&1
  q -c 'GRANT neon_auth TO neondb_owner' >/dev/null 2>&1 || true
  own "${T[@]}" -f ops/release/predeploy.sql >/dev/null 2>&1
  git show 7910e80:pool-platform/ops/backup/backup-role.sql | own -f - >/dev/null 2>&1
  echo "  production's shape today, role made by the original script ($(git rev-parse 7910e80:pool-platform/ops/backup/backup-role.sql | cut -c1-8))"
}
echo "PostgreSQL: $(psql -X -At -d postgres -c 'show server_version')   current backup-role.sql: $(git hash-object ops/backup/backup-role.sql | cut -c1-8)"

echo 'A. After W3: the role update and every way back of the Workspace'
fresh
step 'W3 predeploy.sql' -f ops/release/workspace/predeploy.sql
step 'backup-role.sql (post-W3 update)' -f ops/backup/backup-role.sql
step 'verify installed' -v state=installed -f ops/release/workspace/verify.sql
step 'close-workspace.sql' -f ops/release/workspace/close-workspace.sql
step 'verify closed' -v state=closed -f ops/release/workspace/verify.sql
step 'reopen-workspace.sql' -f ops/release/workspace/reopen-workspace.sql
step 'verify installed' -v state=installed -f ops/release/workspace/verify.sql
step 'remove-workspace.sql (nothing used)' -f ops/release/workspace/remove-workspace.sql
step 'verify baseline' -v state=baseline -f ops/release/workspace/verify.sql
show

echo 'B. The Pool Alerts migrations (what C2 stage applies), then the post-C update'
fresh
step 'W3 predeploy.sql' -f ops/release/workspace/predeploy.sql
step 'backup-role.sql (post-W3 update)' -f ops/backup/backup-role.sql
show
for m in 20261127_pool_alerts.sql 20261128_pool_alerts_device_tests.sql; do step "migration $m" -f "migrations/$m"; show; done
step 'backup-role.sql (post-C update, as W1-COMMERCIAL-BACKUP.md plans it)' -f ops/backup/backup-role.sql
show
echo "  backup role reads $(own -At -c "SELECT count(*) FILTER (WHERE has_table_privilege('pool_platform_backup',c.oid,'SELECT'))||' of '||count(*) FROM pg_class c WHERE c.relnamespace='pool_platform_alerts'::regnamespace AND c.relkind IN ('r','S')") Pool Alerts tables and sequences"
step 'REVOKE the role SELECT in pool_platform_alerts' -c 'REVOKE SELECT ON ALL TABLES IN SCHEMA pool_platform_alerts FROM pool_platform_backup; REVOKE SELECT ON ALL SEQUENCES IN SCHEMA pool_platform_alerts FROM pool_platform_backup;'
show
step 'backup-role.sql again' -f ops/backup/backup-role.sql
show
psql -X -q -d postgres -c 'DROP DATABASE IF EXISTS neondb WITH (FORCE)'
for r in pool_platform_backup pool_platform_alerts_sender; do psql -X -q -d postgres -c "DROP ROLE IF EXISTS $r"; done
echo 'done: rehearsal database and roles dropped'
