# Portable backup and restore drill

**Commercial production (W1):** `commercial-backup.mjs` runs these tools end to end for the one production branch
(hold check, target checks, encrypted export, packaging, a restore drill of the stored package in a throwaway
PostgreSQL 18, storage in "Commercial Pool Backups", cleanup, evidence), and `backup-requests.mjs` lets the owner
start it from the phone. Setup: one command (`../release/MAC-SETUP.md`); use: `../release/W1-COMMERCIAL-BACKUP.md`.

Two command-line tools, with no dependency beyond Node 22, the PostgreSQL client programs and, for an encrypted
backup, `age` or `gpg`:

- `portable-backup.mjs` writes an off-platform backup of the application data. It only reads.
- `restore-verify.mjs` rehearses a restore of such a backup on a throwaway PostgreSQL **on the same machine**
  and compares the result with the backup's manifest. It cannot be pointed at Neon, staging or production.

Neither tool calls a provider API, and neither is part of the browser build (`dist/` never contains `ops/`).
Nothing here is scheduled: every run is started by a person.

## What a backup holds

| Stored | Content |
| --- | --- |
| `database.dump` | `pg_dump` custom-format archive of the schemas `public`, `pool_platform_private` and, once Pool Alerts is released, `pool_platform_alerts`: tables, rows, functions, triggers, row-level policies, owners and grants |
| `schema.sql` | The same schemas as schema-only SQL, for review and diffing. No rows |
| `identity-users.csv` | `id, email, email_verified, name, created_at, banned` from `neon_auth."user"`. The application rows refer to people only by this id, so without the map a restored database cannot be matched to accounts. **Personal data** |
| `manifest.json` | Per-table row count and content fingerprint, the schema and permission inventory, the role names involved, tool and server versions. No rows, no connection details |
| `SHA256SUMS` | Checksums of the files above, in the format `shasum -a 256 -c` reads |

Never exported: `neon_auth.session`, `neon_auth.verification`, `neon_auth.jwks`, `neon_auth.account` (session
tokens, sign-in codes, signing keys, credential rows). A recovered environment gets a fresh Neon Auth and people
sign in again.

The archive, the identity map, the fingerprints and the inventory are all read from **one exported snapshot** in a
read-only transaction, so they describe the same instant even while the application is in use.

With `--encrypt`, the archive and the identity map are piped straight into `age` or `gpg`; their plaintext is
never written to disk. `--plaintext` exists for an encrypted volume you manage yourself and must be asked for.

## The role that takes the backup

A backup does not need the owner role, and should not use it. `backup-role.sql` creates a role that reads what a
backup holds and can do nothing else; `backup-role-drop.sql` removes it and every grant it was given. Both are
plain SQL in one transaction, for `psql` or an SQL editor, run as the role that owns the tables (on Neon:
`neondb_owner`).

- **No password is in the script.** The role is created without one and cannot connect until its owner sets it.
  On Neon the documented way without SQL is the Console (Roles, Reset password), which generates one. Neon
  accepts only plain-text passwords in SQL (its documentation, read 2026-11-12: "Hashed passwords are not
  supported"), so a password set in an SQL editor would sit in that editor's history. Whether the Console offers
  Reset password for a role that was created by SQL has not been tried here; if it does not,
  `ALTER ROLE … PASSWORD` typed into `psql` on the owner's own machine does the same.
- **`BYPASSRLS` is required.** The tables have row-level security and a backup must hold every row. Under a
  policy `pg_dump` stops ("query would be affected by row-level security policy") rather than write a partial
  dump, and a test holds the tool to that.
- **Read-only, and verified before it is kept.** `SELECT` on the tables and sequences of `public`,
  `pool_platform_private` and `pool_platform_alerts`, and on six columns of `neon_auth."user"`. No membership in any role, no write
  privilege on anything, no function of the application, nothing of `neon_auth.session`, `verification`, `jwks`
  or `account`. The script checks all of that through PostgreSQL's own privilege functions, and raises, keeping
  nothing, if one does not hold: for example in a database where an application function is executable by
  PUBLIC.
- The grants become part of each table's privileges, so they appear in a backup's inventory while the role
  exists. A table added later (W3, C3) is not covered until `backup-role.sql` runs again: it brings an existing
  backup role up to date, keeps its password, and refuses to adopt a role of any other shape.

`tests/portable-backup.test.mjs` runs both scripts as a non-superuser owner shaped like `neondb_owner`, then
connects as the new role with a password: its backup equals a superuser's table for table and passes the drill,
sixteen attempts to write, call or read anything else are refused, and after the drop every privilege, role and
membership is as before. **Neither script has been run on Neon.**

## Taking a backup

Run it from a trusted machine whose `pg_dump` is the server's major version or newer (the staging project reports
PostgreSQL 18). Use the **direct** connection, not the pooled one: a pooler cannot share a snapshot.

```bash
export PGHOST=<direct endpoint host> PGDATABASE=neondb PGUSER=pool_platform_backup PGSSLMODE=verify-full PGSSLROOTCERT=system
# The password belongs in ~/.pgpass (mode 0600), not on the command line.
node ops/backup/portable-backup.mjs --out ~/pool-backups/$(date -u +%Y%m%dT%H%MZ) --encrypt age:<age1… public key>
```

The connection is taken only from the `PG*` environment (or `~/.pgpass`); it is never an argument and is never
printed. `--out` must be a new or empty directory: an existing backup is never overwritten, and a failed run
leaves the directory empty. Keep the directory somewhere that is not the Neon project, and keep the `age`
identity (or the `gpg` private key) somewhere that is not the same place as the backups.

## From the cloud, without a personal machine

Commercial production (W1): `ops/cloud/cloud-run.mjs` runs `commercial-backup.mjs` on a GitHub-hosted runner, the
synthetic rehearsal first, and stores the verified package in "Commercial Pool Backups" through the write-only Drive
drop (`ops/cloud/drive-drop.gs`), passed to the backup as its `store` ({check, put}: checked before anything is
connected to, written only after the drill passed, read back byte for byte). Runbook: `ops/release/CLOUD-OPERATIONS.md`.

`.github/workflows/expanded-pool-portable-backup.yml` runs a backup and its drill on a GitHub-hosted runner, which
reaches a PostgreSQL endpoint directly over TLS. It starts only by hand, and has two targets.

- **rehearsal** (also run on every push that changes this directory or the workflow): a PostgreSQL service inside
  the job, the synthetic test fixture with row-level security on, the role created by `backup-role.sql`. It takes
  the backup as that role, drills it, restores it a second time with the keeper's key alone, and checks that an
  owner role, a database that is not the expected Neon branch and an existing backup directory are each refused.
  No secret is read.
- **qa-branch**: one real backup of the isolated QA branch `br-lively-term-bdpe6zev` as `pool_platform_qa_backup`.
  **Not authorized and never run.** It cannot start without the owner: the role does not exist; the job needs the
  repository environment `qa-backup` holding the secret `POOL_QA_BACKUP_PGPASSWORD` (the password the owner sets
  for that role in the Neon Console) and the variable `POOL_BACKUP_AGE_RECIPIENT` (the owner's `age` PUBLIC key);
  and the branch id has to be typed. No job in that file names production, accepted staging or the Personal Pool.

Both run `cloud-backup-and-drill.sh`. A hosted runner has nowhere to keep a private key, so the backup is
encrypted for two `age` recipients (`--encrypt age:<keeper>,<drill>`): the keeper's public key, and a key the
script makes, uses for the drill and deletes. What is uploaded from a `qa-branch` job is readable with the
keeper's private key only, and that key is never on the runner. The script refuses a source role that is not a
backup role as `backup-role.sql` creates it, before anything is read.

One limit, from GitHub's documentation and not tried here: a workflow can be started by hand only once its file
is on the repository's default branch. Until then this route is proven by the rehearsal that runs on push.

## Rehearsing a restore

A backup counts as verified only after this has passed against it.

```bash
docker run --rm -d --name pool-restore-drill -e POSTGRES_PASSWORD=drill-only -p 127.0.0.1:5432:5432 postgres:18
export PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=drill-only PGDATABASE=postgres
node ops/backup/restore-verify.mjs --backup ~/pool-backups/<directory> --decrypt age:<identity file> \
  --operator "<your name>" --report ~/pool-backups/<directory>.drill.json
docker stop pool-restore-drill
```

What it does, in order: refuses unless the target is a socket or loopback address; checks every file against
`SHA256SUMS`; creates the roles the backup names that the target lacks (as `NOLOGIN`, never with a password);
creates one new database with a random name; restores into it in a single transaction; recomputes every table's
row count and fingerprint and the whole schema and permission inventory, and compares them with the manifest;
drops that database and those roles again; writes the report. It exits 0 only on an exact match.

A `PASS` proves that this backup restores on stock PostgreSQL and that tables, rows, functions, triggers,
policies, owners and grants equal what was read from the source. The report's `restore_seconds` is evidence
toward a recovery time for this data size.

A `PASS` does not prove that the application works on the restored copy: the copy has no Neon Auth, no
`pg_session_jwt`, no Data API. It also says nothing about how recent the backup is. That is the schedule's job.

`pg_restore` must be at least as new as the `pg_dump` that wrote the backup. The drill compares the two before
it creates anything and names the remedy (`--pg-bin`). Both tools ask for the client version in the environment
they will run in: Debian's client wrapper picks a version by connection target, so a machine with two client
versions can otherwise check one and run the other.

## What a drill must never be

A provider-side snapshot or branch restore is not a drill. On 2026-11-11 a Neon `restore_snapshot` with
`finalize: true` on the staging project promoted the restored branch to default and moved the compute endpoint
(recorded in PR #17). Do not repeat that as a test. If a provider-side restore is ever needed for a real
incident, restore into a **new** branch without finalizing, and compare the default branch id and the endpoint
ids before and after.

## Real recovery, in outline

Not automated and not yet rehearsed end to end:

1. Provision a new PostgreSQL 18 database (a new Neon project or branch, never the damaged one in place).
2. `pg_restore` the decrypted archive into it; compare with the manifest as the drill does.
3. Provision Neon Auth and the Data API for it, and set the JWT issuer row in `pool_platform_private.auth_issuer`
   to the new Auth origin.
4. Re-link people: every `auth_user_id` in memberships, entries and audit rows is an id from the old Neon Auth.
   The identity map gives the address for each id. The plan is to restore each person under their original id
   before anyone signs in, so that no application row and no stored history changes; it is designed in
   `engineering/2026-11-12/IDENTITY-RELINK-DESIGN.md`. **It has not been rehearsed on a fresh Neon Auth and its
   loader is not built.**
5. Re-point the application in a separately reviewed change.

## Known limits

- Tested against disposable PostgreSQL 16 and 18, locally and in CI. **Not yet run against the Neon project**:
  that needs the role above and a password only its owner can set. The repository holds no database credential;
  the one job that would read one (`qa-branch`, above) reads it from an environment only the owner can fill.
- From the cloud sandbox this work was done in there is no direct PostgreSQL route (TCP 5432 is refused). A
  WebSocket route to a Neon endpoint reached its authentication on 2026-11-12 through a scratch bridge that is
  not part of this repository, and carried nothing further. Traffic on that route passes the sandbox's HTTPS
  proxy, so it is acceptable for the synthetic QA branch only. A backup of real data is taken from a trusted
  machine as above, or from the hosted runner once the owner has authorized and set up a target for it.
- Fingerprints are computed in memory per table; fine for a hobby-scale pool, not designed for very large tables.
- Expression text (checks, defaults, policies, index and trigger definitions) is compared with parentheses and
  white space removed, because PostgreSQL re-parenthesizes equivalent expressions on reload.
- An extension the target does not offer (for example `pg_session_jwt`) is noted in the report, not installed.
