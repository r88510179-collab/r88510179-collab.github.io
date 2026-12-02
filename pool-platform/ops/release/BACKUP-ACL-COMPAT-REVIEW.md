# Draft: Commercial Pool Alerts backup ACL compatibility

Owner decisions, 2026-11-29: D2 A approved, no production synthetic capacity test. D1: permanent guarded compatibility,
not routine revocation or delayed backups. No production change, export, G2 rerun, activation, paid usage, or release approval.

## Candidate scope

This branch is based on claude/release-prep-tasks-cqdgsz. The already-approved Commercial app commit 4233a399a52754d40410808c52ca94e9239afed2
and Workspace commit 6c76b7a8caddb5bd5074033d07ff5469d0d6cb89 remain separate and unchanged.
The draft updates fingerprint.sql, release-lib.mjs, release.mjs, release.test.mjs, release.spec.mjs and the release documentation.
Do not point production OPS_COMMIT or release workflow at this branch before independent review.

The normalized fingerprint retains the exact reviewed historical hashes; only complete owner-issued non-grantable SELECT
on the alerts tables/sequences, with approved schema USAGE, can be normalized. The existing backup role must pass shape,
membership, write/function/identity restrictions. Unexpected ACLs, partial coverage and non-reviewed catalogs refuse.
The original no-alerts-grants mode remains a legitimate pre-update state; losing all grants would still be detected by
the backup's coverage check. A release operation is not proof of backup coverage. Migration/rollback transactions check
the preceding fingerprint and mode and the resulting fingerprint and mode. A restage after a partial rollback may
grant SELECT on the reviewed tests table and sequence only, in the same transaction.

## Evidence obtained in this session

Read-only SQL against existing databases only:
- Commercial synthetic staging, shy-sea-71585123 / br-frosty-math-bde1lr4y:
  final canonical fingerprint e0bf397ad85815be5fb23a674d743fac410bcd6ff67b0f712216afeac8ddef8a, ACL mode none.
- Commercial production, fancy-brook-65396623 / br-hidden-darkness-b55g0j83:
  baseline canonical fingerprint b22df4321003682b7f66856e0e558fc3008e657597f5371d17659c775f510956, ACL mode none.
- Production backup role has connection limit 4, no role settings, and its existing database-owner ADMIN-only
  membership has neither INHERIT nor SET. The draft accepts that narrow owner membership, not delegation to another account.

These are read-only baseline checks, NOT verification of complete grants, operations, or rollback behavior. No local
PostgreSQL server/client or complete private checkout is available in this ChatGPT session. No independent code review
or complete regression execution has been performed. Do not describe this branch as accepted.

## Independent review and required disposable tests

Use a fresh loopback PostgreSQL 18.7 cluster and the existing release.spec.mjs harness; preserve the existing release
bundle, migration/rollback digests and all production guards. Build the sender locally as the existing workflow does.
Run npm test and the full existing release/backup rehearsals. Execute the new scenario with actual backup-role.sql
grants and its production-shaped identity columns. Check original/partial/final fingerprints and modes, status, verify,
activate with synthetic receipt evidence, pause, resume, and rollback pause/trigger/sender/database. Test TCP and HTTP
transactions, intermediate rollback and restage. Confirm every refused operation makes no side effects. Add adversarial
cases for unauthorized inbound membership, role ownership/default privileges, foreign ACL grantors, PUBLIC/schema/column
grants, missing/partial grants, grant option, write/sequence rights and authentication secret access. Verify full restore
after W3 and C3 and password preservation. Assess any baseline policy hardening for compatibility with real Neon and
the disposable fixtures. Do not weaken the guard to fix a fixture. Independent review and all tests must pass before
the owner is asked to approve an exact new release-tool candidate. Keep physical phone evidence separate from synthetic tests.

## Fantasy GM scheduling

Vercel project smokke-fantasy-gm located. Environment-variable metadata access was denied (403); a 30-minute
production runtime log query returned no records. No evidence establishes authenticated successful daily cron calls.
Do not disable keepalive or prewarm until execution has been verified. No workflow or production settings changed.
