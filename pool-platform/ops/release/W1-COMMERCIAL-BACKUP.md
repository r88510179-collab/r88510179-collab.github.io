# W1 — Commercial backup and verified isolated restore (automated, owner-run)

W1 is "a current encrypted backup of Commercial production and a verified isolated restore" before the Workspace
predeployment (W3). One command does all of it on your Mac, and once set up you can start it from your phone:

`ops/backup/commercial-backup.mjs` → hold check → target checks → encrypted export → one `.tar.gz.age` package →
decrypt, check and **restore that package** on a throwaway PostgreSQL 18 (Docker) → compare every table's rows, the
schema and the permissions → only then copy it into **Commercial Pool Backups** (Google Drive) → destroy this run's
key and every working copy → evidence file.

**The production export stays on hold until you authorize it** (see "The hold"). Everything below can be set up and
rehearsed while it is on hold.

**Without a Mac:** the same backup runs on a GitHub-hosted runner within the free allowance, started from your phone,
and stores into "Commercial Pool Backups" through a write-only Drive drop: `CLOUD-OPERATIONS.md`. The Mac route below
remains available and is optional.

## What was found, and what is reused

- `commercial_prod_backup_20261122_final.sh` is not in either repository (every branch and commit), Drive or Gmail;
  it is presumably on your Mac. Its output is in Drive: `commercial-prod-20261123T002809Z-92607.tar.gz.age` in the
  private folder "Commercial Pool Backups". The new tool keeps that name pattern and that folder.
- Reused unchanged: the portable backup and restore drill (`ops/backup/portable-backup.mjs`, `restore-verify.mjs`,
  `backup-role.sql`; its own 20 tests pass here on PostgreSQL 18.7) and its drill-key pattern: the backup is
  encrypted for **your keeper key** and for a key made for this run only, which the drill uses and which is then
  destroyed. Only your keeper key can open a stored backup. Your private key is never on the Mac or read by anything.
- Not reused: the login `smokke_backup_ro`. It exists in Commercial production too (catalog read 2026-11-28): NOLOGIN,
  BYPASSRLS, member of `pg_read_all_data`, and able to read Neon Auth's sessions, accounts, signing keys and
  verification codes. The standing rule is not to reuse or change it; nothing here touches it.

## Setup on your Mac: one command

`MAC-SETUP.md` has it. It installs or checks the tools, writes the configuration (it asks for the keeper's age
**public** key once), installs G2's browser tools, starts Docker, rehearses (production's schema today, then the final
schema after W3 and C3), registers phone requests with your maintenance runner, and checks the production backup role
read-only. Run it again at any time; it changes only what is missing.

**The backup role exists.** `pool_platform_backup` was created on Commercial production on 2026-11-28 with the reviewed
`backup-role.sql` (blob `05220053`, the original version) and verified independently: SELECT on all 15 application
tables and their sequences, exactly the six identity columns, no write privilege, no membership, no function it can
call, nothing of Neon Auth's secrets; LOGIN, BYPASSRLS, NOINHERIT, connection limit 4. The legacy `smokke_backup_ro` is
unchanged.

The setup never creates the role or changes its privileges. It configures the role's **password** on the Mac: paste
one (from the Neon Console: Roles, Reset password), which is checked by connecting as the role before it is written to
`~/.pgpass` (mode 600); or set a new one from the Mac, which changes only that existing role's password, only after you
type `authorize-backup-password` with the `neondb_owner` password (used once, never stored), and keeps the new password,
made on the Mac and never shown, only in `~/.pgpass`.

**After W3, and again after C3**, the role needs the current reviewed `backup-role.sql` (blob `aa0b3640`), run as
`neondb_owner` the same way as its creation: it brings the existing role up to date and keeps its password (the
original version refuses an existing role). The setup and every backup report when it is due, naming the tables. A
rehearsal proves this path: a role made by the original script, updated by the current one after W3 and after C3,
backs up and restores the final 31 tables identically.

## From your phone

Once the dashboard update is published, Maintenance Center → **Commercial backup** → **Request a backup** opens the
cloud route's form in this repository, answered on a GitHub-hosted runner (`CLOUD-OPERATIONS.md`, no Mac needed). The
Mac route below stays available through its own form in smokke-dashboard
(`https://github.com/r88510179-collab/smokke-dashboard/issues/new?template=commercial-backup.yml`):

Mac route: the issue form *Commercial backup request* in smokke-dashboard → choose
"Rehearsal" or "Production export" (which also needs `commercial-production-export` typed) → Submit. Your maintenance
runner's next look (it runs about every 15 minutes) comments "Started" and starts the run in the background; when it is
done the Mac comments a table with every step's result and closes the request. There is no schedule of its own: the
check is a task of the existing maintenance hook (smokke-dashboard `docs/MAC_RUNNER_INTEGRATION.md`, "Owner tasks"). Only requests you
opened yourself in the last 24 hours run; anything else is answered "Not run" and closed. Nothing runs on GitHub
Actions, and the Mac never executes text from an issue.

## The hold

`public/data/commercial-backup-hold.json` on smokke-dashboard's `main` says `"state": "HOLD"`. While it does, a
production export is refused **before any connection** (exit 3, the answer says so), from the phone and the terminal
alike. To authorize, change it on GitHub to:

```json
"state": "AUTHORIZED",
"authorization": {"by": "<your GitHub login>", "at": "<now, UTC ISO>", "expires_at": "<at most 31 days later>"}
```

(or tell Claude "I authorize the Commercial production export until <date>"). Set it back to `HOLD` afterwards, or
let the window expire. The Maintenance Center shows the current state.

## Results

| Exit | Result | Meaning |
| --- | --- | --- |
| 0 | PASS | stored in "Commercial Pool Backups", restored and identical, everything temporary removed |
| 1 | FAIL | a step failed; nothing was stored (a package is copied only after its drill passed) |
| 2 | REFUSED | configuration, tools or folder not ready; nothing was read |
| 3 | HOLD | production export not authorized; nothing was connected to |
| 4 | TARGET | the server or role is not the expected one, or a schema is not covered; nothing was exported |

Evidence: `~/pool-backups/evidence/<package name>.evidence.json` (mode 600): every step with its result and timing,
target identifiers, versions, table and row counts, package and archive SHA-256, the drill's comparison, cleanup.
No password, key, address or row.

A PASS proves the backup restores on stock PostgreSQL 18 and equals the source in rows, schema, owners, grants and
policies. It does not prove the application runs on the copy (no Neon Auth, `pg_session_jwt` or Data API there); the
recovery outline is in `ops/backup/README.md`.

## Later

- **After W3, and again after C3**, the role does not yet cover what the release added (six Workspace tables; the
  `pool_platform_alerts` schema with twelve tables, device checks included). A run stops then, naming the tables, and
  never backs up partially. Run the setup again and authorize the update: `backup-role.sql` brings the role up to date
  and keeps its password. **Decided (D1, 2026-11-29): permanent guarded compatibility.** The release tool accepts the
  complete reviewed backup grants (`backup_acl_mode=complete`: the same catalog fingerprint) and never needs them
  revoked; a partial or extra grant is named and refused (`ops/alerts/fingerprint.sql` `policy_checks`), and a
  migration run in complete mode grants the reviewed SELECT on the objects it creates (`DECEMBER-RELEASE-SEQUENCE.md`,
  section 5; `BACKUP-ACL-COMPAT-REVIEW.md`). Pause and the rollback levels that change no catalog are never blocked.
- A backup already covers both: `pool_platform_alerts` is one of its schemas (absent until C3), and the rehearsal
  proves the final schema, 33 tables, backs up and restores identically with the role made before W3 and updated
  after each release, still unable to write, call a Pool Alerts function or read Neon Auth's secrets.

## Verified before handing over (2026-11-28)

- `npm test`: 503 tests, 490 passed, 13 skipped (opt-in), 0 failed; it includes `tests/commercial-backup.test.mjs` (19)
  and `tests/mac-setup.test.mjs` (9: among them, a pasted password is kept only once it works, and the setup holds no
  role creation or privilege change).
- Opt-in, PostgreSQL 18.7, run one at a time: the portable suite 20/20 and `tests/backup/commercial-backup.suite.mjs`
  13/13: both rehearsal shapes; the final schema with the role's updates and its least privilege; production's path
  (a role made by the original script, updated by the current one); a stale role refused naming every unreadable
  table; a wrong-shape role not adopted; the Docker path (stand-in `docker`); an uncovered schema, a writer role, a
  damaged and an altered package and an existing file each refused with nothing stored; the phone route end to end
  (stand-in `gh`); and the Mac setup run twice (the second changes nothing).
- The real W3 `predeploy.sql` and the C3 migrations run cleanly with the backup role already present.
- Not run here: Docker itself and macOS (no Mac in this sandbox), and any production change or export.
