# December release sequence (prepared 2026-11-29)

The order in which the Commissioner Workspace (W1–W7) and Commercial Pool Alerts (C0–C3) resume once GitHub's Actions
allowance is back and the first cloud backup rehearsal has passed. Prepared only: nothing below has been run, nothing in
production was changed to prepare it. Every step keeps its own guard and its own authorization
(`EXECUTION-RECORD-20261128.md`, section 1). Steps marked **You** need the owner (a sign-in, a typed confirmation, a
secret or a decision). G1 and G2 are done and are not repeated; P5 and C4–C6 are not part of this sequence; group
sending stays off everywhere.

Facts below were read on 2026-11-29 (read-only) and are re-checked by the step that depends on them.

## 0. Decide before December (no production change)

| # | Decision or check | Why |
| --- | --- | --- |
| D1 | **Owner decision: permanent guarded compatibility, no routine revocations** (section 5) | Candidate on a separate review branch; C2–C3b wait for independent review and passing disposable tests |
| D2 | **Approved: option A, staging evidence** | G2 K1 passed at 512; no production synthetic capacity season |
| D3 | `POOL_ALERTS_MONITOR_KEY` is a repository secret of this repository (Settings → Secrets and variables → Actions; look at the name only) | C2's production `stage` refuses without it; it cannot be read from here |
| D4 | You have the current password of `pool_platform_backup` (for `POOL_BACKUP_PGPASSWORD`, W1a) | Do not reset it unless it is lost; a reset changes only that role's password (Neon Console → Roles) |

## 1. Gate: GitHub runs private jobs again

GitHub → Settings → Billing and licensing shows the new cycle's included Actions usage and no payment warning. Until
then a request is not run, gets no answer and costs nothing; close it and request again later.

## 2. R: the first cloud rehearsal

Exactly `CLOUD-OPERATIONS.md`, "The first cloud rehearsal": Maintenance Center → Commercial backup → Request a backup →
**Rehearsal**, confirmation empty. Pass = PASS for both shapes and the synthetic package stored and read back in
"Commercial Pool Backups / Rehearsals (synthetic)"; then open it once with the keeper identity. Anything else: the
table there names the one setting to look at. Nothing below starts before this passes.

## 3. Then, in this order

| Step | Who | What | Pass | Stop if |
| --- | --- | --- | --- | --- |
| W1a | You | Repository secret `POOL_BACKUP_PGPASSWORD` = the existing password of `pool_platform_backup` ([new secret](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions/new)) | — | — |
| W1b | You | Lift the hold: smokke-dashboard `public/data/commercial-backup-hold.json` → `"state": "AUTHORIZED"` with `by`, `at`, `expires_at` (keep it short: two days covers W1–W3) | Maintenance Center shows AUTHORIZED | — |
| W1c | You | Request a backup → **Production export**, confirmation `commercial-production-export` | PASS: package `commercial-prod-<UTC>-<n>.tar.gz.age` stored in "Commercial Pool Backups", restored and identical | any FAIL, HOLD or TARGET answer |
| W1d | — | Live Netlify deploy, the one to publish again on a rollback: `6b04a9e3bc6210c2d6488be0` (production, **locked**, built from `64a5bdbd`; read 2026-11-29). Re-read it at W6 | — | it changed |
| W2 | operator | `workspace/status.sql` against `fancy-brook-65396623` / `br-hidden-darkness-b55g0j83` | `released_core_installed\|true`, `workspace_installed\|false`, `pool_platform_functions\|32`, `functions_callable_without_sign_in\|0` | anything else |
| W3 | operator | `workspace/predeploy.sql`, then `status.sql` again (psql, or the SQL-over-HTTP runner proved by G1, `evidence/g1-20261128/runpsql.mjs`) | `COMMIT`; existing tables unchanged; `workspace_installed\|true`, 51 functions, 11 callable by a browser | any refusal. Precondition: **no outstanding original invitation** (0 on 2026-11-29; the last unclaimed one expired 2026-09-26). Do not issue an invitation on the live site before W3 |
| W3b | You (or the operator, with your word) | Backup role update after W3: section 5 | NOTICE `backup role pool_platform_backup brought up to date and verified: read-only` | an exception (nothing is kept) |
| — | You | Hold back to `HOLD` (or let it expire) | Maintenance Center shows HOLD | — |
| W4 | operator | Data API → Refresh schema cache; settings unchanged (anonymous role `anonymous`, exposed schema `public`, role claim `.role`) | — | a setting differs |
| W5 | You | The released frontend still works: section 4 | — | a check fails |
| W6 | operator | Bring tree `756a24b767dbdffa8f1031e8bde5b4fa47454880` (`6c76b7a`) to `commercial-v1-netlify-adapter`, check `git rev-parse HEAD:pool-platform` equals it, publish under the deploy lock, keep `6b04a9e3…` | the new deploy is current and locked | tree differs |
| W7 | You | Smoke test on the live site: section 4 | every line passes | any line fails: publish `6b04a9e3…` again |
| C0 | operator | Register the release workflow on Commercial `main`: `.github/workflows/commercial-pool-alerts-release.yml`, blob `e64525eb…` exactly as at `4233a39`, alone. Dispatch-only: the push starts no run | Actions lists "Commercial Pool Alerts release" | — |
| C1 | You | Open the release window: section 6 | the workflow's Release guard passes | — |
| C2 | You | Actions → Commercial Pool Alerts release → Run workflow on `main`: first `preflight` / `production`; then `stage` / `production`, approved commit `4233a399a52754d40410808c52ca94e9239afed2`, bundle `2e78d63213f0891b23b713f62ab6a68a7f185dbe9e2a0cb7689228a617127990`, confirm `stage-production` | backup branch `backup-before-pool-alerts-<YYYYMMDD>-4233a39`; fingerprints `777ed003…` then `e0bf397a…`; sender `https://br-hidden-darkness-b55g0j83-poolalerts.compute.c-7.us-east-2.aws.neon.tech`; trigger `13,43 * * * *`; group sending off | any `fail` step |
| C3 | operator | Netlify Functions variable `POOL_PLATFORM_ALERTS_SENDER_URL` = the sender origin above; publish tree `3c599eb659e88f68958aa787d85169697dc72ae8` (`4233a39`) through W6's procedure and lock | — | tree differs |
| C3a | You | Close the window: section 6 | — | — |
| C3b | Operator, with authorization | Approved backup-role update, after D1 candidate review and full tests (section 5) | canonical final fingerprint unchanged; backup ACL mode complete; every covered object readable | any mismatch; keep release paused and diagnose |

**Going back after C2: Pool Alerts first, then the Workspace.** Rehearsed on 2026-11-29: once the Pool Alerts functions
exist, `close-workspace.sql` and `verify.sql` refuse (`pool_platform_alerts_… exists but is not part of this state`).
Pause first (Maintenance Center, immediate, needs no database), then `rollback --level database` with the workflow, then
the Workspace's own way back if still needed.

## 4. Designated accounts for W5 and W7 (production, read 2026-11-29)

All four are yours: three use your Gmail address with a `+` tag and one your plain address (checked by comparing digests
here; no address was read out or recorded). Each is verified, signs in by e-mailed code only (no password row, which the
application refuses), is not banned, and receives its codes in your one inbox. The fifth verified account in production
(`3b9195e7…`) is not one of your addresses and is not designated. Find them in Neon Console → Auth → Users by id.

| Role in the checks | Account | What it has |
| --- | --- | --- |
| Commissioner | `a9850ef4…` | commissioner of the tenant that holds `neighborhood-pickem` (pick'em, 2027, 33 entries) and `neighborhood-survivor` (survivor, 2027, 13 entries) |
| Participant | `c40c17f4…` | owns entries in both pools; no tenant role |
| Invitee for the pool-role checks | `8c33fae9…` (your plain address) | no tenant role; one entry, in `neighborhood-pickem` only, so it has nothing in `neighborhood-survivor` |

- **W5** (released frontend, before W6): commissioner and participant sign in; pools, entries, picks and standings are
  there. "An invitation can be issued": issue one to an unowned entry of `neighborhood-pickem` (there are four) for the
  invitee's address, and do not claim it. The released page makes an e-mail invitation
  (`pool_platform_create_email_invite`, 7 days), not an original one, so neither W3 nor the later retirement of original
  invitations is affected; it has no way to withdraw it, the Workspace has.
- **W7**, on the live site after W6, in this order:
  0. the commissioner withdraws W5's invitation from the `neighborhood-pickem` roster;
  1. the released runbook's checks with the commissioner and the participant. The "no kickoff time" check: week 1 of
     either neighborhood pool, or week 5 of `neighborhood-pickem` (deadline passed, no game has a kickoff time).
  2. the commissioner adds an entry `SYNTHETIC W7 <date>` to `neighborhood-survivor`: this is the designated test entry.
  3. pool roles in `neighborhood-survivor` with the invitee: View only → accept → sees the pool, changes nothing;
     Roster assistant → renames the test entry with a reason, issues and withdraws an invitation, cannot record a score
     or manage roles; removed → the open page loses the pool without a reload.
  4. the entry invitation: invite the participant's address to the test entry, claim it as the participant, open the link
     as the invitee and see it refused.
  5. phone widths 375, 390 and 430 px.
  6. at the end, the commissioner makes the test entry inactive.
- **The 512-entry check (D2): approved option A.** The owner accepted G2 K1 staging evidence (512 counted entries)
  and the release rehearsal. Do not create a production capacity test season or add 512 synthetic entries.

## 5. The backup role's updates (`ops/backup/backup-role.sql`, blob `aa0b3640`)

**How to run it (both times).** Neon Console → project `pool-platform-commercial-dev` → branch `production` → SQL Editor,
database `neondb`, role `neondb_owner`. Paste `backup-role.sql` from the reviewed blob with its second settings line set
to production's branch, so it refuses anywhere else (Neon sets `neon.branch_id`; G1's target check read it):

```sql
SELECT set_config('backup.only_on_neon_branch', 'br-hidden-darkness-b55g0j83', true);
```

It is one transaction, keeps the role's password, refuses a role of another shape, and commits only if its own
verification passes: read-only, no membership, no write, no callable application function, exactly six identity columns.
Read back afterwards (read-only):

```sql
SELECT count(*) FILTER (WHERE has_table_privilege('pool_platform_backup', c.oid, 'SELECT')) || ' of ' || count(*)
FROM pg_class c WHERE c.relkind IN ('r','S')
  AND c.relnamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN ('public','pool_platform_private','pool_platform_alerts'));
```

**After W3 (W3b): ready.** Rehearsed on PostgreSQL 18.7 (`evidence/role-update-20261129/`): a role made by the original
script, updated after W3, leaves the Workspace's `verify` (installed), `close`, `verify` (closed), `reopen`, `remove` and
`verify` (baseline) passing, and the Pool Alerts fingerprint at the manifest's "before" value, so C2 is unaffected.
Production today: the role reads 15 of 15 tables, is a member of no role, and there is no default privilege that could
touch C2's catalog.

**After the Pool Alerts migrations (D1): owner chose permanent compatibility.** The original release tool rejected the
reviewed backup grants. The owner rejected both routine revocations and a backup outage as permanent solutions.
A separate draft candidate at branch `claude/backup-acl-compat-review-20261129` changes the release fingerprint policy,
transactional guards and regression tests, not the approved app, sender source, migration files or migration manifest.
It accepts only the original no-alerts-backup-grants mode or the complete reviewed read-only ACL mode. A partial grant,
write/delegation privilege, unexpected schema/column ACL, wrong role shape or other unreviewed fingerprint refuses.
If restaging the second migration after a partial rollback with complete coverage, its two newly created objects receive
the exact reviewed SELECT grants inside the guarded transaction. This is a draft, not a release authorization.

**Required gates for W3b and C3b:** re-read production target and role identity, compare the exact reviewed role script
blob `aa0b364039c65a154af5f42338deec64a9e1dcc4`, run only on the pinned branch in one transaction, never reset
the password or touch the legacy role, then independently verify all required tables/sequences and identity permissions.
W3b: the before-alerts fingerprint must remain `b22df4321003682b7f66856e0e558fc3008e657597f5371d17659c775f510956`
and the ACL mode is none. C3b: the final canonical fingerprint must remain
`e0bf397ad85815be5fb23a674d743fac410bcd6ff67b0f712216afeac8ddef8a`, with ACL mode complete.
Do not revoke approved grants simply to make a release command run. Do not perform C2/C3b until the compatibility
candidate passes independent review and the real disposable PostgreSQL regression matrix; see
`BACKUP-ACL-COMPAT-REVIEW.md`. Keep the export hold and group sending unchanged unless separately authorized.

## 6. The release window's credentials (C1, C3a)

Read from `.github/workflows/commercial-pool-alerts-release.yml` and `alerts-sender/release.mjs` (identical at `4233a39`
and on this branch). Repository secrets of **commercial-v1-audit-sandbox**, Settings → Secrets and variables → Actions →
[New repository secret](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions/new).
Type each value only into GitHub's form.

| Secret | Needed by | Lifetime | Where it comes from |
| --- | --- | --- | --- |
| `COMMERCIAL_PRODUCTION_NEON_API_KEY` | every production run (the Release guard refuses without it) | C1 → C3a | Neon Console → switch to the organization that owns the project (`org-dawn-leaf-10280035`) → Settings → API keys → Create new → **Project-scoped** → project `pool-platform-commercial-dev` (`fancy-brook-65396623`); name it e.g. `commercial-pool-alerts-window-<date>`. Shown once. Project-scoped keys have Editor access to that project only (Neon docs, updated 2026-11-25); only an organization admin can create them (your project permission: admin). The tool calls project endpoints only: branches, roles' `reset_password`, `connection_uri`, branch auth, functions and triggers |
| `POOL_ALERTS_CONTROL_KEY` | `stage` (and activate, pause, resume, rollback) | C1 → C3a | your password manager (the same control key as the Personal Pool's) |
| `POOL_ALERTS_MONITOR_KEY` | production `stage` refuses without it | kept | your password manager (O2); D3 |

**Close the window (C3a)**, right after C3: delete `COMMERCIAL_PRODUCTION_NEON_API_KEY` and `POOL_ALERTS_CONTROL_KEY`
from the repository secrets, and revoke the key in Neon (organization → Settings → API keys → Revoke). Keep the monitor
key. Without the two, nothing can change production from GitHub.

## 7. Actions minutes for this sequence

R, W1c and C2 (`preflight`, `stage`) are four or five short jobs, well inside the month's allowance; the cloud
operation's plan step stops a run unless an hour's worth is left. The only private scheduled workflows that use minutes
are in smokke-fantasy-gm (execution record, section 15): about 166 minutes a month.
