# Cloud operations: W1 and G2 without a Mac, at $0

The Commercial backup (W1) and its rehearsal run on a **GitHub-hosted runner**, started from your phone. G2 (the hosted
Workspace acceptance) runs in a **GitHub Codespace**. Both use only the free allowances that come with your GitHub
account; nothing here has a price, and the guards below stop a run instead of letting anything be charged. The Mac
route (`MAC-SETUP.md`) still works and is now optional.

| What | Where it runs | Started by | Code |
| --- | --- | --- | --- |
| W1 rehearsal (synthetic data) | GitHub Actions, one standard Linux job | the request form or *Run workflow*, from the phone | `ops/cloud/cloud-run.mjs` over `ops/backup/commercial-backup.mjs` |
| W1 production export | same job, after the rehearsal | same, typed confirmation, **hold record AUTHORIZED** | same |
| G2 / W0 acceptance — **passed 2026-11-29, not to be repeated** | Codespace (2 cores), desktop in the browser | you, in the Codespace | `ops/cloud/codespace.sh g2` over `tests/e2e/hosted-workspace-acceptance.mjs` |
| W1 rehearsal by hand | Codespace | you | `ops/cloud/codespace.sh rehearsal` |
| W1 production export by hand | your own Codespace, after the rehearsal | you: typed confirmation and password, **hold record AUTHORIZED** | `ops/cloud/codespace.sh production`, the same run as the workflow's |

## Codespaces now (the Actions allowance is used up until the next billing cycle)

Codespaces has its own allowance (GitHub Free: 120 core-hours and 15 GB-month of storage a month), separate from Actions,
and a $0 budget stops it there. G2, the rehearsal and, once you lift the hold, W1 itself run in one codespace of this
branch: G2 about an hour (2 core-hours), the rehearsal about 15 minutes, the production export about 20.

1. **Settings, once** ([Codespaces settings](https://github.com/settings/codespaces)): keep the *Default idle timeout*
   short (the default 30 minutes is fine) and set the *Default retention period* to 1 day, so a forgotten codespace
   stops and disappears on its own.
2. **Codespaces secrets** (same page, *Codespaces secrets* → *New secret*, repository access: only
   `commercial-v1-audit-sandbox`), only for W1: `OPS_READ_TOKEN`, `DRIVE_DROP_URL`, `DRIVE_DROP_KEY` (the same values as
   the repository secrets) and `POOL_BACKUP_AGE_RECIPIENT` (your keeper's public key). **Never** `POOL_BACKUP_PGPASSWORD`:
   GitHub puts Codespaces secrets in every terminal of the codespace; the password is typed when it is needed, and
   `codespace.sh` refuses to run while one is stored. G2 and a plain rehearsal need no secret at all.
3. **Open the codespace** on this branch, choosing the 2-core machine:
   <https://codespaces.new/r88510179-collab/commercial-v1-audit-sandbox/tree/ccr-c006e390-kfpyou> (the G2 corrections of
   2026-11-29 are on this branch; `ccr-f3d65e2c-j6t9zd` does not have them). Install no extension.
4. **G2**: passed on 2026-11-29 (22/0/0); do not run it again. (It was: `bash pool-platform/ops/cloud/codespace.sh g2`,
   then Ports → 6080 → Open in Browser, password `vscode`, and the sign-ins; see "G2 in a Codespace" below.)
5. **Rehearsal**: `bash pool-platform/ops/cloud/codespace.sh rehearsal`. With the Codespaces secrets it also stores the
   synthetic package in "Rehearsals (synthetic)", encrypted for your keeper key, so you can check that your key opens it.
   The answer and the evidence are kept in `~/w1-evidence`.
6. **W1 production**, only after you have lifted the hold for it (immediately before W3, as planned):
   `bash pool-platform/ops/cloud/codespace.sh production`. Type `commercial-production-export`. The run is the
   workflow's: the rehearsal of both shapes and the synthetic Drive proof first; then, only if the hold record is
   AUTHORIZED, the backup itself asks for the password of `pool_platform_backup` (typed on the terminal, not shown,
   never in an environment variable or a file but this run's own password file); then the export, its restore drill,
   and the package stored in "Commercial Pool Backups" and read back byte for byte. The run's working files (that
   password file, its key, the packages) live in an in-memory filesystem; Ctrl-C removes them and the drill server
   before the run ends. Keep the evidence file (`~/w1-evidence`), then **delete the codespace**.

**Is a codespace as safe as the workflow for W1?** Close, with the steps above.
- Same: the code path and every guard; the owner alone (a codespace of this private repository is yours only, and the run
  also checks `GITHUB_USER`); the confirmation; encryption (packages are age-encrypted, the store is the write-only drop);
  the drill's restored data and the run's working files stay in memory, so neither a stopped run nor a stopped codespace
  leaves them on its disk; no port is forwarded but the desktop's, and forwarded ports are private.
- Weaker: a codespace lives on between sessions, with a shell and an editor running as you, while a workflow's machine is
  discarded after one job; anything running as you there could read the run while it runs. Hence: the password typed at
  the backup's own prompt, never stored; a fresh codespace for W1 with no extensions; deleted right after. Codespaces
  secrets stay in that codespace's terminals until it is deleted (a read-only token, a write-only drop key and a public
  key); G2 runs without them.
- Not changed: the hold. Nothing reads production while the hold record says HOLD, whichever route you use.

## What one run does

`.github/workflows/commercial-cloud-operations.yml`, one job of at most 20 minutes:

1. **Plan** (no production secret in this step). The request must be yours: an issue you opened with the form
   *Commercial backup request (cloud)* in the last 24 hours, or *Run workflow* by you on `main`. An issue is read again
   from GitHub and must still be open and unchanged: a request runs once (it is closed when answered), and a re-run of
   the job must be started by you and never repeats a production export. A production request is answered at once while
   the hold record says HOLD (nothing installed or read). Then GitHub's billing usage report is read: the job ends here
   unless at least an hour of this month's free Actions allowance is left and GitHub reports no Actions or Codespaces
   charges.
2. **PostgreSQL 18 client and age** are installed (the step proven by the portable backup workflow).
3. **Rehearsal on synthetic data, both shapes**: production's schema today, then the final schema after W3 and C3 with
   the backup role updated after each, each restored and compared on a disposable `postgres:18` in Docker on the
   runner. It checks, without writing, that the Drive drop answers for "Commercial Pool Backups".
4. **The synthetic package goes into Google Drive** through the drop, into "Commercial Pool Backups / Rehearsals
   (synthetic)", read back byte for byte. This proves the storage path with synthetic data every time.
5. **Production export**, only for a production request, only if 3 and 4 passed: `commercial-backup.mjs` reads the hold
   record again and refuses unless it is AUTHORIZED, checks the target (pinned endpoint, read-only, the backup role of
   the exact reviewed shape), exports encrypted for your keeper key and a key made for the run, restores the package on
   a disposable server and compares everything, and only then stores it in "Commercial Pool Backups" through the drop,
   read back byte for byte. The backup role's password reaches this step only for a production request the plan let
   through; it is written to a private temporary password file and destroyed afterwards.
6. **The answer**: a comment in your request (every step, the Drive result), the issue closed, the evidence in the run
   summary. A refusal by the hold is an answer (the job is green); a failure is red. If the job ends without answering
   (the install failed, a step reached its time limit), its last step answers the request instead.

The code that runs is the commit in the repository variable `OPS_COMMIT`. `main` holds only the workflow and the form,
so nothing of the release candidates is merged to run this.

## Why nothing can be charged

- **No schedule.** The job starts only when you ask. No artifact, no cache, no larger runner, no service container.
- **The plan reads the billing report first** (`ops/cloud/quota.mjs`): `GET /users/{you}/settings/billing/usage` for
  the month. GitHub Free includes $12 of Actions compute a month (Pro $18; set `ACTIONS_INCLUDED_USD`); a standard Linux
  minute costs $0.006. A run starts only while at least 60 minutes' worth are left: the job's whole 20-minute limit,
  plus 40 for runs the report may not show yet (it is not real-time). Measured here: both rehearsal shapes take about
  10 seconds of work; a whole job is a few minutes, most of it installing the PostgreSQL client.
- **Unverifiable means stopped** (`QUOTA_POLICY` strict, the default). If the report cannot be read, the run stops and
  says why. Only if you set `QUOTA_POLICY` to `github-enforced` does it rely on GitHub's own stop alone.
- **GitHub's own stop**: with a $0 budget set to *stop usage* (or no payment method), GitHub does not start a job once
  the allowance is used. This is the second guard, and you check it once (below).
- **Codespaces**: GitHub Free includes 120 core-hours and 15 GB-month of storage a month; the codespace has 2 cores (2
  core-hours an hour), nothing is prebuilt (prebuilds would use Actions minutes), and it is stopped after 30 idle
  minutes by default. Stop it when you are done and delete it after G2: a stopped codespace still uses storage.

## Set up once (you)

Done for you on 2026-11-28: the workflow and the request form are on Commercial `main` (`bddfa49`, those two files
only), and the Maintenance Center publishes "Request a backup" to this form (smokke-dashboard `main` at `8c33f40`).
Checked before any credential is stored: both repositories are private and you are their only collaborator; the two
actions are pinned to the commits of `actions/checkout` v7.0.1 and `actions/setup-node` v7.1.0; no workflow on any of
the 41 branches names these secrets, prints all secrets, or runs for `pull_request_target` or `workflow_run`.

Nothing is regenerated: the backup role's password and your keeper key are the ones you already have. Enter each value
only in GitHub's or Google's own form. In this order:

1. **The $0 limits**: [Billing and licensing](https://github.com/settings/billing) → *Budgets and alerts*: Actions and
   Codespaces at $0 with *stop usage when the budget limit is reached* (or no payment method). The same page shows when
   the allowance is available again: private-repository jobs have been refused since 2026-11-27 12:36 UTC ("recent
   account payments have failed or your spending limit needs to be increased"), so nothing here runs before then.
2. **`OPS_READ_TOKEN`**: [create a fine-grained token](https://github.com/settings/personal-access-tokens/new): resource
   owner you; *Only select repositories* → `smokke-dashboard`; repository permission **Contents: Read-only**; account
   permission **Plan: Read-only**; nothing else. Then [new repository secret](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions/new):
   name `OPS_READ_TOKEN`. It reads the billing report and the hold record and can change nothing.
3. **`DRIVE_DROP_KEY` and `DRIVE_DROP_URL`**: in the Google account that owns "Commercial Pool Backups",
   [a new Apps Script project](https://script.new) → paste
   [`drive-drop.gs` as reviewed](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/blob/900c82a572d489de40bd2def62b89c0a62849664/pool-platform/ops/cloud/drive-drop.gs)
   → run `setupDrop` once and allow Drive access → copy the key from the execution log → Deploy → New deployment →
   Web app, *Execute as: Me*, *Who has access: Anyone* → copy the web app URL. Save both as
   [new repository secrets](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions/new).
   The drop accepts only a signed request (that key) for a package name of the backup's pattern, never overwrites,
   lists, reads out or deletes anything, and its answer is the stored file's name, size, SHA-256 and id; items in the
   trash are ignored; a request without the key is refused before the drop takes its lock. Packages are age-encrypted
   before they leave the runner.
4. **Variables** ([new repository variable](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/variables/actions/new)):
   `OPS_COMMIT` = `4a8b4d7892810d6532a7468b16cbbe835a9a42e3` (it has the drill fix of 2026-11-28; the workflow on `main` is unchanged); `POOL_BACKUP_AGE_RECIPIENT` = your existing keeper's age
   **public** key (`age1…`). `QUOTA_POLICY` stays strict: leave it unset (or set it to `strict`), never
   `github-enforced`. Leave `ACTIONS_INCLUDED_USD` unset (the Free amount, $12, the cautious one).
5. **Rehearse** once the allowance is available: [the request form](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/issues/new?template=commercial-backup-cloud.yml)
   (or [Run workflow](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/actions/workflows/commercial-cloud-operations.yml)),
   *Rehearsal*. Expect PASS, both shapes, and the synthetic package in "Rehearsals (synthetic)".
6. **Only after a passing rehearsal, the production credential `POOL_BACKUP_PGPASSWORD`** (the existing password of
   `pool_platform_backup`; do not reset it): [new repository secret](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions/new).
   The workflow passes it only to the run step of a production request the plan let through. A production export
   still needs the hold record lifted, which stays your separate decision.

Review now and then: [Secrets](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/secrets/actions),
[Variables](https://github.com/r88510179-collab/commercial-v1-audit-sandbox/settings/variables/actions), and the apps
that can act on your repositories ([installations](https://github.com/settings/installations)): the single-writer
assumption below covers them too.

## The first cloud rehearsal, from Maintenance Center (once the Actions allowance is back)

The configuration is in place (the owner, 2026-11-29): the secrets `OPS_READ_TOKEN`, `DRIVE_DROP_URL`, `DRIVE_DROP_KEY`,
the keeper's public key `POOL_BACKUP_AGE_RECIPIENT`, and the Drive drop (`setupDrop` run, web app deployed). Nothing is
to be recreated. The first rehearsal is also the check of the Drive drop: before anything is stored it sends a signed
`check`, then stores the synthetic package and reads it back byte for byte.

Checked on 2026-11-29 without any credential: the workflow and the form on `main` (`bddfa49`) are the reviewed ones and
"Commercial cloud operations" is active; the drop's script and its client are the same from `900c82a` (the version the
setup link shows) to `OPS_COMMIT` `4a8b4d7` and this branch; `setupDrop` binds the drop to the folder by its id, and that
id is the existing "Commercial Pool Backups"; the "Rehearsals (synthetic)" subfolder does not exist yet, as expected (the
drop creates it with the first package); the Maintenance Center's "Request a backup" opens this form; the hold record
says HOLD. The runner's code at `4a8b4d7` passes its suites again (simulated runner 6/6 with the real Docker drill).

**When**: once GitHub's billing page shows the new cycle's included Actions usage and no payment warning (jobs have been
refused since 2026-11-27). A request made while GitHub still refuses jobs is not run and gets no answer; nothing is
charged; close it and make a new one later (a request runs only within 24 hours of being opened).

**Look, do not change** (Settings → Secrets and variables → Actions): under *Variables*, `OPS_COMMIT` =
`4a8b4d7892810d6532a7468b16cbbe835a9a42e3` and `POOL_BACKUP_AGE_RECIPIENT` (the workflow reads both as variables, not
secrets); `QUOTA_POLICY` and `ACTIONS_INCLUDED_USD` absent. Under *Secrets*: `OPS_READ_TOKEN`, `DRIVE_DROP_URL`,
`DRIVE_DROP_KEY` (no `POOL_BACKUP_PGPASSWORD` is needed for a rehearsal).

**Then**: Maintenance Center → Commercial backup → **Request a backup** → Operation: **Rehearsal (synthetic data, no
production)**, Confirmation empty → Submit. Never the production option while the hold says HOLD.

**A pass looks like**: a "Started" comment with the free allowance left; then **PASS** for both shapes (production's
schema today, and the final schema after W3 and C3), with Drive: the synthetic package stored in "Commercial Pool Backups
/ Rehearsals (synthetic)" and read back; the request closed. Then open that package once with the keeper's identity
(`age -d -i <keeper identity> <package> | tar -tz | head`): only your keeper key opens it.

**If it is not a pass**, the answer says why; change only what it names:

| The answer says | It means | Look at |
| --- | --- | --- |
| nothing (the job's first step says "Set the repository variable OPS_COMMIT") | `OPS_COMMIT` missing or not a full SHA | the variable |
| the free allowance could not be verified: no billing read token | the job does not see `OPS_READ_TOKEN` | the secret's exact name |
| the billing usage report refused the read token (HTTP 401/403) or has no report (404) | the token lacks *Plan: read-only*, or has expired | that token's permissions and expiry |
| about N Linux minutes left, or charges reported | the allowance is not back, or something is charged | the billing page; wait |
| the keeper's age public key (the variable POOL_BACKUP_AGE_RECIPIENT) is not configured | it is a secret, or missing | the variable |
| the Drive drop address is missing or is not an Apps Script web app address | `DRIVE_DROP_URL` is not the deployment's `…/exec` URL | the secret's value |
| the Drive drop key is missing or malformed | `DRIVE_DROP_KEY` is not the 64-character key | the secret's value |
| …did not answer the check (not set up) | the deployed project has no key: `setupDrop` ran in another project | which project is deployed |
| …(signature) | the key is not that project's (`setupDrop` makes a new key each time it runs: never run it again) | the key from that project's last `setupDrop` |
| …(HTTP …, not JSON) | the web app is not open to *Anyone*, or the URL is not the web app | the deployment's access |
| …(folder unavailable) | the account the web app runs as cannot see the folder | the folder's sharing |
| …did not store the package (internal) | that account can see the folder but not add to it | the folder's sharing (Editor) |
| PASS, but Drive "was not tested" | the job does not see `DRIVE_DROP_URL`/`DRIVE_DROP_KEY` | the secrets' exact names |

## From an Android phone

- **Maintenance Center → Commercial backup → Request a backup** opens *Commercial backup request (cloud)* in the
  Commercial repository (in the browser, or the GitHub app if it opens the link). Choose *Rehearsal* or *Production
  export* (type `commercial-production-export`), submit. The answer arrives as a comment, with a link to the run.
- Or **Actions → Commercial cloud operations → Run workflow** in the phone's browser: choose the operation and type the
  confirmation for a production export. The result is in the run's summary.

Requests are handled one at a time; if several arrive while one runs, GitHub keeps only the newest waiting, and an
older waiting one gets no answer: open it again. (Other issues never take a request's place.)

**One assumption:** you are the only person who can write to the Commercial repository. Repository secrets are
available to a workflow on any branch, and on GitHub Free a private repository has no environment protection rules to
limit that; everything above relies on nobody else being able to push.

## G2 in a Codespace

On a computer's browser (G2 opens several windows): the Commercial repository → branch `ccr-c006e390-kfpyou` →
Code → Codespaces → Create (2-core). If an older codespace of another branch is still there, delete it rather than reuse
it. When it is ready, in its terminal:

```sh
bash pool-platform/ops/cloud/codespace.sh g2
```

It asks for the three QA addresses (or takes them from `G2_COMMISSIONER_EMAIL`, `G2_PARTICIPANT_EMAIL` and
`G2_OUTSIDER_EMAIL`, or from `--commissioner-email`, `--participant-email`, `--outsider-email` after `g2`), installs
Playwright 1.63.0 and Chromium the first time, then opens the sign-in windows on the codespace's desktop: Ports → 6080 →
Open in Browser → Connect (password `vscode`; keep the port private). In the first window sign in to Netlify only; then
sign in each window as the address the terminal prints for it (it is already in the window's Email field: press Send
code, type the code). Keep the windows at 100% zoom; to fit the desktop to your screen use noVNC's side menu → Settings →
Scaling mode: Local scaling, never the browser's zoom. `G2-HOSTED-WORKSPACE-ACCEPTANCE.md` has the details. The routine
does and checks the rest, and writes its report to `~/g2-evidence-<time>` in the codespace (outside the git checkout:
its screenshots can show account addresses, so it is never committed). Download the report (Explorer → right-click →
Download), then stop and delete the codespace. `bash pool-platform/ops/cloud/codespace.sh rehearsal` rehearses W1 there
with a keeper key made for the run (synthetic data only; never production).

## What was consolidated

- **smokke-dashboard `personal-pool-cloud-backup.yml`**: pushes are checked on `main` only, so a pull request's commit
  is checked once (its pull_request run), not twice; a test holds this.
- **The Mac's request check** is no longer needed for W1: the cloud route answers requests with no polling at all.
- Unchanged on purpose: the release candidates' workflows (`commercial-pool-alerts*.yml`, already trimmed on
  2026-11-28; the Pool Alerts monitor's six-hourly schedule, about 120 minutes a month, starts only when C is released
  and is part of that approved candidate); `main`'s `phase10-schedule-sync.yml`, whose twice-daily schedule runs no job
  until Phase 10 is activated (0 minutes; optional: *Disable workflow* in Actions until then); the public Personal
  repository's monitors (free: public repositories use no minutes).

## Providers considered

| Provider | Free execution | Why not the primary |
| --- | --- | --- |
| **GitHub Actions** (chosen) | private repositories: the account's included minutes; stops at a $0 budget | already holds the code, issues and secrets; no copy of private code elsewhere |
| **GitHub Codespaces** (chosen for G2) | 120 core-hours, 15 GB-month | interactive desktop for the sign-ins |
| Azure DevOps Pipelines | Microsoft-hosted agents for private projects need the free grant, which (docs read 2026-11-28) needs an Azure subscription with billing set up | a billing relationship, and a second home for private code and secrets |
| GitLab CI | 400 compute minutes a month per top-level group; shared runners need card verification | a card on file, and a mirrored copy of private code |

`cloud-run.mjs` depends on none of these: on any Linux machine with Docker, Node 22, the PostgreSQL 18 client and age it
runs the same way (by hand, a rehearsal only).

## Verified before handing over

- `tests/cloud-operations.test.mjs` (32, in `npm test`): the allowance guard against the report's documented shape;
  the drop's Apps Script itself (`drive-drop.gs`, run in a separate context with Drive stand-ins) with its client:
  storing, the rehearsal subfolder, a retried put, a wrong key, an old or replayed request, a changed body, a foreign
  name, a renamed folder, the trash, Drive's listing delay, the lock taken only after authentication, and the web app's
  redirect; the request rules (owner, re-runs, read again: open and unchanged); the plan, run and answer phases; the
  command line started with every secret, whose tools (git, the PostgreSQL client, gh) are checked to receive none but
  gh's own token; the workflow, form, devcontainer and Codespace script as committed.
- `tests/cloud/cloud-operations.suite.mjs` (opt-in `POOL_PLATFORM_TEST_CLOUD=1`; 5): a simulated GitHub runner with
  the real backup and **Docker drill** (`postgres:18`), the real drop behind a loopback web app, a stand-in GitHub CLI
  and billing report: a rehearsal request passes both shapes and its synthetic package opens with the keeper's key
  alone, and a re-run of the answered request is refused; a production request on HOLD is answered by the plan alone;
  an exhausted allowance stops in the plan; an authorized production request runs the rehearsal and the Drive proof
  first and is then refused at the store check before anything connects (the password file private and destroyed); the
  command line as the workflow calls it, with age, git, docker, tar and the PostgreSQL client wrapped to record their
  environment: none receives a secret.
- An independent review of this code found two medium issues (secrets inherited by child processes; a re-run could
  repeat an answered request) and four low ones (the allowance reserve, requests left unanswered or displaced, trashed
  items in Drive, the drop's lock taken before authentication). All are fixed and covered by the tests above.
- The devcontainer's image and features resolve with the Dev Containers CLI (desktop-lite 1.2.10: noVNC on 6080,
  password `vscode`, `DISPLAY=:1`; docker-in-docker 2.17.0).
