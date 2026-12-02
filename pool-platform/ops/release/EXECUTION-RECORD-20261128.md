# Coordinated release — execution record, 2026-11-28

What was done under the owner's authorization of 2026-11-28, against the approval package (smokke-dashboard
`docs/POOL_ALERTS_RELEASE_APPROVAL.md`, merged with M1) and the readiness record (`FINAL-RELEASE-READINESS-20261128.md`).

**Authorized:** M1; P1–P3; W0–W7 with G3 deferred (G1 and G2 stay mandatory); C0–C3 only once every prerequisite has
succeeded; deleting the unused throwaway staging account after checking it has no dependencies; closing the Commercial
release credential window right after publishing. **Not authorized:** P5, C5; bypassing a CI safeguard; any added GitHub
cost. **Assigned to ChatGPT, not done here:** A1–A3 (production Resend SMTP, the "Pool Platform" names, localhost off).
Kept as instructed: the encrypted backup, the verified restore, the migration fingerprints, the release guards and the
deployment locks.

## 1. Done

| Step | What happened (UTC) | Evidence | Rollback |
| --- | --- | --- | --- |
| M1 | smokke-dashboard PR #14 marked ready and merged at the approved head `b784426` (merge commit `06f974fa`, 07:28:55). `b784426` differs from the accepted `be49dbe` only in the approval document. `main` is unprotected, and no workflow has a `push` trigger for these files, so no GitHub run started | Vercel production `dpl_BUTBQzZaG47QF1GjpkBx2gvjXqqj` READY at 07:29:07, all four domains (incl. `dashboard.smokkeventures.com`) aliased, no alias error, no runtime errors | Vercel: promote `dpl_9atdtU1kq3D6oMLFYeDn61A1yavL` |
| P1 | r88510179-collab.github.io PR #50: `.github/workflows/pool-alerts-release.yml` (blob `99e04c55`) and `pool-alerts-maintenance.yml` (blob `f7afc3d0`), byte for byte from `139d4b25`. `main` is protected, so the change went through a PR. CI green (NFL Pool Tests, push and PR runs; public repository, no cost), Codex review without findings, `mergeable_state` clean; squash-merged `5f4c0193` (07:45:50). Both workflows are `workflow_dispatch` only | GitHub lists "Pool Alerts release" (432313042) and "Pool Alerts maintenance" (433515673) active on `main` | revert `5f4c0193` |
| P2 | Dispatched "Pool Alerts release" on `main` (07:46:40): `stage`, `production`, approved commit `139d4b25fafdbb4caa56a7459c9b8f6ffbb0e5f8`, bundle `bf973deb453512b0789b1267019a06d445e6b5ce28a9d104b3154719e6337be1`, confirm `stage-production`. The owner approved it in `pool-alerts-production`; it ran 08:18:47–08:19:58 | Run 46122753194 succeeded. Its log: release manifest, approved commit, Neon and database identity; backup branch `backup-before-pool-alerts-20261128-139d4b2` made first; migrations 006 and 007; environment marker; sender credentials (Neon-generated password, tokens from the control key); deployment complete, sender reports this release and reaches its database as `pool_alerts_sender`; owner and monitor tokens accepted; baseline cycle; hourly trigger `17 * * * *` `/v1/cron`. Group sending stays off. Evidence artifact `pool-alerts-production-stage-46122753194` (90 days) | the workflow's `rollback` levels (pause → trigger → sender → database; backup branch above) |
| P3 | PR #49 marked ready and merged at the approved head `139d4b25` with a merge commit, so the approved commit is in `main`'s history (`1a2523fe`, 08:24:34). #46 was closed as merged by GitHub at the same moment, because #49 contains its commits. #48 was closed with a note that #49 supersedes it | `main`'s tree `1f713ab6…` is exactly the tree of `139d4b25`. All 16 checks of #49 were green. Pages build and NFL Pool Tests on `1a2523fe` succeeded; Vercel production `dpl_CqM1Ko9nuSbD1BFk7oTkHVj81UE9` READY. The monitor workflow reached `main` with it | revert `1a2523fe` (`-m 1`); Vercel: promote `dpl_8ZJuAhBhtf5KbBQ7WpdvfE9Yi6pi` |
| A1–A3 | **Configured by ChatGPT** on production Neon Auth (`fancy-brook-65396623`, `br-hidden-darkness-b55g0j83`), as the owner reported: Resend SMTP with its own domain-restricted sending key, application and sender name "Pool Platform", localhost disabled, trusted origins and sign-in restrictions kept. Neon's SMTP test passed and Resend confirmed delivery at 08:19:52 | Read back 08:4x: provider `standard`, `smtp.resend.com:465`, user `resend`, password stored (redacted), sender `noreply@auth.smokkeventures.com` named "Pool Platform"; `allow_localhost` false; trusted origins only `https://pool-platform-commercial-v1-app.netlify.app`; sign-up off, e-mail verification required. The code e-mail of the smoke test below names the application "Pool Platform" | each setting back as read before (shared sender, localhost on) |
| OTP smoke test | A1's remaining proof, one sign-in by code on the live site: the released participant page of `pool-platform-commercial-v1-app`, a verified production account of the owner's (Playwright, Chromium, 390 px) | Code requested 08:35:40; the e-mail from "Pool Platform" <noreply@auth.smokkeventures.com>, subject "Your Sign-In Code - Pool Platform", arrived 08:35:40. Signed in 08:36:07: sign-out shown, sign-in card closed, no session error, no `/api/auth` request answered 4xx or 5xx. Signed out at once. Afterwards production held no session from the test and no unused code. The address and the code are in no record | none needed |
| Staging account | `pp-cv1-chainprobe@example.com` (Neon Auth user `804f1d68-1ae7-4feb-9ee6-bb44cdcda4b9`, QA project `shy-sea-71585123`, branch `br-frosty-math-bde1lr4y`) checked, then deleted through Neon Auth | Before: `emailVerified` false, created 2026-11-28 00:27:54 and never updated, 0 sessions, 0 organization memberships, invitations or pending codes; its only other row was its own password credential; no child branch; one database. A search of all 201 text, JSON, UUID, array and custom-typed columns of the 39 tables in `neon_auth`, `pool_platform_alerts`, `pool_platform_private` and `public` found it nowhere else. After: no user, credential or session row; the four QA accounts remain | none needed (it was unused) |
| G1 | `predeploy.sql` rehearsed on a fresh Neon branch of Commercial production, then the branch deleted (section 2) | `evidence/g1-20261128/` | nothing to roll back: production was only read |

## 2. G1 — `predeploy.sql` rehearsed on a branch of production

- **Source:** the scripts of the approved Workspace commit `6c76b7a`, extracted with `git archive`. Every migration and
  the bundle `migrations.sql` (`14707585…`) match `manifest.json`.
- **Branch:** `br-purple-shadow-b5lvvadc` ("rehearsal/g1-workspace-predeploy-20261128"), made from `production` at LSN
  `0/7846CF0` (08:00:54). The branch's `neondb_owner` password was reset on that branch only before it was used, so
  production's owner password never entered this session. Deleted at 08:03; production then still had 1 branch.
- **How the scripts ran:** psql cannot reach Neon from the container that did this (TCP 5432 refused), while HTTPS can.
  `evidence/g1-20261128/runpsql.mjs` runs each script over Neon's SQL-over-HTTP as **one transaction**. It applies only
  what psql itself would: `\ir` inlined, `\set ON_ERROR_STOP on` dropped (the batch stops at the first error and rolls
  everything back), a trailing `\gset workspace_` turned into `;` (psql only stores the result in variables nothing
  reads), and `:'expected_project'`, `:'expected_branch'`, `:'state'` substituted at top level only. It splits with the
  release tool's own `splitSqlScript`, lets the batch supply the transaction instead of the script's `BEGIN`/`COMMIT`,
  and stops before any network call on anything else that looks like a psql command or a transaction-control statement.
  The target check inside each script (`verify-target.sql`) ran against this project and this branch.

| # | Script | Result |
| --- | --- | --- |
| 01 | `status.sql` | read-only. Every one of the 15 existing tables has the count and fingerprint production showed one minute before (08:00), so the branch was an exact copy: `released_core_installed\|true`, `workspace_installed\|false`, `pool_platform_functions\|32`, `functions_callable_without_sign_in\|0`, `original_invitation_functions_callable\|true` |
| 02 | `predeploy.sql` | **COMMITTED**, 161 statements in 909 ms: target, reviewed "baseline" schema, no outstanding original invitation (so the refusal in `verify-predeploy.sql` does not apply to production's 47 invitation rows today), lock, data fingerprint, the six migrations, reviewed "installed" schema and privileges, existing rows unchanged |
| 03 | `status.sql` | the 15 existing tables exactly as in 01; the six new tables `0:d41d8cd98f00b204e9800998ecf8427e`; `workspace_installed\|true`, `workspace_functions_a_browser_can_call\|11`, `pool_platform_functions\|51`, `functions_callable_without_sign_in\|0`: the runbook's expected W3 result |
| 04 | `verify.sql state=installed` | passed |
| 05–10 | the ways back, on the same copy | `close-workspace.sql` committed → `verify closed` passed → `reopen-workspace.sql` committed → `verify installed` passed → `remove-workspace.sql` committed → `verify baseline` passed |
| 11 | `status.sql` | identical to 01: schema back at baseline and no row changed across the whole cycle |

Production, read again afterwards (08:04): 1 branch, Workspace not installed, 32 functions, none callable without
sign-in, entry and submission fingerprints unchanged.

For W3 itself the runbook's command is psql over a direct connection. The runner above is the path proved here from a
container without PostgreSQL egress; which one W3 uses is the operator's choice. The statements are the same.

## 3. Read-only observations

- **Commercial production database** (08:00:16): PostgreSQL 18.7; exactly W2's expected values (`released_core_installed|true`,
  `workspace_installed|false`, `pool_platform_functions|32`, `functions_callable_without_sign_in|0`).
- **Commercial production Auth:** at 08:1x still Neon's shared sender and "Allow localhost" on; A1–A3 applied by
  ChatGPT afterwards and read back at 08:4x (section 1).
- **Netlify `pool-platform-commercial-v1-app`:** the production deploy is still `6b04a9e3bc6210c2d6488be0`, **locked**,
  context production, published 2026-11-23 21:17, with the `auth-otp` and `auth-session` functions only. It was built
  from **r88510179-collab.github.io**, branch `commercial-v1-netlify-adapter` (protected) at `64a5bdbd`, whose
  `pool-platform` tree is `ed361b33…` = `c6a2c961`. W6 moves that branch's tree to `756a24b7…` (`6c76b7a`); C3 to
  `3c599eb6…` (`4233a39`). Team login protects non-production deploys only.
- **GitHub Actions, private repositories:** still refused for billing. The newest run, 46118400113 (06:49), started no
  job, and none has started since. The public Personal repository runs normally.
- **For W1, Commercial production catalogs only (no row read, nothing changed), ~10:20:** project, branch and endpoint
  settings as pinned; schemas holding tables: `public` (14), `pool_platform_private` (1), `neon_auth` (9); `auth` and
  `pgrst` hold none; extensions `pg_session_jwt` and `pgcrypto` in `public`. Every precondition of `backup-role.sql`
  holds: PUBLIC can call no application function, write nothing, advance no sequence, create nothing and read nothing
  of `neon_auth`; `neon_auth."user"` has the six mapping columns; `neondb_owner` has CREATEROLE and BYPASSRLS. No
  `pool_platform_backup` role exists yet. The legacy login **`smokke_backup_ro` exists here too**: NOLOGIN, BYPASSRLS,
  member of `pg_read_all_data`, SELECT on `neon_auth` session, account, jwks and verification. Not used, not changed.

## 4. Not done, and what each step waits for

| Step | Waits for | Note |
| --- | --- | --- |
| W0 (G2) | **done: PASSED 2026-11-29** (section 13), 22 passed, 0 failed, 0 blocked; not to be repeated | runbook `G2-HOSTED-WORKSPACE-ACCEPTANCE.md`; the first attempt and its corrections are section 12 |
| W1 | the owner's one-time setup of the cloud route (section 9; or the Mac route), a rehearsal, then the hold lifted for the export, immediately before W3 | automated (sections 6 and 9): `ops/backup/commercial-backup.mjs`, rehearsed here on a simulated runner with the Docker drill; runbooks `CLOUD-OPERATIONS.md`, `W1-COMMERCIAL-BACKUP.md` |
| W2–W7 | W0 and W1, in order | A1–A3, needed before W6, are done. W2 and W3 are proved by G1 against production's own data. The OTP sign-in that W5 and W7 rely on works on production |
| C0–C3 | every prerequisite: W7; GitHub starting the private repositories' jobs (O1; the by-hand path is withdrawn); the release window (C1: the owner's control key and a Neon key scoped to `fancy-brook-65396623`) | not started. Registering the release workflow on Commercial `main` (C0) comes after W7 in the sequence and has no use before C2 |
| Credential window | C3 | never opened, so there is nothing to close yet. It is to be closed right after C3: delete both repository secrets and revoke that Neon key |
| G3, P4, C4 | the physical iPhone | deferred |
| P5, C5, C6 | separate authorization | not requested |

**One deviation from the package's wording, same end state:** P1 registered the release and maintenance workflows but not
the monitor. `pool-alerts-monitor.yml` runs `nfl-pool/ops/pool-alerts-monitor.mjs`, which is not on `main` until P3. On
`main` before then, its schedule (every three hours) would fail on every run. Its own header says it "starts once the
Personal release is merged", and PR #49 brings it unchanged.

## 5. Evidence files (`evidence/g1-20261128/`)

`01`–`11`: the output of each run above. Each starts with the script, transaction mode, variables, the SHA-256 of the
flattened script and its statement count, then the HTTP result and every row returned. Counts and hashes only, as the
scripts are written: no address, name, pick, token or key. `runpsql.mjs` is the exact runner used. It imports
`splitSqlScript` from `pool-platform/alerts-sender/release-lib.mjs` by absolute path, as it ran. It is a record, not part
of any approved release.

## 6. G2 and W1 automation (later on 2026-11-28)

- **G2 / W0** (`4d9a981`): the hosted acceptance routine and its owner-run runner, against the staging build only
  (production refused before any sign-in). The same routine passes all 17 checks against the browser suite's
  stand-in backend with real migrations (PostgreSQL 18.7, Chromium). Not yet run against hosted staging: that needs
  the owner's sign-ins.
- **W1** (`7910e80` and this record): the verified portable backup tooling, brought in unchanged (its own 20 tests
  pass on PostgreSQL 18.7), plus `commercial-backup.mjs` (hold, pinned target checks, encrypted export, one package,
  a restore drill of that package on a throwaway PostgreSQL 18, storage in "Commercial Pool Backups", cleanup,
  evidence) and `backup-requests.mjs` (requests as GitHub issues, answered by the Mac; no Actions minutes). Tests:
  17 unit tests in `npm test` (492 tests: 479 passed, 13 skipped, 0 failed) and 7 opt-in end-to-end rehearsals, all
  passing. Not run: Docker itself (no daemon here), the LaunchAgent (no Mac), any production export (on hold).
- **smokke-dashboard** branch `ccr-f3d65e2c-j6t9zd` (`97fcf2c`, not merged): the hold record
  (`public/data/commercial-backup-hold.json`, state HOLD), the request form and the Maintenance card. Its Playwright
  suite passes (100 passed, 1 skipped as before). The page-weight budget is raised from 10 to 11 same-origin
  requests for the hold record.
- `commercial_prod_backup_20261122_final.sh` was not found in either repository, in Drive or in Gmail. Its output is
  in Drive (`commercial-prod-20261123T002809Z-92607.tar.gz.age`); the new tool keeps that name pattern and folder.
- No PR is open from either branch, so these pushes started no GitHub Actions run.

## 7. Backup integration completed (later on 2026-11-28; nothing in production changed or exported)

- **Coverage of the final schemas** (`7c2fd2b`): `pool_platform_alerts` is one of a backup's schemas (absent until C3);
  `backup-role.sql` creates the role or brings it up to date after W3 and C3, keeping its password and refusing a
  role of another shape. Rehearsals are built as production got its schema (live-shaped replica and released core;
  then the real W3 `predeploy.sql` and C3 migrations). The final schema, 31 tables (6 Workspace, 10 Pool Alerts),
  backs up and restores identically with the role made before W3 and updated after each release, still unable to
  write, call a Pool Alerts function or read Neon Auth's secrets; a role not updated is refused, naming every
  unreadable table. The W3 predeploy and the C3 migrations run cleanly with the backup role present.
- **Existing scheduler** (`08bbca2`; smokke-dashboard `843d56c`): the maintenance hook runs owner-only tasks; the
  request check is one, claiming a request and running it in the background. No schedule of its own; the setup
  schedules the hook's monitor path only on a Mac that has no maintenance runner at all.
- **One Mac setup** (`aa4efbc`): `ops/release/MAC-SETUP.md`, one command, rerunnable; production role changes only
  behind the typed authorization `authorize-backup-role` with the owner password; never an export.
- **Maintenance Center, prepared for guarded publication** (smokke-dashboard branch at `899ac6c`, not published): its
  exact-commit preview is READY and the protection check passes 26/26 (the hold record included); the hold record
  says HOLD; rollback target `dpl_BUTBQzZaG47QF1GjpkBx2gvjXqqj` (`main` `06f974f`). Publishing is a fast-forward of
  `main` on the owner's word, without a pull request (no Actions run).
- Tests: `npm test` 502 (489 passed, 13 skipped, 0 failed); opt-in on PostgreSQL 18.7, one at a time: portable 20/20,
  commercial 12/12 (incl. the phone route and the Mac setup run twice); dashboard Playwright 100 passed, hook 57/57,
  other Python suites pass. Release candidates `4233a39` and `6c76b7a` unchanged; no PR open from either branch.

## 8. Backup role created by ChatGPT; the Mac setup no longer creates roles

- **`pool_platform_backup` exists on Commercial production** (reported by the owner: created and verified by ChatGPT
  with the reviewed `backup-role.sql`, blob `05220053`, the original version of `7910e80`). Read again here from the
  catalogs only (no row read, nothing changed): LOGIN, BYPASSRLS, NOINHERIT, no other attribute, connection limit 4,
  no expiry, no membership; SELECT on all 15 application tables and every sequence; exactly the six identity columns;
  no write privilege, no callable application function, no CREATE, nothing else of `neon_auth`. Whether it has a
  password cannot be read from the catalogs. `smokke_backup_ro` unchanged (NOLOGIN).
- **The Mac setup never creates the role or changes its privileges** (`backup-role.sql` is no longer run by it). It
  keeps: dependency checks, the Docker rehearsal, phone-request registration, and the role's password on the Mac: a
  pasted password is checked by connecting before it is written to `~/.pgpass`; a new one is set only after the typed
  `authorize-backup-password` with the owner password, only for the existing role of the exact backup shape.
- **Updates after W3 and C3** use the current reviewed script (blob `aa0b3640`, create-or-update), run the same way as
  the creation; the setup and every backup report when one is due. Tested: a role made by the original script is
  brought up to date by the current one after W3 and C3, and the final 31 tables back up and restore identically.
- Tests: `npm test` 503 (490 passed, 13 skipped, 0 failed); opt-in, one at a time: portable 20/20, commercial 13/13.
  Production export still on hold; release candidates unchanged.

## 9. Cloud operations without a Mac, at $0 (later on 2026-11-28; nothing provisioned, nothing in production changed)

- **What** (`16bc3c1`; fixes from an independent review `900c82a`): W1 on a GitHub-hosted runner, started from the phone
  (the request form *Commercial backup request (cloud)* or *Run workflow*): `.github/workflows/commercial-cloud-operations.yml`
  runs `ops/cloud/cloud-run.mjs` over `ops/backup/commercial-backup.mjs`. G2 in a Codespace (`.devcontainer`,
  `ops/cloud/codespace.sh g2`). The Mac route stays, optional. `commercial-backup.mjs` gains an optional store
  `{check, put}` (default unchanged); `backup-requests.mjs` texts take their footer as a parameter. Runbook:
  `CLOUD-OPERATIONS.md`.
- **$0**: no schedule, artifact, cache or larger runner; one job of at most 20 minutes, started only by the owner. Its plan
  reads GitHub's billing usage report and stops before anything is installed unless at least an hour of the month's free
  allowance is left and no Actions or Codespaces charge is reported; unverifiable means stopped. GitHub's own stop at a
  $0 budget is the second guard. Codespaces: 2 cores, no prebuilds. The Drive drop is a free Apps Script web app.
- **Encrypted Drive storage kept**: packages are age-encrypted on the runner and stored in "Commercial Pool Backups"
  through a write-only, signed drop that never overwrites, lists, reads out or deletes, read back byte for byte;
  synthetic packages go to its "Rehearsals (synthetic)" subfolder.
- **Synthetic first**: every run rehearses both schema shapes and stores the synthetic package through the drop before a
  production export can start; production then still needs the typed confirmation and the hold record AUTHORIZED (read
  again inside the backup). A request runs once; a re-run never repeats a production export; requests and re-runs only
  from the owner.
- **Providers**: GitHub Actions and Codespaces chosen (code, issues and secrets already there). Azure DevOps (hosted
  agents for private projects need the free grant, which needs an Azure subscription with billing set up) and GitLab
  (card verification for shared runners, and a mirrored copy of private code) not chosen.
- **Consolidation**: smokke-dashboard `personal-pool-cloud-backup.yml` checks pushes on `main` only (a PR commit was
  checked twice); its Maintenance Center card opens the cloud form (smokke-dashboard `8c33f40`, not published; preview
  `smokke-dashboard-if6at8500-r88510179-collabs-projects.vercel.app` READY, protection check 26/26 PASS; the hold record
  says HOLD). Unchanged: the release candidates' workflows; `main`'s `phase10-schedule-sync.yml` (its schedule runs no
  job until activation: 0 minutes); the public Personal repository's monitors (free).
- **Independent review**: two medium findings (secrets inherited by child processes; a re-run could repeat an answered
  request) and four low ones (the allowance reserve; requests displaced or left unanswered; trashed items in Drive; the
  drop's lock taken before authentication). All fixed in `900c82a` and covered by tests.
- **Tests**: `npm test` 536 (522 passed, 14 skipped, 0 failed), of which `cloud-operations.test.mjs` 32; opt-in, on this
  machine's Docker: the simulated runner 5/5 (real backup and Docker drill on `postgres:18` (18.7), the real drop behind
  a loopback web app; age, git, docker, tar and the PostgreSQL client wrapped: none received a secret); commercial 13/13
  and portable 20/20 after the store change. smokke-dashboard: Playwright 100 passed (1 skipped as on `main`); Python
  suites rehearsal/local 90, restore-verify 193, backup-evidence 102, hook 57. The devcontainer resolves with the Dev
  Containers CLI 0.90.0 (desktop-lite 1.2.10, docker-in-docker 2.17.0).
- **State**: nothing ran on GitHub Actions (private-repository jobs have been refused since 2026-11-27 12:36 UTC); no PR
  opened; release candidates `4233a39` and `6c76b7a` unchanged; production export on hold; production untouched.
- **For the owner** (`CLOUD-OPERATIONS.md`, "Set up once"): verify the $0 budgets and the billing cycle date; the
  read-only token `OPS_READ_TOKEN`; the Drive drop (`DRIVE_DROP_URL`, `DRIVE_DROP_KEY`); `POOL_BACKUP_PGPASSWORD`;
  the variables `POOL_BACKUP_AGE_RECIPIENT` and `OPS_COMMIT` = `900c82a572d489de40bd2def62b89c0a62849664`; the workflow
  and the form on Commercial `main`.

## 10. Cloud route registered; Maintenance Center published (owner-authorized, later on 2026-11-28)

- **Checked first, before any credential is stored**: both repositories private, and `r88510179-collab` (admin) is the
  only collaborator of each; Commercial `main` unprotected, so the two files could go on as a fast-forward of their own.
  Pinned actions: `actions/checkout@3d3c42e` is v7.0.1 and `actions/setup-node@949feb2` is v7.1.0 (read from the public
  repositories' tags). On all 41 branches, no workflow but the cloud one names `OPS_READ_TOKEN`, `DRIVE_DROP_URL`,
  `DRIVE_DROP_KEY` or `POOL_BACKUP_PGPASSWORD`, and none prints all secrets (`toJSON(secrets)`, `secrets[…]`) or runs
  for `pull_request_target` or `workflow_run`. The owner-only controls are those tested in section 9 (the job's
  condition on actor, triggering actor and issue author; the request read again, open and unchanged; never a
  production export from a re-run; the strict allowance check). The four Commercial Netlify sites deploy by API upload
  (none builds from this repository's `main`; three production deploys locked), so a push to `main` changes no site.
- **Commercial `main`** `82ced3c` → `bddfa49`: `.github/workflows/commercial-cloud-operations.yml` and
  `.github/ISSUE_TEMPLATE/commercial-backup-cloud.yml`, identical to `900c82a`; nothing else. GitHub lists "Commercial
  cloud operations" as active; the push started no run. It stays inert until `OPS_COMMIT` and the secrets are set;
  `QUOTA_POLICY` is not set (strict).
- **Maintenance Center published**: smokke-dashboard `main` fast-forwarded `06f974f` → `8c33f40` (the five commits of
  the Commercial backup card). Production deployment `dpl_9rPVeBJavvVFTzqdeXwLmZwJ27sh` READY at `8c33f40`; protection
  check 26/26 PASS on `dashboard.smokkeventures.com`, `smokke-dashboard.vercel.app` and the deployment's own address;
  the published hold record says HOLD. Rollback target `dpl_BUTBQzZaG47QF1GjpkBx2gvjXqqj` (`06f974f`). The push queued
  one "Personal Pool checks (push)" run (this commit touches that workflow's paths): GitHub ended it in 4 seconds
  without a log, so no runner started and no minute was used, as with every private-repository job since 2026-11-27.
- **Left for the owner**: `CLOUD-OPERATIONS.md`, "Set up once", with a direct link for every secret and variable. No
  credential was stored or regenerated; the production export stays on hold; release candidates unchanged.

## 11. Codespaces for G2 and W1 while the Actions allowance is used up (later on 2026-11-28)

- **Billing, verified by the owner**: the Actions allowance ($12 of included compute for November) is used up; Codespaces
  shows $0 consumed; both products have $0 budgets. So until the next billing cycle, G2, the rehearsal and W1 run in a
  codespace of this branch, within the Codespaces allowance (120 core-hours and 15 GB-month; an estimated 4 core-hours
  for all three). Nothing was provisioned by this session and no budget was changed.
- **Security fix found on the way (`0221759`)**: the restore drill's disposable PostgreSQL kept its data on an anonymous
  Docker volume that outlived the container; of 25 such volumes left by this session's test runs, 24 still held the
  restored rows readable in `pg_wal` (synthetic data only: no production export has ever run). The drill now keeps its
  data directory in memory (`--tmpfs /var/lib/postgresql`), writes no container log, and is removed with its volumes;
  re-tested with real Docker: no volume appears at any point. The Mac route gets it with its next update; a Mac that
  ran rehearsals may hold such volumes with synthetic data (`docker volume ls -f dangling=true`).
- **W1 production in a codespace (`0221759`, review fixes `4a8b4d7`)**: allowed by hand only in the repository owner's
  own codespace (`CODESPACES`, `GITHUB_USER`), with the confirmation typed; the same run as the workflow's (both
  rehearsal shapes and the synthetic Drive proof first, the hold read again, the drill, the verified store). The backup
  itself asks for the password, on the terminal with echo off, only after the rehearsal and only while the hold is
  AUTHORIZED; the run's working files live on an in-memory filesystem; Ctrl-C, SIGTERM or SIGHUP removes the run's
  folders and drill server before it ends (checked with a real interrupted rehearsal). G2 runs without the backup's
  secrets. The devcontainer adds the GitHub CLI and forwards no port but the desktop's.
- **Independent review** of this change: no way found to start a production export without the owner, the confirmation,
  a passing rehearsal and an AUTHORIZED hold; the tmpfs fix confirmed. One medium finding (an interrupted run left the
  password file and this run's key on disk) and five low ones (the password readable in the process's environment;
  prompt handling; event variables set by hand; G2's installers seeing secrets; the drill's container log): all fixed in
  `4a8b4d7`, with tests.
- **Tests**: `npm test` 544 (530 passed, 14 skipped, 0 failed), of which `cloud-operations.test.mjs` 40; opt-in, on
  Docker: the simulated runner 6/6 (a Codespace production case added; no Docker volume or drill container left);
  commercial 13/13 and portable 20/20. `codespace.sh` passes shellcheck; the devcontainer resolves (desktop-lite 1.2.10,
  docker-in-docker 2.17.0, github-cli 1.1.3).
- **`OPS_COMMIT`** for the workflow is now `4a8b4d7892810d6532a7468b16cbbe835a9a42e3` (the workflow on `main` is
  unchanged). Production export still on hold; release candidates unchanged; nothing in production touched.

## 12. G2 on Codespaces (2026-11-29): 4 passed, 3 failed, 10 blocked — causes, staging cleanup, corrections

- **The run** (owner, in a Codespace; its announcement was posted at 09:47:54 UTC): passed C1, A1, K1, Z1; failed C2, P0, I1;
  blocked the ten checks that need P0 or I1 (A2, A3, P1, S1, S2, R1, R2, R3, V1, I2). ChatGPT inspected the runner and
  confirmed the QA account assignments independently.
- **P0 and I1: the runner's defect, not the application's.** The runner waited for the first window with
  `locator('#authCard,#signOut').first()`; `#signOut` comes first in the page, so the wait for "the Netlify login is done"
  ended only once the commissioner had signed in to the application there, and the storage state captured then (meant
  to carry the Netlify login) carried the commissioner's `__Host-pool-platform-session` into the participant's and the
  outsider's windows. Those were already signed in, so the runner never asked for their sign-ins, and the identity checks
  of P0 and I1 found one account in all three roles. Reproduced in the browser suite: the old wait still waiting with the
  sign-in card shown, and a copied storage state signed in as the first account. No wrong identity was produced by the
  application: each window had the cookie it was given.
- **C2: the commissioner's window was at 90% browser zoom.** 375, 390 and 430 CSS px were laid out at 416, 433 and 477;
  headed Chromium at 90% gives exactly those numbers (devicePixelRatio 0.9). How the zoom was set (a key press or a pinch
  reaching the window through the desktop) is not known. Netlify's HUD (`#nl-hud-frame`), an element Netlify's own script puts into the page
  (no application file contains it), reached past the screen as well. Neither is an application layout defect, and the run showed none.
- **Staging read back (read-only, QA branch `br-frosty-math-bde1lr4y` only), 2026-11-29 about 10:20 UTC**: the run's
  announcement "SYNTHETIC G2 acceptance mx1n82oq" (`1706a37d-b42b-4e86-baa6-92f47d59dba1`, pool
  `c99-p7-disposable-survivor-1103`, posted 09:47:54 UTC) was still up; its alert event (id 2) had been planned with no
  delivery (0 rows) and the planner's cursor was past it; group sending off. K1's changes as designed: "Synthetic capacity
  fixture 1" paused and made active again, "Synthetic capacity fixture 2" inactive, "SYNTHETIC G2 room mx1n82oq" added,
  512 counted entries. No pool role, role invitation or staff audit row, no participant invitation, and no entry of the
  Phase 7 pool came from the run; none of its sessions or sign-in codes remain (Z1 signed out).
- **Cleanup on staging (owner-requested), 2026-11-29 10:27:52 UTC**: that announcement withdrawn by one guarded statement
  on the QA branch (that id, that title, that pool, still up), with the withdraw function's effect: `withdrawn_at` set,
  open deliveries cancelled (there were none) and an audit row `announcement-withdrawn`. Recorded as `operator` with
  `withdrawn_by` `operator:g2-cleanup-20261129`, not as the commissioner, who did not withdraw it. Read back: no
  announcement up, 0 deliveries, sending off, the capacity season at 512. K1's changes were left as designed.
- **Corrections** (the runner only: `tests/e2e/hosted-workspace-acceptance.mjs`, `tests/e2e/workspace-acceptance-core.mjs`;
  no application, migration or release-candidate file changed):
  - application sessions isolated: one browser context per role; the wait ends at whichever element is shown; of the
    first window's cookies only the staging site's own host-login cookie is carried (never the application's session or
    Auth cookies, never another host's, never storage); a window must start signed out of the application;
  - expected identities: the three QA addresses are given to the run (flags, `G2_*_EMAIL`, or asked at the start); each
    prompt prints the exact address, the window's form is filled in with it, and U1–U3 prove each window is that address
    (verified, the branch's issuer, three different accounts, each with its role in the pool) before anything is written;
    a window signed in as another account is signed out and asked again (three tries); a code sent to the right address
    that yields another account would stop the run as a possible application defect;
  - layout: the width and pixel ratio are checked before measuring; a zoomed window is asked to be set back (Ctrl+0) and is
    BLOCKED if it is not, never measured; Netlify's HUD alone is hidden while measuring and reported (no application file
    uses its id; an overflowing application element is still found);
  - reruns: X0 undoes what an interrupted run left (its announcement, the outsider's role or open role invitation, open
    invitations of entries it added), X1 undoes this run's own writes that a blocked or failed check left, K1 repairs a
    capacity season it left short and retires the earlier run's added entry instead of a fixture entry; entry editors are
    opened and checked to be open (a press during a roster refresh opened nothing, a flake found by the new suite).
- **Independent review** of the corrections (a separate agent, read-only): window isolation, the identity checks and the
  zoom arithmetic held up. It found that X1 could still write after a failed U2/U3 (and remove a role of an account whose
  address matched but whose role check failed), that the cleanup could remove roles or invitations G2 never gives, that a
  fatal identity mismatch did not stop the run, that a zoomed later width hid problems found at an earlier one, gaps in
  K1's repair, cut addresses passing the scrub, and a wrapper with text hidden with the HUD. All fixed: a role's window is
  recorded only once proved; X1 needs X0 and undoes only this run's own announcement and entries; only a View only
  invitation and a View only or Roster assistant role are ever removed, anything else fails X0; a mismatch stops the run
  and leaves the windows signed in; measured widths keep their findings (FAIL), only unmeasured ones are BLOCKED; K1
  repairs over and under 512 and uses only active entries; the three addresses are redacted even in part; a wrapper is
  hidden only when it holds nothing else.
- **Tests** (this container: PostgreSQL 18.7, Chromium 1.63.0 Playwright, headed under Xvfb where a display is needed):
  `npm test` 552 (538 passed, 14 skipped, 0 failed); the browser suite 72/72 in Chromium (`final-results.e2e.test.mjs`,
  seven "G2: …" checks among them: the full routine with database read-back, wrong-account retries with nothing written,
  the rerun with leftovers, Netlify's HUD and a zoomed window, the identity-mismatch stop, a foreign outsider role, the
  hosted runner's own windows with a simulated person, and the cookie filter against the old storage-state copy);
  `g2-layout-guard.test.mjs` 5/5 (a real 90% zoom in headed Chromium; the HUD under the pages' CSP). A K1 flake the new
  checks exposed (a Manage press during a roster refresh opened nothing) was fixed and the check passed six runs in a row.
- **Not changed**: production (no connection to `fancy-brook-65396623`), the application, its migrations and the approved
  release candidates, the backup hold, and spending ($0: nothing provisioned; the tests ran in this session's container;
  a push to this branch starts no workflow). The next owner-assisted G2 run uses a codespace of `ccr-c006e390-kfpyou`.

## 13. G2 passed (2026-11-29); W1 next

- **G2 / W0: PASSED**, reported by the owner: 22 passed, 0 failed, 0 blocked, in a Codespace of `ccr-c006e390-kfpyou`;
  evidence `report.html` kept privately in that codespace (`~/g2-evidence-20261129T114730Z`), not copied here. W0 is done;
  G2 is not to be run again for this release.
- **Staging read back afterwards (read-only, QA branch `br-frosty-math-bde1lr4y`)** agrees with a full pass of run
  `mx1rzxng`: its announcement posted at 11:54:54 UTC and withdrawn by the commissioner; the pool role trail View only
  (accepted by the invited account) → Roster assistant → removed, 11:55:04 to 11:55:09; that invitation claimed; no pool
  role held by anyone; the entry it added ("SYNTHETIC G2 corrected mx1rzxng") with its `.invalid` invitation revoked; in
  the capacity season the earlier run's "SYNTHETIC G2 room mx1n82oq" retired, "SYNTHETIC G2 room mx1rzxng" added and
  "Synthetic capacity fixture 1" active again, 512 counted; no delivery; group sending still off; no session left.
- **Not done, as instructed**: G2 not repeated; no group notification activated (staging's sending stays off; the Pool
  Alerts release C, which would enable production sending, is not started). Release candidates `4233a39` and `6c76b7a`
  unchanged; production untouched.
- **W1, where it stands (read-only checks, 2026-11-29)**: no backup request has been opened and "Commercial cloud
  operations" has never run (GitHub's Actions allowance is used up until the next cycle, section 11). "Commercial Pool
  Backups" holds only `commercial-prod-20261123T002809Z-92607.tar.gz.age`; no "Rehearsals (synthetic)" folder yet, so no
  rehearsal has stored through the Drive drop. An Apps Script project ("Untitled project") was created on 2026-11-28 at
  18:50 UTC and is unchanged since; it is not confirmed to be the drop, and the runbook puts the drop in the Google
  account that owns "Commercial Pool Backups", which is another account. Repository and Codespaces secrets and variables
  cannot be read from here. The hold record lives in smokke-dashboard (not attached to this session); it said HOLD when
  last read (section 10) and nothing here changed it.
- **W1 code re-verified at this branch** (unchanged since `OPS_COMMIT` `4a8b4d7`: `ops/backup`, the cloud run code and
  the workflow), PostgreSQL 18.7 and Docker in this session's container: the simulated runner 6/6 with the real Docker
  drill on `postgres:18` (both rehearsal shapes, the synthetic package through the drop opened with the keeper's key, a
  HOLD answered before anything runs, the allowance stop, an authorized request refused at the store check, the owner's
  Codespace path; no container or volume left); portable 20/20; commercial 12/13, the thirteenth (the Mac setup run
  twice) needing a smokke-dashboard checkout beside this repository, which this session does not have: it concerns the
  Mac route only.
- **Left for the owner, in order** (`CLOUD-OPERATIONS.md`): (1) the Drive drop in the account that owns "Commercial Pool
  Backups" ("Set up once", step 3), giving `DRIVE_DROP_URL` and `DRIVE_DROP_KEY`; (2) `OPS_READ_TOKEN` (step 2); (3) the
  keeper's public key `POOL_BACKUP_AGE_RECIPIENT`; for the Codespace route these three and the token are Codespaces
  secrets ("Codespaces now", step 2), never `POOL_BACKUP_PGPASSWORD`; (4) the rehearsal in a codespace of
  `ccr-c006e390-kfpyou`: `bash pool-platform/ops/cloud/codespace.sh rehearsal`, expecting PASS for both shapes and the
  synthetic package in "Rehearsals (synthetic)", opened once with the keeper's key; (5) only when the owner lifts the
  hold, immediately before W3: `bash pool-platform/ops/cloud/codespace.sh production`.

## 14. The first cloud rehearsal prepared (2026-11-29; nothing run, nothing charged)

- **Configuration (the owner, with ChatGPT's guidance)**: `OPS_READ_TOKEN`, `DRIVE_DROP_KEY`, `DRIVE_DROP_URL` and
  `POOL_BACKUP_AGE_RECIPIENT` configured; the Apps Script drop created, `setupDrop` run and the web app deployed. Not
  recreated, not asked to be. The rehearsal waits for the monthly Actions allowance and then uses this configuration.
- **Verified without credentials**: on `main` (`bddfa49`) the workflow and the request form are the reviewed ones and
  "Commercial cloud operations" is active (never run so far); `drive-drop.gs` and its client are identical from `900c82a`
  (the setup link's version) through `OPS_COMMIT` `4a8b4d7` to this branch, so the deployed drop and the runner agree;
  `setupDrop` binds the drop to folder id `1y-LRP-e0CjpAkQC6uPwrEVc3B7JjFV9u`, which is the existing "Commercial Pool
  Backups" (the connected Google account can add to it); no "Rehearsals (synthetic)" subfolder yet, as expected before
  the first stored rehearsal (the drop creates it then). smokke-dashboard `main` (`8c33f40`): the Maintenance Center's
  "Request a backup" opens this repository's cloud form, and the hold record says HOLD with no authorization.
- **Not verifiable from here, and checked by the rehearsal itself**: the secrets' values and the deployment. Its first
  step is a signed `check` of the drop before anything is stored, then the synthetic package is stored and read back;
  `CLOUD-OPERATIONS.md` ("The first cloud rehearsal") maps each possible answer to the one setting it names, so any
  correction is asked for only on that evidence. One thing to look at (not change) beforehand: the workflow reads
  `OPS_COMMIT` and `POOL_BACKUP_AGE_RECIPIENT` as repository variables.
- **$0 and the hold**: nothing was started; a push to this branch starts no workflow; the plan step reads the billing
  report first and stops unless an hour of free allowance is left and nothing is charged (`QUOTA_POLICY` strict), and
  GitHub's $0 budget is the second guard. The production export stays on hold; release candidates unchanged; G2 not
  repeated.

## 15. Release preparation while GitHub's allowance is used up (2026-11-29; read-only, nothing changed)

The December order, the credentials, the designated accounts and the backup role's updates are in
`DECEMBER-RELEASE-SEQUENCE.md`. What was checked for it, all read-only:

- **Personal production Pool Alerts (14:28 UTC).** Sender `/v1/health` 200: environment `production`, version
  `139d4b25…`, owner, status and monitor tokens configured. Database (`flat-cake-85432375`, counts only): environment
  `production`, group sending **off**, enrollment open, 0 devices, 0 device checks, 0 open deliveries; the hourly
  trigger ran 24 times in 24 hours, every run `paused` as designed, the last at 14:17:02, no run has ever ended in error.
  Both sites (`r88510179-collab.github.io/nfl-pool/`, `picks.smokkeventures.com/nfl-pool/`) serve the alert card, the
  manifest and the worker, map to the production sender, and the sender's CORS accepts both origins. The monitor
  (public repository, no cost) ran 3 times since P3, each a success; the last: Personal production *healthy*, Personal
  staging *warning* (`many-subscriptions-expired`, staging only). GitHub started 3 of the 10 or so scheduled times.
  P4 needs only the phones (`nfl-pool/push/ACCEPTANCE.md`, E); "Pool Alerts maintenance" has never run.
- **Commercial production accounts (counts and digests only; no address read out or recorded).** 12 accounts, 5
  verified; four of the verified ones are the owner's own addresses (compared by digest here), which are the designated
  W5/W7 accounts. 0 outstanding original invitations (the last unclaimed one expired 2026-09-26), 0 e-mail invitations,
  the identity pin names production's own Auth, the Workspace is not installed, no season is near 512 entries. The
  released frontend issues e-mail invitations and cannot withdraw them; the Workspace can.
- **The backup role's updates, rehearsed** on PostgreSQL 18.7 with synthetic data (`evidence/role-update-20261129/`,
  script and output). After W3: compatible with every Workspace check and way back, and the Pool Alerts fingerprint stays
  at the manifest's "before" value. After the Pool Alerts migrations: the update moves the fingerprint from `e0bf397a…`
  to `2df54ed0…`, which `release.mjs` rejects for every operation; revoking only those grants restores `e0bf397a…`. An
  owner decision, not a change to the release candidate (`DECEMBER-RELEASE-SEQUENCE.md`, section 5). Also seen there:
  once the Pool Alerts functions exist, `close-workspace.sql` and `verify.sql` refuse, so a rollback after C2 goes Pool
  Alerts first. Production today: the role reads 15 of 15 tables, member of no role; no default privilege that could
  touch C2's catalog.
- **Release-window credentials**, from the workflow and `release.mjs` at `4233a39` (identical on this branch) and Neon's
  API key documentation (updated 2026-11-25): the project is organization-owned (`org-dawn-leaf-10280035`), so a
  project-scoped key is available; every Neon call the tool makes is a project endpoint. Repository secrets and Vercel's
  environment variables cannot be read from here (Vercel answered 403).
- **Commercial production site**: deploy `6b04a9e3bc6210c2d6488be0` still current, production, locked, from `64a5bdbd`.
- **Scheduled workflows in the 16 private repositories** (independent read of each default branch and its runs):
  - Phase 10 schedule sync, here: scheduled runs `skipped`, 0 billed.
  - smokke-fantasy-gm, `prewarm.yml` (hourly): 1 billed minute per run; about 100 minutes a month as GitHub actually
    fires it, 720 nominal.
  - smokke-fantasy-gm, `keepalive.yml` (every 6 hours): about 66 a month, 120 nominal. It calls the same route Vercel's
    daily cron in `vercel.json` calls; that cron is accepted only if `CRON_SECRET` is set on Vercel, which cannot be read
    from here.
  - No other private repository has a scheduled workflow on its default branch. smokke-dashboard's daily scheduled
    backup ended on 2026-11-24.
- **Not changed**: production, staging, every release candidate, the backup hold, any secret, any workflow or setting.
  No export, no G1, no G2. PostgreSQL 18.7 was installed in this session's container only, for the rehearsal; its
  throwaway cluster was deleted afterwards. No GitHub run was started.


## 16. Phone acceptance automated for both apps (2026-11-29; nothing deployed, nothing sent to a phone)

- **What** (procedure and evaluation: `PHONE-ACCEPTANCE-AUTOMATION.md`): one acceptance for the Personal and the Commercial
  Pool, Android and iPhone. The owner enrolls each phone once by the code it shows, allows notifications and taps each check
  notification; the Maintenance Center (or its command line on any computer) sends test, release, repeat and correction to
  every enrolled phone, reads each phone's own receipt and tap, records the verdict (`auto:`) and writes a PASS/FAIL report
  (Markdown and JSON). Simulated runs sit in their own section and never change a verdict.
- **Reused unchanged:** Personal's device checks (migration 007, the sender's four owner routes, the service worker's
  receipts) and its app; Commercial's test alerts and receipts (20261128); the Maintenance Center's page, API, tokens and
  verdict action; the status telemetry; the existing Playwright suites (run by `simulate`, reported as simulated).
- **Added to Commercial (review-only, this branch):** `migrations/20261129_pool_alerts_device_checks.sql` (two new tables,
  one browser RPC `pool_platform_alerts_request_check`, six sender functions; no existing object changed) and its rollback;
  the sender's `/v1/owner/devices`, `/check`, `/checks`, `/check-confirm` with Personal's fields plus the push service;
  receipts for check alerts with repeat recognition in `service-worker.js` (IndexedDB, bounded to 1.5 s); *Ask for a device
  check* on the card; the `/api/alerts/ack` route accepts the `repeat` flag; `activate` now needs a passed, received and
  opened check per platform over that platform's own push service (`release-lib.mjs deviceEvidence`) instead of two
  platform-blind test alerts; `rollback-20261127` also removes the new RPC. Manifest: 20261129 `fd2096a8…111a`, catalog after
  it `355a3d59c1347952ab3e6f83a74ed6318ecb6613c1502c7fc3ce003651179ed7`; sender bundle `75b5a9472a83352f87ef93b60b3fa7aa831e06258a7dbf1e20bae09d02bd0184`
  (built twice, identical). This changes the Commercial release candidate: C2 needs the owner's approval of this commit.
- **Maintenance Center** (smokke-dashboard branch `ccr-b8a1dbd8-g2tcwg` at `4a7a382`, not published): shared core with the eight evidence
  rules, run loop and report; *Automatic acceptance* on the operations page; Commercial checks switched on (an older sender
  is reported as not offering them); `scripts/pool-alerts-acceptance.mjs` (`devices`, `run`, `simulate`).
- **Personal** (r88510179-collab.github.io branch `ccr-b8a1dbd8-g2tcwg` at `3d5e7f3`): `push/ACCEPTANCE.md` points to the
  automatic run; no code change.
- **Firebase Test Lab and Appium:** evaluated, not adopted (Test Lab: no URL mode, iPhone needs Xcode, devices wiped each run,
  5 physical runs a day on Spark, shutting down 30 September 2027; Appium: iPhone needs a Mac-built, Apple-signed
  WebDriverAgent; Android would trade four taps for developer-mode setup and a computer on the same Wi-Fi).
- **Tests (this container, PostgreSQL 18.7, Chromium of Playwright 1.63.0; WebKit is not installed here):** Pool Alerts SQL
  fixtures all PASS, including the new device-check fixture, the 20261129 rollback restoring `e0bf397a…` exactly and the
  full removal; `npm test` 556 (542 passed, 14 opt-in skipped, 0 failed); sender 34 (32 passed, 2 opt-in skipped); sender
  end to end on PostgreSQL 2/2 (a full four-scenario check round through the real sender role); release rehearsal 10/10
  (three migrations staged by fingerprint, rolled back 20261129 → 20261128 → 20261127 exactly); browser end-to-end suite in
  Chromium 72/72. Maintenance Center: node tests 55/55, Playwright 106 passed, 1 opt-in skipped. Its `simulate` over the
  real repositories: Personal Chromium suite PASS, Commercial card and worker PASS (21), Commercial WebKit iPhone suite
  SKIPPED (no WebKit in this container; it first reported FAIL, which was corrected to a skipped prerequisite). Cross-repository contract
  run (scratch, not committed): the Maintenance Center's core and sanitizers drove the real Commercial sender on PostgreSQL
  with scripted stand-in phones: both PASS on all four scenarios with the repeat recognized, `deviceEvidence` agreed, and an
  enrolled FCM "iPhone" and a laptop both FAILED with the right reasons; group sending never on.
- **Not done, needs the owner:** applying 20261129 and the new bundle to Commercial staging (`release.mjs stage --target
  staging`, then the Data API schema-cache refresh and the hosted staging app rebuilt); publishing the Maintenance Center
  branch; the physical run itself (the phones). Nothing in production or staging was changed; no group notification was
  activated; $0.
