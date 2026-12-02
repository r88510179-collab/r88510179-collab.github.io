#!/usr/bin/env bash
# One backup and its restore drill, for a job that has nowhere to keep a private key (a hosted CI runner).
#
# The backup is encrypted for two age keys: the KEEPER's public key, which is the only key that can read it once
# this script has ended, and a key made here, used for the drill and deleted. The keeper's private key is never
# on this machine. Nothing is uploaded or sent anywhere by this script.
#
# Source (what is backed up): the usual PG* variables, exactly as portable-backup.mjs reads them. It must be the
#   read-only backup role of backup-role.sql; an owner or administrator role is refused before anything is read.
# Drill (where it is restored for checking): DRILL_PGHOST, DRILL_PGPORT, DRILL_PGUSER, DRILL_PGPASSWORD,
#   DRILL_PGDATABASE: a disposable PostgreSQL on this machine. restore-verify.mjs refuses anything else.
#
#   KEEPER_AGE_RECIPIENT=age1...  OUT=<new directory>  [EXPECT_NEON_BRANCH=br-...]  [LABEL=...]  [OPERATOR=...] \
#     bash ops/backup/cloud-backup-and-drill.sh
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fail(){ echo "REFUSED: $*" >&2; exit 64; }

: "${OUT:?OUT is the new directory the backup is written to}"
[[ "${KEEPER_AGE_RECIPIENT:-}" =~ ^age1[0-9a-z]{58}$ ]] || fail "KEEPER_AGE_RECIPIENT is not an age public key"
[[ ! -e "$OUT" || -z "$(ls -A "$OUT")" ]] || fail "OUT exists and is not empty: a backup is never overwritten"
[[ "${PGUSER:-}" =~ ^pool_platform_[a-z0-9_]*backup$ ]] || fail "the source role must be the read-only backup role (PGUSER=pool_platform_..._backup)"
for name in DRILL_PGHOST DRILL_PGUSER DRILL_PGDATABASE; do [[ -n "${!name:-}" ]] || fail "$name is not set"; done
command -v age >/dev/null && command -v age-keygen >/dev/null || fail "age is not installed"

# What the source says about itself, read as the backup role. Nothing is written by these two statements.
role_facts="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT current_user || '|' || (NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication AND r.rolbypassrls)::text
  || '|' || (SELECT count(*) FROM pg_auth_members m WHERE m.member = r.oid) FROM pg_roles r WHERE r.rolname = current_user")"
[[ "$role_facts" == "${PGUSER}|true|0" ]] || fail "the source role is not a backup role as backup-role.sql creates it (got: ${role_facts})"
if [[ -n "${EXPECT_NEON_BRANCH:-}" ]]; then
  branch="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT coalesce(current_setting('neon.branch_id', true), '')")"
  [[ "$branch" == "$EXPECT_NEON_BRANCH" ]] || fail "this is not the expected Neon branch (expected ${EXPECT_NEON_BRANCH}, the server says '${branch}')"
fi

# The key for the drill: made here, never printed, gone when this script ends, whatever happens.
umask 077
keys="$(mktemp -d)"
trap 'rm -rf "$keys"' EXIT
age-keygen -o "$keys/drill.txt" 2>/dev/null
drill_recipient="$(grep -o 'age1[0-9a-z]\{58\}' "$keys/drill.txt" | head -1)"
[[ "$drill_recipient" =~ ^age1[0-9a-z]{58}$ && "$drill_recipient" != "$KEEPER_AGE_RECIPIENT" ]] || fail "could not make a drill key"

echo "== Backup, as ${PGUSER}, encrypted for the keeper and for this run's drill key"
node "$here/portable-backup.mjs" --out "$OUT" --encrypt "age:${KEEPER_AGE_RECIPIENT},${drill_recipient}" ${LABEL:+--label "$LABEL"}

echo "== Restore drill on this machine, with this run's key"
# The source's connection settings are dropped here: the drill sees only its own disposable server.
env -u PGSERVICE -u PGSERVICEFILE -u PGPASSFILE -u PGSSLROOTCERT -u PGSSLCERT -u PGSSLKEY -u PGOPTIONS -u PGTARGETSESSIONATTRS \
  PGHOST="$DRILL_PGHOST" PGPORT="${DRILL_PGPORT:-5432}" PGUSER="$DRILL_PGUSER" PGPASSWORD="${DRILL_PGPASSWORD:-}" \
  PGDATABASE="$DRILL_PGDATABASE" PGSSLMODE="${DRILL_PGSSLMODE:-disable}" \
  node "$here/restore-verify.mjs" --backup "$OUT" --decrypt "age:$keys/drill.txt" \
    --operator "${OPERATOR:-cloud-backup-and-drill.sh}" --report "${OUT%/}.drill.json"

rm -rf "$keys"
trap - EXIT
echo "== Done. The drill key is deleted: only the keeper's key can read $(basename "$OUT") now."
