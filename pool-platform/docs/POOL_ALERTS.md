# Pool Alerts (Commercial) — owner's manual

*Opt-in phone and computer notifications for the members of a pool: a week opened, everyone's picks became visible
after the deadline, results were posted or corrected, the commissioner posted an announcement.*

**Status:** release candidate (PR #26 branch `ccr-cddcecdc-tuktqe`, head `31f7750`; continued on `ccr-29b30b2b-af8097`),
stacked on the Commissioner Workspace branch (`feat/workspace-integration-20261124`). Nothing here is deployed to production.
Every step marked **[APPROVAL]** changes production and needs your explicit release authorization. The Workspace release
(PR #24) and its own deployment lock come first; nothing here bypasses them. Staging acceptance on Android passed on
2026-11-28; the iPhone is the one phone check left. Readiness, evidence and the production order for all four releases
(Personal, Commissioner Workspace, Commercial, Maintenance Center): `ops/release/FINAL-RELEASE-READINESS-20261128.md`.

## 1. What people see

- **Participants** (participant page, after signing in and opening a pool): a *Pool alerts and announcements* card.
  *Turn on alerts on this device* asks the browser for permission and enrolls the device for the signed-in account; four
  checkboxes choose what this pool sends them; *Send a test alert to this device* sends a real push to this device only
  (it works while group sending is paused); *Ask for a device check* lists this device for the owner's phone acceptance
  for 24 hours and shows its code (for example `7BBP-SBWX`; section 7); *Turn off alerts on this device* removes it. The
  pool's announcements are listed there (title, message, time).
- **Signing out** turns alerts off on that browser for that account first (device removed, push subscription
  cancelled), so whoever uses the browser next never sees that account's pools on the lock screen. If someone else
  then signs in on a browser that another account enrolled, the page stops the other account's alerts there; it never
  enrolls anyone without their tap.
- **Commissioners** (commissioner page, any pool they run): an *Announcements* card to post (title up to 80
  characters, message up to 1,000) and withdraw. Staff without the commissioner role (assistant, scorekeeper, viewer)
  see the announcements but cannot post.
- **The notification** shows only the kind, the week and the pool's name, for example "Week 14 is open for picks —
  Alpha Pickem" or "New announcement — Alpha Pickem". Never a pick, an entry, a person's name, a score or the text of an
  announcement. Tapping it opens that pool's participant page. A test alert reads "Pool Alerts test" and names nothing.
  Notifications use the app icon (`app-icon-192.png`) and a monochrome status-bar badge on Android; the Home Screen app
  uses `apple-touch-icon.png` and the manifest icons (192, 512, maskable 512), drawn by `scripts/render-alert-icons.mjs`.
- **iPhone/iPad:** alerts work only in the Home Screen app (iOS/iPadOS 16.4+); the card explains this in a Safari tab.

## 2. How it works

| Piece | What it does |
| --- | --- |
| Capture (`migrations/20261127_pool_alerts.sql`) | Triggers record *week opened* (draft → open) and *results* (each attested revision) in the private `pool_platform_alerts` schema, in the same transaction. A failing capture only logs a warning; it never blocks a week or a result. Posting an announcement records its event directly. |
| Plan (database function) | Each cycle records deadlines that have passed (picks become visible then, never before), then turns new events into one delivery per enrolled device of each **current member** who wants that kind. A newer result revision replaces an older one that has not gone out. The first cycle only records where history ends. |
| Send (Neon Function `alerts-sender/`) | Claims due deliveries. **Just before each one, the database checks again**: the device still belongs to that member, the member still belongs to the pool and still wants this kind, the announcement was not withdrawn, the alert is under 24 hours old. Then it signs (VAPID) and encrypts (RFC 8291) the push and records the push service's answer; retries temporary failures (30 s → 1 h, 5 tries); expires devices the push service says are gone. |
| Immediate | Right after a commissioner posts an announcement, opens a week or records results, the page asks for a cycle now through the same-origin route `POST /api/alerts/dispatch` (Netlify function `alerts`, `server/alerts-proxy-core.mjs`), signed with the Data API token the page already holds. The sender checks the token and that the account runs a pool; requests arriving during a running cycle share it. If the route fails, nothing is lost: the schedule sends it. |
| Schedule | A Neon Function Trigger runs the cycle (recommended every 30 minutes) and is the recovery path for anything the immediate request missed; picks becoming visible at a deadline are always found by it. The owner can run one immediately (`ops.mjs notify`). |
| Test alert | `POST /api/alerts/test` → sender `/v1/test`: the database hands out exactly one test for the signed-in account's own active device at that push address (one a minute per device, ten a day per account), the sender pushes `{v, kind:'test', ack}` and answers with what the push service said. |
| Receipt | The service worker sends the test's one-time `ack` value back to `POST /api/alerts/ack` when it shows the test and when it is tapped. Only that device could decrypt the value, so a recorded receipt proves delivery to the physical device; *accepted* alone only proves the push service took it. Only the value's SHA-256 is stored. |
| Device checks (owner) | `migrations/20261129_pool_alerts_device_checks.sql`. A member's device asks to be checked (`pool_platform_alerts_request_check`, 24 hours, its platform as its own browser reports it). The owner's sender routes `GET /v1/owner/devices`, `POST /v1/owner/check`, `GET /v1/owner/checks`, `POST /v1/owner/check-confirm` (owner token only; the Personal Pool's routes and fields) send that one device a **test**, a **release** (the results alert of a pool that member belongs to and wants results from), an exact **repeat** of it, or a **correction**; the database builds each payload as the planner does. Each carries a one-time value; the receipt says whether the device had already shown an identical check alert (IndexedDB, by what it names), and the tap is recorded as opened. Works while group sending is paused; never retried. The Maintenance Center runs all four on every enrolled phone and writes a pass/fail report (section 7). |
| Device | The service worker shows the notification and opens the pool on a tap. When the push service renews a subscription (`pushsubscriptionchange`) it subscribes again with the same key, and the next page visit enrolls the new address for the account that turned alerts on. |

Who is a member right now: tenant staff (owner, commissioner, co-commissioner), anyone with a pool role from the
Commissioner Workspace, or the owner of an active or eliminated entry in a season being set up or played; the pool and
tenant must be active and the account not banned. Removing an entry, revoking a role, archiving a pool or banning an
account stops alerts from the next device contact on, including alerts already planned.

A browser belongs to the account that last enrolled it: when someone else signs in on the same browser and turns
alerts on, the previous account's pending alerts are cancelled and nothing more reaches that browser for them.

## 3. Security and privacy

- Tables live in the private `pool_platform_alerts` schema: no browser role can read it, and its tables are not in
  the Data API. Browsers use only the nine `pool_platform_alerts_*` RPCs (eight, plus the device-check request of 20261129); each raises `auth_required` before anything
  else (the `PlatformClient` retry rule), checks membership on the server, and answers *pool not found* alike for a
  pool that does not exist and one the caller does not belong to (no tenant leakage). Announcement refusals use their
  own code, `announcement_not_allowed`, never `commissioner_required` (which the pages treat as a lost workspace role).
- The sender connects as `pool_platform_alerts_sender`: no privilege on any table, only EXECUTE on its own functions
  (eleven, three for test alerts, six for device checks); it cannot read pools, entries, submissions, picks or announcement text. A sealed-picks check proves no
  alerts function even names submissions or picks. The sender refuses to work unless the database says it is the
  configured environment and holds the configured VAPID public key.
- Stored per device: push address and keys, the account id, timestamps. Per member and pool: four on/off choices.
  Push payloads carry `{v, kind, pool slug, pool name (40 characters), season, week, result revision}` only, end-to-end
  encrypted to the device.
- Abuse limits: at most 8 active devices per account, 12 announcements per pool per day, push-service hosts only
  (Google, Mozilla, Apple, Microsoft), plain-text announcements without control or direction-override characters.

### The same-origin route `/api/alerts`

The pages keep their strict `connect-src 'self'` policy and never contact the sender's host. `netlify/functions/alerts.mjs`
serves `/api/alerts/dispatch`, `/api/alerts/test` and `/api/alerts/ack` and forwards each to one fixed path of the one
sender named by the server-only variable `POOL_PLATFORM_ALERTS_SENDER_URL` (a Neon Function origin; anything else turns the
routes off). Exact Host and Origin, same-origin fetch metadata, JSON bodies of a fixed shape rebuilt before forwarding, only
a JWT-shaped bearer forwarded (never a cookie), fixed answer fields, the Auth proxy's security headers, no CORS, and logs
without values (`alerts-proxy-core.test.mjs`). Netlify's Free plan allows two code-based rate-limit rules per project and
the two Auth functions hold them, so this function adds none: each instance limits itself (60 dispatch, 30 test, 120
receipt requests a minute), and the sender and database keep their own limits. A paid plan is not needed.

#### Behind a host's own login (the hosted staging app)

A site that its host protects with a login of its own, as Netlify's team login protects the hosted staging app, answers a
request that carries **no cookie** with the host's login page (`401`, HTML) and never reaches the function. The pages and the
worker ask the alert routes without cookies, so there the test alert, the immediate delivery and the receipt could not work: the
first test alert attempted on the hosted app (2026-11-27, 19:55 UTC) shows in Netlify's request log as three `POST /api/alerts/test`
answered 401 at the edge with no function invocation, and the page words a 401 as "Your sign-in could not be confirmed. Sign in
again, then test." The page (`platform-client.js` `alerts()`) and the worker (`service-worker.js` `receipt()`) now send
the **identical request once more, with the site's cookies, only when the answer is a 401 that is not JSON**. The route's own
answers are always JSON, whatever the status, so on a site without such a login (the production site: team login protects its
non-production deploys only) the first request is the only one and nothing changes. The function still reads and forwards no
cookie. Pinned by `tests/pool-alerts-route.test.mjs` (the page; before it nothing exercised `alerts()` itself) and
`tests/pool-alerts-device.test.mjs` (the worker), each with the retry's limits (once, never on a JSON answer, never after the
sign-in ended), and in real Chromium against a stand-in for the host's login by `tests/host-login-browser.test.mjs` (opt-in): what
the server sees is no cookie first, then one identical request with the cookie, never a third, and a single request where there
is no host login. On iPhone the Home Screen app keeps its own cookies, so the team login is asked once more inside it.

## 4. Deployment (owner-approved, in this order)

### Automated release (recommended): GitHub Actions → **Commercial Pool Alerts release**

`alerts-sender/release.mjs` (workflow `.github/workflows/commercial-pool-alerts-release.yml`) performs steps 2–9 below,
checks each one and writes a scrubbed evidence report (workflow artifact, 90 days). Choose the operation and target and
type the confirmation `<operation>-<target>`. Only you can run it (the job refuses any other actor), production only from
`main`, and only while you have added the production credentials for the release window (below).

| Operation | What it does |
| --- | --- |
| `preflight`, `status`, `verify` | Neon identity (project, branch, endpoint, `neondb`, `neondb_owner`), **the Commissioner Workspace prerequisite**, **the identity pin: the database trusts tokens of this branch's own Neon Auth** (a Neon branch copies its parent's, so a new QA branch fails this until the owner corrects it; see "The identity pin" below), catalog state against `alerts-sender/release-manifest.json`, sender health, trigger, compute used; read-only |
| `backup` | branch `backup-before-pool-alerts-YYYYMMDD-<commit>` of production (reused if it exists) |
| `stage` | refuses without the Commissioner Workspace (PR #24), or while the identity pin names another Neon Auth; backup; the manifest's pending migrations (20261127, 20261128, 20261129), each with a fingerprint guard **inside its own transaction**, before and after (it commits only as the reviewed catalog in a reviewed backup permission mode, otherwise nothing; see "Release manifest" below); environment and VAPID public key; a sender password generated by Neon (a role created by the migration first gets a random password, which Neon's reset then replaces); owner/status tokens derived from the control key and the monitor token from the separate monitor key (production refuses to stage without it); the exact reviewed bundle; health, status and owner token four times in a row, and the monitor token reading status but refused on owner routes; the baseline cycle; the trigger. Group sending stays off. Safe to run again |
| `upgrade` | **staging only** (confirm `upgrade-staging`, the reviewed bundle digest): the manifest's pending migrations exactly as `stage` applies them, then a code-only deployment of the bundle that sends only `POOL_ALERTS_VERSION`, so Neon keeps every other variable of the function (your token digests from `adopt-tokens`, the VAPID pair, the database address). It checks that the variable names are unchanged, that the new version answers health four times in a row, and that group sending and the trigger are as before. It resets no password, installs no token and changes no schedule, origin or sending state. Use it where `stage` would replace your token digests |
| `activate` | needs, from the owner's device checks of the last 48 hours (`/v1/owner/checks`), **one Android phone over Google's push service and one iPhone over Apple's push service, each of which passed every scenario in one run: test, release, repeat (recognized by the phone as a repeat) and correction**, the four checks sent within 60 minutes of one another, each accepted by the push service, reported shown and opened by that phone, and passed by the owner (`release-lib.mjs deviceEvidence`). A phone that passed only some scenarios, halves of two runs, two phones that each passed part, an honest computer, or a phone reporting the other platform's push service never count. A desktop browser that claims to be a phone cannot be told apart by any server (a Mac's Safari uses Apple's push service): your statement excludes it, the Maintenance Center's "I am holding this phone" for each phone and, for production, `device_attestation`; members' own test alerts are reported beside it but no longer suffice. Production also needs `device_attestation` naming the phones. Then group sending on. (`--accept-without-device-evidence "<reason>"`, from the approved release, remains a local-only override that the workflow does not offer.) |
| `pause`, `resume`, `rollback --level pause\|trigger\|sender\|database` | as for the Personal Pool; the database level removes 20261129, 20261128 then 20261127, each guarded by the catalog it must restore, as Neon's owner role (not a superuser: the rollback runs no `DROP OWNED`, which that role may not run on PostgreSQL 16+; rehearsed by `release-neon-owner.spec.mjs`). `resume` turns group sending on exactly as `activate` does, so since 2026-11-29 it needs the same phone evidence (and, for production, `device_attestation`): a `resume` right after `stage`, with no phone accepted, would otherwise be an activation (independent review). The Maintenance Center's Resume (typed confirmation on production) is the owner's direct control and is not gated |
| `staging-event` | staging only: opens a synthetic draft week (adding a marked synthetic one if none is left), captured by the trigger, then dispatch |
| `adopt-tokens --owner-sha256 … --status-sha256 … [--monitor-sha256 …]` | staging only: the sender learns the digests of your tokens (the Maintenance Center's Key setup page computes them in your browser; not secrets), so staging connects to your keys |

**While GitHub starts no job in this private repository** (since 2026-11-27 12:36 UTC every job has been refused for the
account's billing: "recent account payments have failed or your spending limit needs to be increased"), this workflow cannot
run. The same tool runs on a trusted computer with the same guards (approved commit checked out with a clean tree, bundle
digest, exact confirmation, monitor key): `cd pool-platform/alerts-sender && npm ci && npm run bundle`, then
`node release.mjs <operation> --target production … --evidence <dir>` with `NEON_API_KEY` (the project-scoped key),
`POOL_ALERTS_CONTROL_KEY` and `POOL_ALERTS_MONITOR_KEY` set in that shell only (`--sql http` without direct PostgreSQL
access). Only the workflow's owner-only and main-only checks are missing there: the operator is you.

It never deploys, unlocks or configures the Netlify site. The app (the alert cards and the Functions variable
`POOL_PLATFORM_ALERTS_SENDER_URL`, which `stage` prints) is published only through the Workspace release's own
publishing procedure and deploy lock (`ops/release/README.md`, `ops/release/workspace/README.md`).

Release manifest (`alerts-sender/release-manifest.json`): catalog fingerprint before `b22df432…`, after 20261127
`777ed003571dafde126b80adc50922f88fea6e48d6b1c7cd45ff152e5ea2ec73`, after 20261128
`e0bf397ad85815be5fb23a674d743fac410bcd6ff67b0f712216afeac8ddef8a`, after 20261129 (device checks)
`9f3e52c199a3fe67f10fd62a40eddae66bbd43a70fc9b031983dd173ac212d38` (`ops/alerts/fingerprint.sql`, independent of the
database collation: identical on CI's en_US.UTF-8 image, locally and on Neon). 20261129 (2026-11-29) changes no existing
object, so its rollback gives back exactly `e0bf397a…`; the sender bundle that serves its routes is
`75b5a9472a83352f87ef93b60b3fa7aa831e06258a7dbf1e20bae09d02bd0184` (built twice, identical; the earlier
`2e78d632…27990` has no device-check routes).

**Roles and permissions (named checks).** `fingerprint.sql` also checks, by name, what surrounds the catalog and reports
each failed check in `policy_findings`: the backup role's shape, settings (also for one database), memberships, what it
owns (a table, a function, a large object: none; a session's temporary objects aside), what it may write or execute
(no SECURITY DEFINER function anywhere), and Neon Auth secrets it could read directly or through a view, columns included
(`backup-*`); the alerts schema's and relations' grants (`alerts-acl-*`); that the alerts schema holds only tables,
sequences and indexes, with no trigger or rule on them (`alerts-unreviewed-objects`), that no view anywhere reads a Pool
Alerts table (`alerts-exposed-through-view`), and that one role owns every Pool Alerts object (`alerts-ownership`); and
that the sender role owns nothing, belongs to no role, can be assumed by nobody but the owner's ADMIN-only membership Neon
gives on creation, may create nothing, has no setting for one database, no privilege on any relation beyond PUBLIC's, may
execute nothing outside its own schema beyond PUBLIC's, and that everything depending on it is exactly what the migrations
grant (`sender-*`, which also foresees what would stop the rollback's `DROP ROLE`). Also: no table inheritance or rule
involving the alerts tables; no view or rule that anyone but its owner may use calling a SECURITY DEFINER function, also
through functions with SQL-standard bodies or other views (`alerts-exposed-through-definer-call`, and for the backup role
`backup-role-*-definer-*`); no default privilege for the alerts schema or the backup role, and no global one of the
database owner beyond PUBLIC and the Data API roles (`alerts-acl-default-privileges`). A finding never changes a digest of a reviewed catalog; it replaces the
fingerprint by `unreviewed-backup-acl` or `unreviewed-role-privileges`. Then `stage`, `upgrade`, `activate`, `resume`,
`staging-event` and `rollback --level database` refuse, naming the findings; `preflight`, `status` and `verify` report them
as a failure and still report the rest; **`pause`, `backup` and `rollback --level pause|trigger|sender` always go ahead**
(with a warning), so a safety operation is never blocked by an unrelated change, nor by a sender that does not answer, an
identity pin or a catalog the owner cannot read (each reported); `rollback --level database` then still pauses, disables the
trigger and switches the deployment off before refusing the catalog itself. The checks see roles, grants and catalog
objects; they cannot judge code (a new function's body), which only review can.

**Backup permission modes.** Each fingerprint is taken after `fingerprint.sql`'s backup policy: the same value whether the
backup role `pool_platform_backup` (`ops/backup/backup-role.sql`) holds no grant in `pool_platform_alerts` (mode `none`, the
state before the role update) or exactly the complete reviewed set: owner-issued, non-grantable SELECT on every alerts
table and sequence with schema USAGE (mode `complete`). Anything partial or extra (another grantor, a grant option, a write
privilege, a column, PUBLIC or default privilege, a membership) gives `unreviewed-backup-acl` and every changing operation
refuses. A migration that runs in mode `complete` grants the reviewed SELECT on the objects it creates in the same guarded
transaction (`release-lib.mjs BACKUP_GRANT_TRANSITIONS`: 20261128 `tests` and its sequence; 20261129 `check_requests`,
`checks` and `checks_id_seq`), so a restage after a partial rollback keeps backups complete. Each rollback removes only its
own objects, and with them their grants. Staging and production still hold 20261128 at most until the owner
approves this addition (`stage` applies only what is pending). After it is applied, refresh the Data API's schema cache
(`ops/release/README.md`, step 4) so browsers can call `pool_platform_alerts_request_check`. Production reads `b22df432…` today and has
no Commissioner Workspace yet (read-only check, 2026-11-27): `stage` refuses until PR #24 is released.

#### Release credentials (GitHub plan: no paid feature needed)

This repository is private. GitHub offers environments for private repositories only on paid plans (Pro/Team), and
required reviewers there only on Enterprise, so the release is protected without them, at no cost:

- **Owner only**: the workflow runs only for the repository owner (you are its only collaborator); production only from
  `main`; every change needs its exact confirmation, production stage/activate the reviewed commit and bundle digest.
- **No production credential at rest**: add these repository secrets (Settings → Secrets and variables → Actions) when
  you start a release window, and delete them when it ends (after `activate`, or after a rollback). Without them nothing
  can change production from GitHub, whatever any workflow on any branch tries.
  - `COMMERCIAL_PRODUCTION_NEON_API_KEY`: a Neon API key **scoped to project `fancy-brook-65396623` only** (Neon Console
    → Organization settings → API keys → create, project-scoped). Revoke it in Neon when the window ends.
  - `POOL_ALERTS_CONTROL_KEY`: your control key (password manager).
- **Kept**: `POOL_ALERTS_MONITOR_KEY` (the scheduled monitor's own key: its token reads the status report and asks for
  the scheduled cycle, nothing else) and, optionally, `COMMERCIAL_STAGING_NEON_API_KEY`, a key scoped to the QA project
  `shy-sea-71585123` only, so a staging run can never reach production. A staging run never receives the production key.

The Maintenance Center (Vercel → smokke-dashboard, server-only `POOL_ALERTS_CONTROL_KEY`, the same control key as the
Personal Pool's; tokens differ per app and environment) already knows both Commercial sender addresses (production
`https://br-hidden-darkness-b55g0j83-poolalerts.compute.c-7.us-east-2.aws.neon.tech`, shown as not deployed until the
release, and staging); pausing or resuming from there needs no GitHub secret.

#### Monitor

`.github/workflows/commercial-pool-alerts-monitor.yml` (every six hours from `main`; about 120 of the account's included
Actions minutes a month; it cannot run while GitHub refuses this repository's jobs, see above: look with the Maintenance
Center or `node ops.mjs status` meanwhile) checks both Commercial senders with the monitor key only, recovers waiting events or overdue
deliveries with one dispatch, and keeps one issue "Pool Alerts needs attention" in this private repository for
production problems (opened once, updated when the problems change, closed on recovery; staging problems only in the run
summary). Codes: `health-unavailable`/`status-unavailable` (sender or database down), `monitor-token-refused` (stage
again with the current keys; staging: `adopt-tokens` with the monitor digest), `environment-changed`, `last-run-failed`,
`scheduled-run-missed`, `publications-waiting`/`deliveries-delayed` (still waiting after its dispatch), `push-key-refused`
and `many-subscriptions-expired` (VAPID, section 5).

#### The identity pin (new QA branches)

A signed-in call reaches the database only when `pool_platform_current_user_id()` finds the `iss` **and** `aud` claims of the
caller's Neon Auth token equal to the one origin in `pool_platform_private.auth_issuer`. Neon sets both claims to the origin of
the branch's own Auth URL (`https://<host>`, no path), and **a branch copies its parent's row**: a new QA branch trusts its
*parent's* Auth. Sign-in, the token signature and CORS are all fine; every RPC answers `auth_required` (this stopped the first
phone sign-in on the hosted staging app, 2026-11-27).

`release.mjs` now compares the row with the Auth the branch really has, from Neon's own record of it
(`GET /projects/{project}/branches/{branch}/auth`) and from the release target's `NEON_AUTH_URL`, and only reads:

| Result | When | Effect |
| --- | --- | --- |
| ok | the row, Neon's record and the target all name the same origin | none |
| **fail** | the row names another origin, is empty or cannot be read, Neon Auth is not enabled on the branch, or the target names another branch's Auth | `stage`, `upgrade`, `activate`, `resume` and `staging-event` stop before they change anything; `preflight` and `verify` fail and still report the rest. The evidence holds the exact statement for a stale row: `UPDATE pool_platform_private.auth_issuer SET issuer = '<own origin>' WHERE singleton AND issuer = '<stale origin>'` |
| warn | Neon's record cannot be read (the target's URL then stands in), or the baseline table is not installed yet | reported only |
| warn | any failure above, for `status`, `backup`, `pause`, `rollback`, `adopt-tokens` | a safety operation is never blocked by it |

The tool never writes the row. For staging the owner runs the printed statement as `neondb_owner` on that branch and runs
`preflight` again. For production it is changed only with the owner's approval and after the issuer claim of a real token was
checked (`tests/e2e/signed-in-acceptance-core.mjs`, `runIssuerCheck`). `release.test.mjs` and the rehearsal (`release.spec.mjs`,
a database whose row names the parent's Auth) cover each case.

### Staging (isolated, created 2026-11-27)

| Item | Value |
| --- | --- |
| Neon | QA project `commercial-v1-clean-auth-staging-20261102` (`shy-sea-71585123`), branch `qa/pool-alerts-pr26-20261127` (`br-frosty-math-bde1lr4y`), a child of `qa/pr24-785f7a7-rehearsal` (the Commissioner Workspace rehearsal): synthetic pools and the owner's own QA accounts only; its parent keeps the state before this release |
| Endpoint / Auth | `ep-polished-dawn-bdd4qwyw`; Neon Auth `https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth` (branched with the database; trusted origins copied from the parent) |
| Sender | `https://br-frosty-math-bde1lr4y-poolalerts.compute.c-8.us-east-2.aws.neon.tech` (`POOL_ALERTS_ENV=staging`, its own VAPID pair, the owner's token digests installed with `adopt-tokens` on 2026-11-27), trigger `pool-alerts` `13 * * * *` (hourly, to spare the QA project's compute) |
| Catalog | 20261127, 20261128 and, since 2026-11-29 (`upgrade`), 20261129 at `9f3e52c1…` on real Neon, environment `staging`, group sending paused |
| Sender release | bundle `75b5a947…0184` (version `0917ec8`), deployed by `upgrade` on 2026-11-29 19:28 UTC: only `POOL_ALERTS_VERSION` was sent, so the owner's token digests, the VAPID pair and the 14 variable names are as before; Data API schema cache refreshed with its settings unchanged |

Verified there (2026-11-27, `release.mjs` against real Neon): preflight; stage (both guarded migrations at the exact
fingerprint, Neon-generated sender password after Neon refused the reset for the new passwordless role, which this run
found and fixed, exact bundle `a834d686…`, health/status/owner token, baseline, trigger); verify; resume, a synthetic week
opened (`staging-event`): captured by the trigger, planned for a member of that pool and pushed, signed and encrypted, to
Google's push service, which answered 410 for the fabricated token, so the device expired as designed; pause. The
synthetic device was removed afterwards.

Hosted staging app (approved 2026-11-27, `ops/alerts/staging-app/README.md`): the reviewed app with the alert cards at
https://pool-platform-alerts-stage-20261127.netlify.app, a dedicated Netlify site behind Netlify team login, on this
staging branch (Data API, Neon Auth, staging sender; synthetic pools only, default `c99-synthetic-alpha-pickem`). Phone
acceptance runs there with the device checks (section 7; the app was republished from `0917ec8` on 2026-11-29, Netlify
deploy `6b0c7e57c0667b6c38afd702`, the earlier `6b0a0a860fc2e24d76eb6cac` kept to publish again); `activate` on production
needs production's own device checks. Not verified yet: a real phone. The first phone sign-in (2026-11-27) found every signed-in
call refused (`auth_required`): the branch's identity pin `pool_platform_private.auth_issuer` was the parent branch's,
copied when the branch was made. It now names this branch's own Neon Auth origin, and `preflight` (and `stage`, `verify`,
`activate`) check it from now on (below; `ops/alerts/staging-app/README.md`, "Before a phone test"). To operate staging with your own keys, run `adopt-tokens`
with the digests the Maintenance Center's Key setup page shows, or `stage` on staging once (that also gives the sender role
a new password: not needed now, since your digests are installed).

**2026-11-28: sign-in e-mail and Android acceptance on staging.** The branch's Neon Auth sends its codes through custom SMTP
(Resend, `smtp.resend.com:465`, sender `noreply@auth.smokkeventures.com`); you verified the domain's four DNS records, a
test e-mail and a sign-in. Then, on an Android phone (UTC): session by e-mailed code 01:09:45; device enrolled 01:10:24.5
(`fcm.googleapis.com`); test alert requested 01:10:28.166, accepted by Google (201) 01:10:28.357, received by the phone's
service worker 01:10:28.818, opened 01:11:12.962 (`pool_platform_alerts.tests`; `status().tests7d` 1/1/0/1/1). Group
sending stayed off. Not done yet on staging: the iPhone, and the ten-code e-mail timing run (staging README).

Remove staging when no longer needed: the staging site (README above), then branch `qa/pool-alerts-pr26-20261127` in the
QA project.

### By hand (reference and fallback)

Values you need: the Commercial Neon project and branch, its Neon Auth base URL, the app's site origin(s).

1. Preconditions: the Commissioner Workspace release (migrations through
   `20261126_commissioner_workspace_capacity_and_staff_consent.sql`) is live. The migration refuses otherwise.
2. **[APPROVAL]** Neon Console → Commercial project → create a backup branch.
3. **[APPROVAL: production migration]** SQL Editor, role `neondb_owner`: run `migrations/20261127_pool_alerts.sql`, then
   `migrations/20261128_pool_alerts_device_tests.sql` (test alerts and receipts). Then run `ops/alerts/fingerprint.sql`:
   `schema_sha256` must equal the value in the release evidence for the approved commit.
4. On a trusted computer: `cd pool-platform/alerts-sender && npm ci && node ops.mjs keys` → save everything in your
   password manager.
5. **[APPROVAL]** SQL Editor (role `neondb_owner`):
   ```sql
   UPDATE pool_platform_alerts.settings SET environment = 'production', vapid_public_key = '<VAPID_PUBLIC_KEY>';
   ALTER ROLE pool_platform_alerts_sender LOGIN PASSWORD '<senderPassword>';
   ```
6. `npm run bundle` (prints the SHA-256 of `dist/alerts.zip`; it must match the CI summary for the reviewed commit).
7. **[APPROVAL]** Deploy the function (Neon API; keep the environment in a `chmod 600` file and delete it after):
   ```sh
   curl -sS -X POST "https://console.neon.tech/api/v2/projects/<project>/branches/<branch>/functions/poolalerts/deployments" \
     -H "Authorization: Bearer $NEON_API_KEY" -F "zip=@dist/alerts.zip" -F "runtime=nodejs24" -F "environment=<env.json"
   ```
   `env.json`: `POOL_ALERTS_ENV` `production`; `POOL_ALERTS_DATABASE_URL`
   `postgresql://pool_platform_alerts_sender:<senderPassword>@<direct endpoint host>/neondb?sslmode=require`;
   `NEON_AUTH_URL` (the branch's Neon Auth base URL); `APP_ORIGINS` (the site origin(s)); `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` or `https:` contact); `OWNER_TOKEN_SHA256`, `STATUS_TOKEN_SHA256`;
   `POOL_ALERTS_SENDING` `enabled`; `POOL_ALERTS_VERSION` (the commit). If the function is in the same project as the
   database, also set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to `unused` so the function does not receive the
   owner connection Neon injects. Deployments merge variables: to remove one later, send it with an empty value.
8. `POOL_ALERTS_URL=<function URL> node ops.mjs health`, then `POOL_ALERTS_OWNER_TOKEN=… node ops.mjs notify` (the
   first cycle records the baseline; nothing historical is announced).
9. **[APPROVAL]** Neon Console → Functions → `poolalerts` → Manage Triggers: path `/v1/cron`, schedule
   `13,43 * * * *` (every 30 minutes).
10. **[APPROVAL: app release]** Netlify site → Environment variables (Functions scope): `POOL_PLATFORM_ALERTS_SENDER_URL` =
    the function's origin (no path). Then deploy the app build that contains the cards (`npm run build`), through the
    Workspace release's own publishing and deploy-lock procedure (`ops/release/README.md`).
11. Phone acceptance (section 7) with sending still off, then `node ops.mjs resume`.

## 5. Everyday operations (no AI needed)

| I want to… | Do this |
| --- | --- |
| Check it is up | `node ops.mjs health` |
| See what happened | `node ops.mjs status`: devices, deliveries in the last 7 days by state, problems, recent runs |
| Send what is waiting now | `node ops.mjs notify` |
| Stop all alerts now | `node ops.mjs pause` (immediate; planning continues, nothing is sent until `resume`; older than 24 h is never sent late) |
| Re-send what failed | `node ops.mjs retry-failed` |
| Stop the schedule | Neon Console → Functions → `poolalerts` → Manage Triggers → disable |
| Test my phone | Participant page → Pool alerts card → *Send a test alert to this device* (works while sending is paused) |
| Accept a phone (test, release, repeat, correction) | Participant page → Pool alerts card → *Ask for a device check* (an account that belongs to a pool; the owner's list shows at most 3 devices per account and 50 in all), then Maintenance Center → Pool Alerts → Commercial → **Run acceptance** (section 7) |
| Rotate the VAPID keys (only if the private key leaked) | `node ops.mjs keys`; in one window: `UPDATE pool_platform_alerts.settings SET vapid_public_key = '<new public>'` (role `neondb_owner`) and a config-only redeploy with the new `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`. Existing subscriptions stop working; each member taps *Turn on alerts* once (the card replaces a subscription made with another key). The release workflow generated the first pair; it lives only in the function's environment and is never replaced by a later stage |
| Remove the test-alert follow-up only | Backup branch, then `ops/alerts/rollback-20261128-pool-alerts-device-tests.sql` (restores the 20261127 definitions exactly) |
| Remove Pool Alerts | Backup branch, then `ops/alerts/rollback-20261127-pool-alerts.sql` as `neondb_owner` (pools, picks and results untouched; also removes the follow-up) |

`status` also reports, for the Maintenance Center: `lastOkRunAt`, `lastCronRunAt`, `eventsWaiting` (recorded but not yet
planned), `latestEvent` (kind and time), `latency7d` (seconds from event to push-service acceptance: median and max),
`expiredDevices7d` and `tests7d` (requested, sent, failed, received, opened).

Problem codes in `status`: `gone-404/410` the device unsubscribed (removed) · `auth-401/403` a push service refused the
VAPID key (check the function's keys) · `rejected-4xx` the push service refused that message · `server-5xx`, `network`,
`rate-limited` temporary, retried · `not-a-member`, `preference-off`, `device-changed`, `withdrawn`, `superseded`
closed before sending, by design · `too-old` older than 24 hours, never sent late.

## 6. Costs

No new paid service. The function runs on Neon Functions (free allowance); push services are free. Each scheduled
cycle can wake the database compute for about 5 minutes: every 30 minutes ≈ 30 CU-hours a month at 0.25 CU, hourly
≈ 15. On the Free plan (100 CU-hours per project) choose hourly if the app's own use is already high. **Do not schedule
more often than every 30 minutes without checking the plan.**

## 7. Phone acceptance (record date, device, OS and browser)

**Automatic (2026-11-29, needs 20261129 and the bundle above):** the Maintenance Center runs the same acceptance for both
apps (smokke-dashboard `docs/POOL_ALERTS_ACCEPTANCE.md`; procedure and evaluation in
`ops/release/PHONE-ACCEPTANCE-AUTOMATION.md`). On each phone, once: sign in, open a pool, *Turn on alerts on this device*
→ Allow, *Ask for a device check* (iPhone: in the Home Screen app). In the Maintenance Center: Pool Alerts → Commercial →
enroll each phone by the code it shows, then **Run acceptance**: it sends test, release, repeat and correction to every
enrolled phone, waits for each receipt, asks you to tap each notification, records the verdict and writes a pass/fail
report (JSON and Markdown). A platform passes only on a phone you enrolled, over its own push service (Android: Google,
iPhone: Apple), with each check accepted, received, opened, and the repeat recognized as a repeat. Simulated runs are
reported apart and never count. Group sending stays paused throughout. Its report is what `activate` reads (section 4).

Group sending stays paused (`ops.mjs pause` is the state after deployment) until these pass; test alerts work anyway.
*Accepted* means the push service took the alert; a *received* receipt means the phone's service worker showed it;
*opened* means it was tapped. Tapping a check notification is your confirmation that the phone showed it; if it reads
wrong, do not tap it (the check then fails).

Before the first phone test: signing in needs the one-time code Neon Auth e-mails. Its shared sender is for development
only and was too slow or too rate-limited on 2026-11-27. Staging uses custom SMTP since 2026-11-28 (`ops/alerts/staging-app/README.md`,
"Sign-in emails"); **production still uses the shared sender** (read 2026-11-28) and needs its own custom SMTP before launch
(readiness record, A1). On the hosted staging app pass Netlify's team login in the browser or Home Screen app that runs the page.

Steps 3 to 5 need group sending on. Group-wide notifications stay off until you authorize `activate`, so on production they
follow it (readiness record, C6); on staging they need your explicit go-ahead for `resume`.

0. On each phone: *Send a test alert to this device*, swipe the app away, wait for "Pool Alerts test", tap it. The card
   says the test was received; `ops.mjs status` shows `tests7d` received and opened. Staging: ☑ Android (2026-11-28, above)
   ☐ iPhone. Production: ☐ Android ☐ iPhone
1. Android Chrome: sign in on the participant page, open a pool, *Turn on alerts on this device* → Allow. ☐
2. iPhone: Safari → Share → Add to Home Screen; open from the icon; sign in; turn alerts on. ☐
3. Commissioner posts an announcement; within one cycle both phones show "New announcement — <pool>"; the lock screen
   shows nothing else; a tap opens the pool and the announcement is listed. ☐
4. Uncheck "My commissioner posts an announcement" on one phone; the next announcement does not reach it. ☐
5. Remove that participant's entry (Workspace); the next alert does not reach their phone. ☐
6. A second account signs in on the same browser: the first account's alerts stop there (also when the first account
   simply signed out). ☐

## 8. Tests

| Suite | Where | Runs |
| --- | --- | --- |
| SQL: privileges, `auth_required` first, enrollment, membership, announcements, planning, recheck at send, revocation, shared browser, banned accounts, sealed picks, payload, rollback | `tests/fixtures/pool-alerts-db-fixture.sql`, `tests/fixtures/run-pool-alerts-fixtures.sh` | CI (PostgreSQL 18) |
| Sender: configuration guards, push policy, VAPID/aes128gcm request, JWT, HTTP surface, environment guard, cycle, owner tool | `alerts-sender/sender.test.mjs` | CI |
| End to end on PostgreSQL with the real sender role | `alerts-sender/integration.test.mjs` | CI (opt-in locally) |
| Cards and service worker | `tests/pool-alerts-core.test.mjs` | `npm test` |
| Test alerts, receipts, renewal, shared browsers, sign-out, immediate alerts | `tests/pool-alerts-device.test.mjs` | `npm test` |
| Same-origin route `/api/alerts` | `alerts-proxy-core.test.mjs` | `npm test` |
| The page's alert requests and the retry behind a host login (the page's `alerts()` with a stubbed `fetch`) | `tests/pool-alerts-route.test.mjs` | `npm test` |
| A site behind a host login, in real Chromium: no cookie first, one identical retry with cookies after the host's login page, none on a site without one; page and service worker | `tests/host-login-browser.test.mjs` with `POOL_PLATFORM_TEST_BROWSER=1` | locally (opt-in) |
| Test alerts in the database: own device only, limits, receipts, rollback to the exact 20261127 catalog | `tests/fixtures/pool-alerts-device-tests-fixture.sql`, `run-pool-alerts-fixtures.sh`, `ops/alerts/fingerprint.sql` | CI (PostgreSQL 18) |
| Pages in real Chromium (opt-in) | `ui-contract.test.mjs` with `POOL_PLATFORM_TEST_BROWSER=1` | locally |
| The alert card on a simulated iPhone: a Safari tab shows the Home Screen instructions, offers no button and asks only for announcements; the Home Screen app (standalone, Push API; simulated) goes on to the alert settings; 393 px, 44 px targets | `tests/e2e/final-results.e2e.test.mjs`, WebKit only | CI `browser` job (WebKit) |
| The whole end-to-end suite as a simulated iPhone (user agent, touch, viewport meta tag, pixel ratio 3) | `E2E_BROWSERS=webkit E2E_DEVICE="iPhone 15"` with `tests/e2e/final-results.e2e.test.mjs` | locally (65 of 65 on 2026-11-28) |
| Owner device checks in the database: only a member's own device asks; only a device that asked within 24 hours and still belongs to the asking account is checked; release, repeat and correction name only a pool that member belongs to and wants results from, a repeat is exactly the release; receipts, verdicts, limits, removal; the codes equal the Personal Pool's; rollback to the exact 20261128 catalog | `tests/fixtures/pool-alerts-device-checks-fixture.sql`, `run-pool-alerts-fixtures.sh` | CI (PostgreSQL 18) |
| Owner device checks in the sender (routes, owner token only, sent once, payload as built, receipts with the repeat flag) and end to end with the real sender role | `alerts-sender/sender.test.mjs`, `alerts-sender/integration.test.mjs` | CI |
| The check alert on the device ("Device check", both receipts, repeat recognized after a tap, nothing for a pool's own alerts) and the card's *Ask for a device check* | `tests/pool-alerts-device.test.mjs`; the route's `repeat` field in `alerts-proxy-core.test.mjs` | `npm test` |
| Release automation: tokens, manifest digests, collation-independent fingerprint, guard before COMMIT, arguments, read-only preflight, the Commissioner Workspace prerequisite, confirmations, activate's phone evidence (per platform, own push service, never a desktop), `resume` stopped at a wrong identity pin as `activate` is, the named policy checks, a catalog that cannot be read refusing every change while pause and the rollback levels that change no catalog go ahead | `alerts-sender/release.test.mjs` | CI (`npm test` in `alerts-sender`) |
| Release rehearsal: guarded migrations over TCP and HTTP, stage, re-stage, pause/resume, activation and resume refused without phone evidence, synthetic event, database rollback and re-staging, the staging upgrade, the backup ACL modes with unauthorized changes and partial rollbacks, against PostgreSQL 18, a Neon API stand-in and the real sender (12 scenarios) | `alerts-sender/release.spec.mjs` | CI (PostgreSQL 18) |
| The same as Neon runs it, the owner a CREATEROLE role that is not a superuser: stage at the reviewed fingerprints, the backup role update, 33 unauthorized role, permission and object changes named and refused, a temporary table no finding, safety operations never blocked (a finding, a dead sender, an unreadable pin), `resume` stopped like `activate` (a finding, an unreadable pin), `rollback --level database` and re-staging (6 scenarios) | `alerts-sender/release-neon-owner.spec.mjs` | CI before `release.spec.mjs`, and locally (PostgreSQL 18; `COMMERCIAL_RELEASE_PG`) |

Not covered by automation: delivery through Google/Apple push services to a real phone (section 7, run from the
Maintenance Center with the owner's taps), Safari on a real iPhone, Add to Home Screen and the notification permission
prompt. No free tool automates those three on an iPhone without a Mac (`ops/release/PHONE-ACCEPTANCE-AUTOMATION.md`).

2026-11-28: GitHub refused to start this repository's jobs (billing), so every row above that CI runs was run locally on
PR #26's head instead, PostgreSQL 18.7 and 17.12, Chromium and WebKit; all passed (readiness record, 2.1).

## 9. Decided against for now

- **E-mail as a fallback.** Neither app has a transactional e-mail service: Neon Auth sends only its own sign-in codes,
  and the Personal Pool collects no addresses at all. E-mail would need a new provider account and credentials, a
  sending domain with SPF/DKIM, unsubscribe handling and its own monitoring, for a group that already sees every
  announcement on the pool page. Not a production blocker; an optional enhancement if push proves insufficient.
- **A per-route Netlify rate-limit rule for `/api/alerts`**: needs a paid Netlify plan (see above).
