# Final release readiness — 2026-11-28

Scope: the four releases that go out together, each under its own authorization.

| Release | Repository, PR | Release candidate (exact head) |
| --- | --- | --- |
| Personal Pool Alerts | r88510179-collab.github.io #49 (public) | `139d4b25fafdbb4caa56a7459c9b8f6ffbb0e5f8` |
| Commissioner Workspace | commercial-v1-audit-sandbox #24 | `6c76b7a8caddb5bd5074033d07ff5469d0d6cb89` (on the released core, #20 `c6a2c961…`) |
| Commercial Pool Alerts | commercial-v1-audit-sandbox #26 (stacked on #24) | `31f77507d11c651f24cde7e61ea6142d8b1eb99c`, plus this round's commit (tests, documents and the CI trigger only; see 2.1) |
| Maintenance Center | smokke-dashboard #14 | `be49dbec1288144f38eced6c331e18fff4b54b4f` |

**Nothing in production was changed in this round.** No migration, deployment, merge, setting, credential or
notification. Production was only read (listed in 2.5). Staging was only read. No credential was created, rotated or
regenerated, and group sending stayed off everywhere (staging `sending_enabled=false` since 2026-11-27 04:44 UTC).

## 1. Summary

- Every CI job of the three private release candidates passes, run here on the exact heads because GitHub has not started a
  job in the private repositories since 2026-11-27 12:36 UTC (2.6). The cause is billing, not code.
- WebKit passes the same suites as Chromium (three page-contract checks run in Chromium only, by design, and are covered
  over HTTPS). A simulated iPhone run (WebKit with an iPhone's user agent, touch, viewport handling and pixel ratio) passes
  every end-to-end check, including a new check of the iPhone alert card.
- Commercial staging: sign-in by e-mailed code now goes through Resend SMTP; the Android phone signed in, enrolled, received
  and opened a test alert; Neon recorded each step (2.3).
- Three findings change the production plan: GitHub Actions cannot run the release or the monitor until the account's
  billing allows jobs again (3.1); production Neon Auth still uses Neon's shared e-mail sender and allows localhost (3.2);
  the staging sender name is the Personal app's name (3.3).
- Still open: the physical iPhone (push acceptance; deferred as instructed), the ten-code e-mail timing run and the signed-in
  commissioner checks on hosted staging (both need the owner's signed-in session and mailbox), and the production
  authorizations (section 6).

## 2. Evidence recorded this round

### 2.1 CI, run here instead of GitHub (2026-11-28, Node 22.23.5, PostgreSQL 18.7 and 17.12, fresh clusters per job)

Each job was run with its workflow's own commands, on a fresh PostgreSQL cluster as the job's service container would be
(superuser `postgres`, `en_US.UTF-8`, SCRAM over TCP). Commercial at `31f7750`:

| Workflow, job | Result |
| --- | --- |
| Commercial Pool Alerts, `pool-alerts`: build, headers, `npm test` | 469 tests: 458 passed, 11 opt-in skipped (each run in a later step or job) |
| … Pool Alerts SQL fixtures | passed; `schema_sha256=e0bf397ad85815be5fb23a674d743fac410bcd6ff67b0f712216afeac8ddef8a` = the manifest's value after 20261128 |
| … sender unit tests; end to end on PostgreSQL | 30 passed (2 skipped = the end-to-end suites); end to end 2 of 2 |
| … sender bundle, built twice | identical: `dist/alerts.zip` 441,628 bytes, sha256 `2e78d63213f0891b23b713f62ab6a68a7f185dbe9e2a0cb7689228a617127990` (the digest the approval package names) |
| … release rehearsal (`release.spec.mjs`) | 10 scenarios passed |
| Commercial release candidate, `build-and-database` | build, headers, `npm test` as above; e-mail invitation upgrade and retirement passed |
| … `sql-security-fixtures` | every fixture passed; entry capacity under concurrent requests 7 of 7 |
| … `release-rehearsal` (PostgreSQL 18) | core 15 of 15; Commissioner Workspace 35 of 35; migrations, privileges and validation kit 57 of 57 |
| … `release-rehearsal-postgres-17` | core 15 of 15; Commissioner Workspace 35 of 35 |
| … `browser` (Chromium 158, WebKit 26.6) | end to end 134 of 134; page contracts 74 passed, 3 skipped (WebKit, by design: HTTP-only Secure-cookie checks, covered over HTTPS by the end-to-end suite); host login retry (opt-in) 5 of 5 |

Maintenance Center at `be49dbe`, `private-dashboard-regression.yml`, both jobs: syntax checks of 9 scripts; server tests
29 of 29; cloud monitor fallback 32; Playwright 95 passed (1 opt-in live check skipped), on the container's Chromium
because the repository pins Playwright 1.56.1; backup chain 90, restore verification 193, evidence 102, Mac runner hook 45,
legacy login inventory 50, all passed.

This round's commit changes no app file, migration or sender source (the build and the bundle above are unchanged by it):
`tests/e2e/final-results.e2e.test.mjs` (2.2), these documents, and `.github/workflows/commercial-pool-alerts.yml` (3.1).
On this round's commit: the end-to-end suite in Chromium and WebKit 135 of 135 (the 134 above and the new iPhone check),
the simulated iPhone run 65 of 65 (2.2), `npm test` 469 (458 passed, 11 opt-in skipped) and the bundle again
`2e78d632…27990`.

### 2.2 WebKit and the simulated iPhone

- WebKit runs in CI's `browser` job already (`E2E_BROWSERS=chromium,webkit`): 2.1.
- New: `E2E_DEVICE="iPhone 15"` makes every check of the end-to-end suite emulate that device (user agent of iOS 17.5
  Safari, touch input, the page's viewport meta tag, pixel ratio 3) at its own width (375, 390, 430 and 1280 CSS px).
  `E2E_BROWSERS=webkit E2E_DEVICE="iPhone 15"`: **65 of 65** passed on this round's commit (68 of 68 in an earlier run that
  also took the three screenshot-only tests). That covers, as a simulation, most of the released
  runbook's "Checks on a physical iPhone": sign-in by code, claiming an invitation, submitting a pick (and a pick refused
  once the account signed out in another tab), both standings cards without sideways scrolling, sign-out with two tabs,
  a fresh browser for each person, 44 px targets and the Commissioner Workspace on phone widths. Not in it: a participant
  changing an already saved pick, Mail opening the link, Safari's Private tab.
- New WebKit-only check, in every WebKit run: the participant's alert card on a simulated iPhone. In a Safari tab (no Push
  API, as on an iPhone; an init script removes it, though WebKit here has none anyway) it shows exactly the Home Screen
  instructions, offers no button and asks the database only for announcements. In the Home Screen app (standalone display
  and the Push API, given by an init script) it leaves the instructions and asks for the pool's alert settings. Both fit
  393 px with 44 px targets. It fails when the iOS rule is broken either way (checked by breaking `alertSupport` twice in a
  copy of the app).
- What a simulation cannot show: Safari's own engine build and quirks on iOS, the Add to Home Screen flow, the
  notification permission prompt and delivery through Apple's push service. Those stay the physical iPhone check
  (section 4).

### 2.3 Commercial staging, read only (QA project `shy-sea-71585123`, branch `br-frosty-math-bde1lr4y`)

| Time (UTC, 2026-11-28) | Record | Source |
| --- | --- | --- |
| 01:09:45 | a Neon Auth session for a QA account, from an Android browser: the sign-in by e-mailed code over the custom SMTP sender | `neon_auth.session` (no address read out) |
| 01:10:24.5 | the device enrolled, push host `fcm.googleapis.com` | `pool_platform_alerts.devices` |
| 01:10:28.166 | test alert requested | `pool_platform_alerts.tests` |
| 01:10:28.357 | sent: Google's push service answered 201 | same |
| 01:10:28.818 | received: the phone's service worker returned the receipt | same |
| 01:11:12.962 | opened: the notification was tapped | same |

`status().tests7d` reads requested 1, sent 1, failed 0, received 1, opened 1. Group sending is off; the hourly cron runs
end `paused`; no group delivery exists on the branch. The identity pin names the branch's own Auth
(`https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech`). **Android acceptance on staging: passed.**

E-mail provider on the branch (read back): type `standard`, host `smtp.resend.com`, port 465, username `resend`, password
stored (Neon shows it only as redacted), sender `noreply@auth.smokkeventures.com`, sender name "NFL Pool Center". Sign-up
is off. `neon_auth.verification` is empty: no code is outstanding, and the rows of the codes of 2026-11-27 are gone, so
code timings can no longer be read there afterwards.

### 2.4 Production Neon Auth settings, read only

| Setting | Commercial production (`fancy-brook-65396623`, branch `production`) | Neon's production checklist |
| --- | --- | --- |
| E-mail provider | **shared** (`auth@mail.myneon.app`, "Neon Auth") | custom SMTP |
| Allow localhost | **on** | off |
| Application name | not readable with the tools used; Neon's default is the project name, `pool-platform-commercial-dev` | set it |
| Trusted origins | `https://pool-platform-commercial-v1-app.netlify.app` only | the production domain(s) |
| Sign-up | off; e-mail verification required | — |

Source: Neon's [Auth production checklist](https://neon.com/docs/auth/production-checklist) (updated 2026-11-09). The
Personal Pool has no sign-in and is not concerned.

### 2.5 Production databases, read only

Commercial production, 2026-11-28 01:31 UTC: PostgreSQL 18.7; 32 `pool_platform_*` functions and none callable without
sign-in (the released core, what the Workspace's `status.sql` expects before its predeployment); no Commissioner
Workspace table; no Pool Alerts schema; no sender role; the identity pin names production's own Auth
(`https://ep-still-recipe-b5g7680z.neonauth.c-7.us-east-2.aws.neon.tech`).

Commercial production site (Netlify `pool-platform-commercial-v1-app`, read 2026-11-28): the published production deploy is
`6b04a9e3bc6210c2d6488be0` (published 2026-11-23 21:17 UTC, branch `commercial-v1-netlify-adapter`), **locked**, with the
two Auth functions only (no `alerts` function); its recorded `pool-platform` tree `ed361b3319e4aa0e17e24a48c490578bc325b56a`
is exactly `git rev-parse c6a2c961:pool-platform` (the reviewed core). Team login protects non-production deploys only. The Personal production database was not read
in this round (the approval package's read-only check of 2026-11-27 12:50 UTC stands; its release tool checks again before
any change).

### 2.6 GitHub Actions (investigated without starting a run)

- Every failed run in the two private repositories since **2026-11-27 12:36 UTC** is a job GitHub never started: no
  runner (runner id 0), 2 to 4 seconds, no log, and GitHub's annotation on the job: *"The job was not started because
  recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans'
  section in your settings."* In this repository: 17 runs for commits `a72bc7c` to `31f7750`; in smokke-dashboard: 5 runs
  of PR #14. The public Personal repository is not affected.
- What it means: GitHub's checks on PRs #26 and #14 are red without having run (2.1 is their substitute); **no workflow of
  the private repositories can run now**, including the Commercial release workflow (C2, C5 below) and the scheduled
  monitor. No scheduled backup is affected: the Personal backup is a manual gate and the legacy exports are on hold.
- Where the minutes went (this repository, November, all 446 runs): the Expanded Pool Center workflow (112 runs, 434
  run-minutes), Phase 9 CI (53, 204), the release candidate (37, 201; up to five parallel jobs, about 22 billed minutes
  each), and smaller workflows. Each Pool Alerts commit was checked up to three times, because the same commit was pushed
  to two session branches and the PR branch, and both `push` and `pull_request` ran.
- At no cost: the Pool Alerts workflow now runs pushes only on `main`; a PR commit is checked once, by its
  `pull_request` run (about two thirds fewer runs for that workflow). Nothing else was changed.
- Only the owner can see whether a failed payment or the spending limit is the cause, and when the included minutes reset
  (GitHub → Settings → Billing and plans). Raising the limit would cost money and was not done.

## 3. Findings that change the production plan

### 3.1 The release workflow cannot run while GitHub refuses jobs

C2 and C5 were planned as runs of the "Commercial Pool Alerts release" workflow. Until jobs start again there are two ways,
both with the same tool and the same guards (`release.mjs` refuses production `stage` and `activate` unless the checked-out
commit is the approved one with a clean tree, the bundle digest matches, the confirmation is exact and the monitor key is
present):

1. wait until the private repositories' jobs start again, then run the workflow as planned; or
2. run the tool on a trusted computer: `cd pool-platform/alerts-sender && npm ci && npm run bundle`, then
   `node release.mjs stage --target production --approved-commit <sha> --bundle dist/alerts.zip --bundle-sha256 2e78d632…27990 --confirm stage-production --evidence <dir>`
   with `NEON_API_KEY` (scoped to `fancy-brook-65396623`), `POOL_ALERTS_CONTROL_KEY` and `POOL_ALERTS_MONITOR_KEY` in the
   environment for that shell only (`--sql http` where the computer cannot reach PostgreSQL directly). The workflow's
   owner-only and main-only checks do not exist there; the operator is the owner.

The scheduled monitor needs Actions as well. Until it runs, the Maintenance Center's operations page and
`node ops.mjs status` are the way to look.

### 3.2 Production sign-in e-mail is on Neon's shared sender

The Commissioner Workspace release (W7 smoke test) and every commissioner and participant afterwards sign in by e-mailed
code. On 2026-11-27, on staging, five codes asked for in a row through the shared sender went unused: none reached the person
in time to be entered (staging README, "Sign-in emails").
Before the Workspace is published: custom SMTP on the production branch (A1), the application name (A2) and localhost
off (A3). Each is a production change that needs authorization (section 6).

### 3.3 The sender name on the Commercial sender is the Personal app's

"NFL Pool Center" is the Personal Pool's name. `docs/COMMERCIAL_BOUNDARY.md` rules out personal branding and league
branding for the Commercial product, whose pages call it "Pool Platform". Choose the production sender name (and the
application name, A2) before A1; staging may keep its name or follow.

### 3.4 The approval package names an older Commercial head

smokke-dashboard `docs/POOL_ALERTS_RELEASE_APPROVAL.md` (PR #14) names `345ff61` for Commercial. The head is now
`31f7750` (the host-login retry for the alert routes, the identity-pin preflight, test and document changes) plus this
round's commit. The migrations and their fingerprints, and the sender bundle `2e78d632…27990`, are the same.

## 4. Open, and why it is not done here

| Item | Needs | Status |
| --- | --- | --- |
| iPhone push acceptance (Home Screen app; test alert received and opened) and the physical iPhone checks | an iPhone | deferred, as instructed; the simulation (2.2) is done |
| Ten codes, a minute and a half apart, to a Gmail address and to one other provider; every one within 30 s; Resend's dashboard without deferrals or bounces | the QA mailboxes (the connected Gmail is not a staging account) and a signed-in browser on the hosted staging | not done; staging has 4 Gmail accounts and 1 at another provider, so both kinds exist |
| Signed-in commissioner checks on hosted staging (post and withdraw an announcement, the participant sees it; Workspace sections) | the owner's sign-in (code by e-mail, Netlify team login) | not done; the same flows pass in the end-to-end suite in Chromium, WebKit and the simulated iPhone (2.1, 2.2). Recommended instead: the production smoke test W7 and C4 |
| Pool Alerts section 7, steps 3 to 5 (an announcement reaching the phones, preference off, entry removed) | group sending on | not done: group-wide notifications stay off as instructed. They become C6, after C5 |
| `predeploy.sql` rehearsed on a Neon branch of production (Workspace README) | a branch of the production project and its owner connection | not done: a production-project change, under W1 |
| A current encrypted backup of Commercial production and a verified isolated restore (Workspace step 1) | the owner's backup arrangement | not done |

## 5. The guarded production sequence

One order for all four. Each step names its guard; any refusal stops the sequence there with nothing changed by that
step. Personal (P) is independent of Commercial and can run in parallel with A, W and C.

**Phase 0 — owner setup, no production change** (Maintenance Center, Setup and acceptance page, section 02)

- O1. Make GitHub start jobs again in the private repositories, or choose path 2 of 3.1.
- O2. The two keys (control key, monitor key) in your password manager; `POOL_ALERTS_CONTROL_KEY` in Vercel (Production and
  Preview); `POOL_ALERTS_MONITOR_KEY` as a repository secret of commercial-v1-audit-sandbox. Personal environments
  `pool-alerts-production`, `pool-alerts-staging`, `pool-alerts-monitor` (Personal is public: environments are free there).
- O3. Decide the Commercial sender name and application name (3.3).

**Phase 1 — Maintenance Center**

- M1. Merge smokke-dashboard PR #14 (`be49dbe`): Vercel deploys the operations and setup pages. Harmless without the control
  key (every operation needs the derived tokens). Rollback: Vercel → promote the previous deployment.

**Phase 2 — Personal Pool Alerts** (approval package, section 3; unchanged)

- P1. Register the three Pool Alerts workflows on `main` (no app change).
- P2. Production `stage`: approved commit `139d4b25…`, bundle `bf973deb…37be1`, confirm `stage-production`, approve the
  environment. Backup branch first; migrations 006 and 007, each guarded by its catalog fingerprint; group sending off.
- P3. Merge the app (PR #49); close #46 and #48.
- P4. Phone acceptance, Android and iPhone (operations page → Personal → Production).
- P5. `activate` (confirm `activate-production`): group sending on.

**Phase 3 — Commercial production Auth** (Neon Console → Settings → Better Auth, production branch)

- A1. Custom SMTP: the Resend settings of 2.3 with the production sender name. The SMTP credential is typed only into
  Neon; reuse the existing one or make one for production, whichever you prefer (nothing here creates one). Prove it:
  the provider test e-mail, then one sign-in by code on the live site.
- A2. Application name (3.3).
- A3. Allow localhost: off.
  Rollback: each setting back as read in 2.4.

**Phase 4 — Commissioner Workspace** (`ops/release/workspace/README.md`, "Release, in order"; PR #24)

- W1. Approved commit `6c76b7a…`; a current encrypted backup and a verified isolated restore; note the live Netlify deploy
  (`6b04a9e3bc6210c2d6488be0` on 2026-11-28, locked: the one to publish again for a rollback).
  Optional, recommended: `predeploy.sql` rehearsed on a fresh Neon branch of production, then that branch deleted.
- W2. `status.sql` (expect `workspace_installed|false`, `pool_platform_functions|32`, `functions_callable_without_sign_in|0`:
  what 2.5 read).
- W3. `predeploy.sql`: one transaction; refuses a schema that is not the released one, an outstanding original
  invitation, a changed row or an unreviewed privilege; then `status.sql` again.
- W4. Data API: refresh the schema cache; settings unchanged.
- W5. The released frontend still works (sign-in as commissioner and participant).
- W6. Publish the reviewed build from `commercial-v1-netlify-adapter` after its `pool-platform` tree equals the approved one
  (`git rev-parse 6c76b7a:pool-platform` = `756a24b767dbdffa8f1031e8bde5b4fa47454880`), under the deploy lock; keep the
  previous deploy.
- W7. Smoke test on the live site (Workspace README step 7): the commissioner acceptance.
  Rollback: publish the previous deploy; `close-workspace.sql` if a function must go (nothing is dropped).

**Phase 5 — Commercial Pool Alerts** (`docs/POOL_ALERTS.md`, section 4; PR #26)

- C1. Release window: add `COMMERCIAL_PRODUCTION_NEON_API_KEY` (scoped to `fancy-brook-65396623`) and
  `POOL_ALERTS_CONTROL_KEY` as repository secrets (or keep them in the shell of 3.1 path 2).
- C2. `preflight`, then `stage` production: approved commit (the PR #26 head you approve), bundle
  `2e78d63213f0891b23b713f62ab6a68a7f185dbe9e2a0cb7689228a617127990`, confirm `stage-production`. Refuses without the
  Workspace (W3), with an identity pin that is not production's own Auth (2.5: it is), or with any catalog but the reviewed
  one; backup branch first; group sending stays off.
- C3. App: Netlify Functions variable `POOL_PLATFORM_ALERTS_SENDER_URL` = the sender origin `stage` prints, then the PR #26
  build through W6's procedure and lock, its `pool-platform` tree equal to the approved commit's (`31f7750`:
  `5a9596f1767871f5057f800aea98c91595482135`; this round's commit has its own tree, with the same built files).
- C4. Phone acceptance on production: *Send a test alert to this device* on the Android phone and the iPhone (Home Screen
  app), app closed, tap it; `status` shows `tests7d` received and opened for both.
- C5. `activate` with the device attestation naming both phones (confirm `activate-production`): group sending on. Then
  delete the two release-window secrets and revoke that Neon key.
- C6. Section 7, steps 3 to 6, on production with real announcements, now that group sending is on.
  Rollback at any point: `pause` (immediate), then `rollback --level trigger|sender|database` as needed.

**Phase 6 — close**

- Revoke the organization Neon API key "Claude" (id 3582261) when the sessions no longer need it.
- Remove Commercial staging when acceptance is over (`ops/alerts/staging-app/README.md`, last section).

## 6. Authorizations needed (reply with the ones you grant)

- **M1**: merge smokke-dashboard PR #14.
- **P1–P3**, then **P5** after your phone acceptance: as in the approval package.
- **A1–A3**: production Neon Auth e-mail provider, application name, localhost off.
- **W1–W7**: the Commissioner Workspace release at `6c76b7a…` (including the optional production-branch rehearsal).
- **C2–C3** after W7, then **C5** after your phone acceptance: Commercial Pool Alerts at the approved PR #26 head.
- Fast-forwarding PR #26's branch to this round's commit, if you want the approved commit to carry this record (same
  migrations, app files and sender bundle as `31f7750`).
