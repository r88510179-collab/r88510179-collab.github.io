# Hosted Commercial staging (Pool Alerts acceptance, synthetic data)

A dedicated Netlify site for trying the Commercial app with Pool Alerts on a phone before production, isolated from
every production system.

| Item | Value |
| --- | --- |
| Site | `pool-platform-alerts-stage-20261127` (`1610333a-ab3b-4f68-8012-f70c5a5a4fda`), team "Commerical V1" (Free plan) |
| Address | https://pool-platform-alerts-stage-20261127.netlify.app — **Netlify team login required for every deploy** |
| Database / Data API | QA project `shy-sea-71585123`, branch `qa/pool-alerts-pr26-20261127` (`br-frosty-math-bde1lr4y`): `https://ep-polished-dawn-bdd4qwyw.apirest.c-8.us-east-2.aws.neon.tech/neondb/rest/v1` (CORS allows only this site and the earlier QA previews) |
| Neon Auth | `https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth` (sign-up off; this site is a trusted origin) |
| Pool Alerts sender | staging `https://br-frosty-math-bde1lr4y-poolalerts.compute.c-8.us-east-2.aws.neon.tech` (`POOL_ALERTS_ENV=staging`; its allowed origin, `APP_ORIGINS`, is this site's alone since 2026-11-27, set by a config-only deployment so that the owner's token digests and the VAPID keys stayed as they were; `alerts-sender/release-targets.mjs` says the same, so a re-stage keeps it) |
| Data | synthetic pools only (all named `SYNTHETIC …`); default pool `c99-synthetic-alpha-pickem` |

Why a separate site: the shared QA site `pool-platform-clean-auth-stage-20261102` keeps its production deploy locked and
its settings for the earlier reviews, and its per-branch values cannot be set by the tools this was prepared with, so
nothing of it was changed. The production site `pool-platform-commercial-v1-app` is untouched.

Site variables (public values, all scopes; scoped variables need a paid Netlify plan): `POOL_PLATFORM_MODE=live`,
`POOL_PLATFORM_DATA_URL`, `POOL_PLATFORM_DEFAULT_POOL_SLUG`, `POOL_PLATFORM_AUTH_UPSTREAM_URL`,
`POOL_PLATFORM_APP_ORIGIN`, `POOL_PLATFORM_ALERTS_SENDER_URL`, exactly the values above. The functions (Auth proxy and
the Pool Alerts route) read them at run time.

Deploy a reviewed commit:

```sh
mkdir /tmp/stage && pool-platform/ops/alerts/staging-app/prepare.sh <commit> /tmp/stage
cd /tmp/stage && npx -y @netlify/mcp@latest --site-id 1610333a-ab3b-4f68-8012-f70c5a5a4fda --proxy-path "<from the Netlify connector's deploy-site>"
```

`prepare.sh` builds the app of that commit here with the staging values only, refuses an output that names anything of
Commercial production, and writes `STAGING_COMMIT` and the SHA-256 of every published file (`STAGING_DIST.sha256`).
Netlify publishes that `dist/` and bundles the three functions; it runs no build command (on this site an uploaded build
command fails inside Netlify before it starts, whatever it is, so the build is done before the upload).

## Before a phone test: the backend must accept its own Auth

`pool_platform_current_user_id()` accepts a token only when its `iss` and `aud` both equal the one origin in
`pool_platform_private.auth_issuer`. A Neon branch copies that row from its parent, but its Neon Auth answers on the
branch's own endpoint, so on a newly branched backend every signed-in RPC answers `auth_required`, even after the
client's one retry (participant page: "Your pool list could not be loaded…"; commissioner page: "Your available pools
could not be loaded…"), although sign-in, the session, the token's signature, CORS and the memberships are all fine. The row must hold the origin of the Neon Auth URL above,
no path and no trailing slash, exactly as Neon documents the claims of its user tokens:

```sql
SELECT issuer FROM pool_platform_private.auth_issuer;
-- must be https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech
```

The release tool checks this for you: GitHub Actions → **Commercial Pool Alerts release** → `preflight`, target `staging`
(or `node alerts-sender/release.mjs preflight --target staging`) fails on a stale row, naming both origins and printing the
exact statement below; `stage`, `activate` and `staging-event` refuse to run until it is corrected (docs/POOL_ALERTS.md, "The
identity pin"). Run it after every new QA branch, before any phone test.

To correct it, on this staging branch only, as `neondb_owner` (it changes nothing else; a token from any other Auth,
the parent branch's included, stays refused):

```sql
UPDATE pool_platform_private.auth_issuer
   SET issuer = 'https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech'
 WHERE singleton AND issuer = '<the stale value read above>';
```

2026-11-27: the first phone sign-in (15:24 UTC) found both pages unable to load pools for exactly this reason: the row
still named the parent branch's Auth (`https://ep-wandering-bird-bdymje9r.neonauth.c-8.us-east-2.aws.neon.tech`,
`qa/pr24-785f7a7-rehearsal`). It was corrected as above; the parent keeps its own value.

## Team login and the alert routes

Every request to this site, the `/api/alerts/*` routes included, needs the visitor's Netlify team login cookie. The pages and the
worker ask the alert routes without cookies, so on this site they get Netlify's login page (401, HTML) first and then send the
identical request once more with cookies (docs/POOL_ALERTS.md, "Behind a host's own login"). Before that change the test alert
could not work here: the first one attempted (2026-11-27, 19:55 UTC) got three 401s from Netlify's edge. The browser that
runs the page must therefore be logged in to Netlify (on an iPhone: inside the Home Screen app, which keeps its own cookies)
for the test alert and the receipt to work; a browser tool or script without that login sees only the login page, for every
path.

## Sign-in emails (the one-time codes)

Sign-in is by an e-mailed code (Neon Auth's email OTP), sent through the email provider configured on the branch. A code
lives 5 minutes (each code row's `expiresAt` minus `createdAt`). Neon documents the shared sender as for development and
testing: it "is rate-limited", and a custom SMTP provider gives "reliable delivery and higher limits" ([Auth production checklist](https://neon.com/docs/auth/production-checklist#email-provider)).

**Now (2026-11-28): custom SMTP through Resend on this branch.** Read back with Neon's Auth tools: type `standard`, host
`smtp.resend.com`, port 465 (implicit TLS), username `resend`, password stored (shown only as redacted), sender
`noreply@auth.smokkeventures.com`, sender name "NFL Pool Center". You verified the sending domain's four DNS records, a
provider test e-mail and a sign-in by code; Neon shows that sign-in as a session from an Android browser at 01:09:45 UTC,
followed by the phone's test alert (docs/POOL_ALERTS.md, Staging). Still to do, by you because it needs the QA mailboxes:
step 5 below (ten codes a minute and a half apart, to a Gmail address and to the one non-Gmail QA account, each within
30 seconds; Resend's dashboard without deferrals or bounces). Used and expired codes are deleted from
`neon_auth.verification`, so the times of earlier codes cannot be read back there: note them as you go.

The sender name is the Personal Pool's. `docs/COMMERCIAL_BOUNDARY.md` rules out personal and league branding for the
Commercial product (its pages say "Pool Platform"): choose the name for production, where it is set again (below).

Before 2026-11-28 the branch used the **shared** provider (`auth@mail.myneon.app`, sender name "Neon Auth"); the record
below is from that time.

What the record shows (2026-11-27, UTC; the Netlify request log of the Auth proxy and the branch's `neon_auth.verification` rows;
no address is listed here):

- 15:18 to 15:24: five code requests, each used 9 to 18 seconds after it was asked (`POST /api/auth/email-otp/send-verification-otp`,
  then `POST /api/auth/sign-in/email-otp`, all 200). Delivery was fast then.
- 19:56:00 to 20:02:24: five requests for one verified account in 6½ minutes (gaps of 48, 83, 36 and 217 seconds), none used.
  Every proxy call answered 200 in under 400 ms, so each code existed at once. What did not happen is a usable email, and
  Neon Auth's log stream returned no records for that window, so whether each email came late or not at all is not visible.
- Each request adds a code row and leaves the older ones. Whether an older code stays valid after a resend could not be
  confirmed (codes are stored hashed): assume it does not. An email slower than the gap between two clicks then arrives with a
  stale code every time. The sign-in pages have no resend delay and do not say that a new request replaces the code.

### What to configure: custom SMTP on a domain you control

1. **A sending subdomain** of a domain you own (for example `mail.example.com`) and a sender on it (`auth@mail.example.com`). A
   `*.netlify.app` or `*.neon.tech` address cannot carry the DNS records below.
2. **A transactional email provider** that verifies that domain and gives SMTP credentials. Two whose own documentation lists
   plain SMTP settings (checked 2026-11-28; the provider's current page decides):

   | | Resend | Postmark |
   | --- | --- | --- |
   | Host | `smtp.resend.com` | `smtp.postmarkapp.com` (transactional stream) |
   | Port | 465 (implicit TLS), or 587 / 2587 (STARTTLS) | 587 (STARTTLS), 25 or 2525; **not 465** |
   | Username | the literal `resend` | a Server API token (also the password), or an SMTP token's access key |
   | Password | an API key (`re_…`) | the same token, or the SMTP token's secret key |
   | Needs | a verified domain; the From address on it | a verified Sender Signature or domain; the From address must match it |

   Either works with Neon's custom SMTP; take the one whose account and domain verification you can finish first (a new
   Postmark account's approval time could not be confirmed). Use the narrowest credential the provider offers.
3. **DNS**, from the provider's dashboard: its DKIM record(s) and its SPF or return-path record on the sending subdomain, and a
   DMARC record to start with (`_dmarc.mail.example.com` TXT `v=DMARC1; p=none; rua=mailto:<a mailbox you read>`). Google requires
   SPF or DKIM aligned with the From domain, a DKIM key of at least 1024 bits (2048 recommended), and recommends DMARC
   ([Gmail sender guidelines](https://support.google.com/mail/answer/81126)).
4. **Neon**: Console → the project → Settings → Better Auth → Email provider → Custom SMTP, on the staging branch first (host,
   port, username, password, sender email, sender name), or `neon neon-auth config email-provider update --type standard --host …
   --port … --username … --password … --sender-email auth@mail.example.com --sender-name "…"`. Type the password only into Neon
   (or the CLI on your own computer): never into the repository, a chat or a workflow log.
5. **Prove it before a phone test**: `neon neon-auth config email-provider test` to a mailbox you read; then request a sign-in
   code ten times, a minute and a half apart, to a Gmail address and to one other provider, noting for each the time asked and the
   time it arrived. Accept when every code arrives within 30 seconds and none takes over a minute (a code lives 5 minutes), and
   the provider's dashboard shows no deferrals or bounces. Reading the configuration back (`get_neon_auth_config`) shows the
   type `standard`, the host and the sender, never the password.

Do not keep the shared sender for a phone test or for production, use a personal mailbox's SMTP (Gmail's limits and alignment), or
lengthen the 5-minute lifetime or relax the attempt limits to make up for a slow provider. Wherever the shared sender is still
in use, sign in like this: ask for one code, wait the full five minutes before asking for another, and enter the newest email's
code.

**Production (read 2026-11-28, nothing changed):** the Commercial production branch still uses the **shared** sender, has
"Allow localhost" **on**, and its application name could not be read with the tools used (Neon's default is the project name,
`pool-platform-commercial-dev`). Neon's production checklist asks for custom SMTP, the application name and localhost off.
Each is a production change that needs your authorization: `ops/release/FINAL-RELEASE-READINESS-20261128.md`, A1 to A3,
before the Commissioner Workspace is published.

Remove it when acceptance is over: Netlify → `pool-platform-alerts-stage-20261127` → Project configuration → Delete
project; in the QA project, remove its origin from the Data API CORS list and the Neon Auth trusted domains.
