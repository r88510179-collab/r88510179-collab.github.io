# Commissioner Workspace release runbook

The Commissioner Workspace is released on top of the published Commercial release (`../README.md`). Nothing here has
been run against production and nothing here runs by itself: every step that changes the live database, the Data API
or the published site needs the owner's approval for that step. The scripts are run with `psql`, from `pool-platform/`,
over a direct connection to the Commercial Neon database as its owner role, with the same two identifiers as the
released runbook:

```sh
export COMMERCIAL_PROJECT=<Neon project id>  COMMERCIAL_BRANCH=<Neon branch id, br-...>
```

Every script first checks that the server it reached is the one named on the command line (`../verify-target.sql`) and
stops with `commercial_release_target_mismatch` before doing anything else if it is not. Every script that changes
something is one transaction: a failed check rolls back every statement and leaves the database exactly as it was.

## What is released

`manifest.json` names the six migrations in the only order they are applied in, with the SHA-256 of each file:

1. `migrations/20261117_commissioner_workspace_access.sql`
2. `migrations/20261117_commissioner_workspace_operations.sql`
3. `migrations/20261118_commissioner_workspace_followup.sql`
4. `migrations/20261119_commissioner_workspace_review_fixes.sql`
5. `migrations/20261125_commissioner_workspace_lock_order.sql` (replaces two function bodies so that a stream of roster
   requests cannot keep a role change waiting; found by independent review, see the checkpoint)
6. `migrations/20261126_commissioner_workspace_capacity_and_staff_consent.sql` (the 512-entry capacity guard and who
   created each entry, and pool roles by invitation that the invited person accepts: see "The sixth migration" below)

Each file is a transaction of its own, which a release cannot use: it has to check before the first statement and after
the last, and commit all six or none. `migrations.sql` is the six files in that order without their own `BEGIN;` and
`COMMIT;` lines, built by `node scripts/build-workspace-release.mjs`. `npm test` fails if a migration, the bundle or the
manifest no longer agree (`tests/workspace-release-manifest.test.mjs`). Never edit `migrations.sql` by hand.

They add 6 tables (pool roles, pool role invitations, and four append-only history tables), 19 functions and 10 triggers,
and replace the bodies of 10 released functions. No existing table, column, index, constraint or policy changes, and no
existing row.

## The sixth migration

Two changes, each found by review and each decided with the owner (see the checkpoint):

- **Entry capacity.** The standings read at most 512 entries of a season that are `active` or `eliminated` and refuse
  beyond that (`standings_pool_too_large`). Adding an entry (`pool_platform_create_entry`) and making an inactive entry
  active again (`pool_platform_workspace_update_entry`) now take a place among those 512 and are refused with
  `entry_limit_reached` when none is left. Inactive and archived entries do not count. Deactivating, renaming and every
  other change never need a place. Both functions first take one advisory lock for the season, so simultaneous requests
  are counted one after the other and cannot all pass the same count; the lock order is pool, season, entry, and
  authorization comes before every lock. Entries that already exist are never touched, so a season that is already over
  512 stays as it is and can only shrink. Every entry the Workspace creates is recorded with the signed-in account that
  created it (`pool_platform_workspace_entry_created`, append-only, shown in the entry's history). Entries made before
  this release have no such record, and the history says nothing about who made them.
- **Pool roles by invitation.** A commissioner can no longer give a role to an email address and have it take effect:
  `pool_platform_workspace_set_staff` now only changes or removes a role the account already holds, and a removed role
  is not handed back. A role starts when the invited person signs in with the invited, verified address and accepts
  (`pool_platform_workspace_invite_staff`, `..._accept_staff_invite`). Nothing about the address is looked up, so what the
  commissioner is told is the same whether or not the address has an account. Everything that goes wrong when accepting
  (not found, someone else's, expired, withdrawn, replaced, already used, unverified or password-only account, a pool or
  organization that is no longer active) is the one answer `workspace_invite_unavailable`. An invitation is used once,
  expires (7 days from the page; 1 to 720 hours in the function), can be withdrawn while it is open, and a new
  invitation to the same address replaces the open one. An invitation row is claimed or withdrawn once and then never changes again; it is never deleted. It keeps who made it,
  who accepted it or withdrew it, and when. A role holder who already has tenant-wide commissioner access cannot be given a pool role.
  Roles that exist are not changed by this release.

Pool role invitations are separate from the participant invitations of entries, which are untouched.

**Delivery of a pool role invitation is manual in V1.** The system sends nothing to an invited person: no email, no
message, and the Workspace has no email service for invitations (sign-in is unchanged). The invitation exists only as a row in the database and as an "Invitation" card
that appears, with an Accept button, when the invited person signs in to the commissioner page with that verified
address. So the commissioner must tell the invited person themselves, by whatever way they normally reach them, to sign
in with that address. The page says so, in the words `Invitation created for <address>. Nothing is sent: tell them to sign
in with that email address, where the invitation will be waiting for them to accept.` And it says so before the commissioner
confirms: the review that precedes the "Create reviewed invitation" button ends with `This system sends no message to them,
by email or otherwise: after you create the invitation, you must tell them yourself to sign in with that email address and
accept it.` Neither the page nor this runbook may suggest that any email or message went out
(`tests/workspace-release-manifest.test.mjs` pins those three sentences exactly, and scans the shipped pages, this runbook,
the ledger and the other docs sentence by sentence for common phrasings of such a claim: a heuristic guard that skips
negated sentences, not a proof). Two conveniences are deferred, not part of this release:
there is no decline button (a person can ignore an invitation, the commissioner can withdraw it, or it expires after 7
days), and the commissioner's list of invitations is up to date when the page is read again (reload or reopen), not at
the moment the invited person accepts.

The audit record of a role that starts by acceptance names the accepting account as its actor; who invited them is on
the invitation row.

## The scripts

| Script | Changes anything? | What it does |
| --- | --- | --- |
| `status.sql` | No (read-only transaction) | Prints a row count and fingerprint for every application table, and what is installed and callable. Counts and hashes only. Run it before and after every step and keep the output. |
| `verify.sql` | No (read-only transaction) | With `-v state=baseline`, `installed` or `closed`: passes only if the schema is exactly that reviewed state, and otherwise names the first thing that is not. For the record after a step, after a restore, or later to show nothing drifted. |
| `predeploy.sql` | Yes, one transaction | Checks the target, that the schema is exactly the released one and that no original invitation could still be claimed (refuses with `workspace_release_predeploy_refused` while one is outstanding and the original claim function is callable), blocks writes to the existing tables, applies `migrations.sql`, and commits only if the schema and the browser privileges are exactly the reviewed ones, the six new tables are empty and no existing row changed. |
| `close-workspace.sql` | Yes, one transaction | The way back. Puts the released bodies of the 10 functions back, except that `pool_platform_create_entry` gets the closed-state body of `closed-functions.sql`: the released body plus the 512-entry capacity guard, so that a close does not let a season outgrow what the standings can read. Takes the 11 Workspace functions away from the browser. Drops nothing and touches no row: pool roles and audit history stay, still append-only. Safe to run again, and brings a Workspace closed by an earlier revision of this script (no guard) to the reviewed closed state. |
| `reopen-workspace.sql` | Yes, one transaction | Undoes `close-workspace.sql`, only from exactly the state it leaves. |
| `remove-workspace.sql` | Yes, one transaction | Drops everything `predeploy.sql` added and proves the schema is exactly the released one again. Refuses while any Workspace table holds a row. For a predeployment nobody has used. |

`verify-schema.sql`, `data-fingerprint.sql`, `verify-data-unchanged.sql`, `migrations.sql`, `core-functions.sql`,
`closed-functions.sql` and `workspace-functions.sql` are what the scripts above include; they are not run on their own.

`verify-schema.sql` knows three states and nothing in between: **baseline** (the released schema: 32 functions, 14
tables, 5 triggers, with the two original invitation functions either still callable or retired), **installed** (51
functions, 20 tables, 15 triggers, 11 Workspace functions callable by a signed-in browser) and **closed** (as installed,
with the released bodies back, no Workspace function callable, and one difference from the released schema: the body of
`pool_platform_create_entry` is the released body plus the capacity guard, `closed-functions.sql`). For each it checks
every function by a fingerprint of its body, search path, `SECURITY DEFINER`, volatility and result type; who may call
it; every table, its row-level security and what each browser role may do; the nine read policies; and every trigger,
enabled.

A script that stops prints one of these:

- `commercial_release_target_mismatch`: wrong server, or an identifier was not set.
- `workspace_release_baseline_mismatch: …`: the schema is not the released one the migrations were rehearsed on (the
  message names the object). Do not continue; find out what changed it.
- `workspace_release_postcondition_failed: …`: after the change, something was not as reviewed (a default privilege on
  the target is the usual cause). Do not continue.
- `workspace_release_predeploy_refused: …`: an original (bearer-token) invitation is outstanding while the original claim
  function can still be called. The Workspace withdraws verified-email invitations only, so retire the original
  invitations first (`retire-legacy-invites.sql` of the released runbook) or let the outstanding ones be claimed or expire.
- `workspace_release_changed_existing_rows: …`: a row of an existing table would have changed.
- `workspace_release_close_refused: …`, `workspace_release_remove_refused: …`: the reason follows the name.

The predeployment holds its locks for the length of one transaction (it gives up after 5 seconds waiting for a lock
and 45 seconds in any statement). Picks submitted during those seconds wait and then go through.

## Release, in order

1. **Before anything.** Confirm the approved candidate commit and that CI is green on it. Take a current encrypted
   backup with the existing backup arrangement and verify an isolated restore of it. Note the identifier of the Netlify
   deploy that is live now.
2. **Status.** Save the output; it is what every later step is compared with.
   ```sh
   psql -X -A -t -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/status.sql | tee workspace-before.txt
   ```
   Expect `released_core_installed|true`, `workspace_installed|false`, `pool_platform_functions|32` and
   `functions_callable_without_sign_in|0`.
3. **Predeployment** (database only; the site still serves the released frontend, which keeps working).
   ```sh
   psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/predeploy.sql
   psql -X -A -t -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/status.sql | tee workspace-after-predeploy.txt
   ```
   The first command ends with `COMMIT` after the notices `reviewed "baseline" state`, `reviewed "installed" state` and
   `existing application rows unchanged`. In the second, the fifteen existing tables have the values of
   `workspace-before.txt`; the six `pool_platform_workspace_*` tables read `0:d41d8cd98f00b204e9800998ecf8427e`;
   `workspace_installed|true`, `workspace_functions_a_browser_can_call|11`, `pool_platform_functions|51`.
4. **Data API.** Refresh its schema cache so it sees the new functions, exactly as in step 4 of the released runbook,
   and confirm its settings are what they were.
5. **Check the released frontend still works** with the designated accounts, before anything is published: sign in as
   a commissioner and as a participant; pools, entries, picks and standings are there; an invitation can be issued.
6. **Publish the reviewed build** as in step 5 of the released runbook, keeping the previous deploy available.
7. **Smoke test** with the designated accounts, on the live site: the released runbook's smoke test, and then
   - the commissioner opens the Workspace sections and invites a designated verified account's address to the View only
     role: the page says nothing is sent, so the commissioner tells that person to sign in with that address (the
     system sends no email); nothing is granted yet and the account is offered the invitation, never the pool; it signs
     in, accepts, and then sees the pool and can change nothing;
   - the role is changed to Roster assistant: that account renames a designated test entry with a reason, issues and
     withdraws an invitation, and still cannot record a score or manage roles;
   - the role is removed: that account's open page loses the pool without a reload by hand;
   - a season at its 512th active entry refuses another entry and a reactivation with a clear message, and takes both
     again after one entry is made inactive (on a designated test season only, never a real one);
   - at 375, 390 and 430 CSS px the Workspace has no sideways scrolling.

## Going back

- **The site.** Publish the previous deploy again. The released frontend never calls a Workspace function and works
  against the new schema (the rehearsal asks it the same questions before and after), so the schema can stay.
- **The database, without destroying anything.** If a Workspace function or one of the 10 replaced bodies must go:
  ```sh
  psql -X -v expected_project="$COMMERCIAL_PROJECT" -v expected_branch="$COMMERCIAL_BRANCH" -f ops/release/workspace/close-workspace.sql
  ```
  The released functions answer again, pool roles open nothing, and every staff assignment, pool role invitation and
  audit record is kept. `reopen-workspace.sql` returns to the installed state when the cause is understood. Afterwards
  `psql … -v state=closed -f ops/release/workspace/verify.sql` (the same two `-v` identifiers) proves the schema is
  exactly the reviewed closed state, and `status.sql` shows no row of any table changed.

  **The 512-entry limit survives a close.** The one function that does not simply return to its released body is
  `pool_platform_create_entry`: it becomes the released body plus the capacity guard (`closed-functions.sql`), so a season
  still cannot take a 513th active or eliminated entry (`entry_limit_reached`) and the standings cannot be broken by a
  close. Everything else about it is as released: who may call it (a commissioner of the pool's tenant: a pool role opens
  nothing while closed), what it accepts and what it answers, so the released frontend works as it did (the released page
  shows its generic "The request could not be completed" for the one new refusal, the integrated page its own message).
  The guard begins with the Workspace's isolation rule (below), counts entries the way the standings do (`active` and
  `eliminated`; `inactive` and `archived` do not count) and takes the same per-season lock as the Workspace's function, so
  creations are counted one after another and a creation in flight across a close or a reopen is one place in one queue. It reads only released tables and functions:
  no Workspace table or function is needed for it to hold. Reactivating an inactive entry, the other way a season grows,
  is the Workspace's `update_entry`, which no browser can call while closed.

  **What a close still costs:** an entry made while closed has no creator on record, as none made before the Workspace
  existed (`pool_platform_workspace_entry_created` is not written); pool roles and their invitations are frozen (pending
  invitations cannot be accepted or withdrawn while closed, and keep their expiry, so one may lapse before the Workspace is
  reopened and need to be made again); the Workspace pages are refused. A season that is already over 512 stays as it is
  and can only shrink; no script here changes an entry. **At 512 while closed, no browser can free a place**: the released
  page offers no way to deactivate an entry, and the integrated page's advice to deactivate one needs the Workspace's roster,
  which a close takes away. Reopen the Workspace to deactivate an entry from its roster; changing an entry's status as the
  owner role is a separate decision of the owner, not part of these scripts.

  **Isolation level: `READ COMMITTED` only, where a place would be taken.** The count is made under the statement's snapshot,
  taken after the season's lock. At `READ COMMITTED`, the database default and what nothing in this repository's client
  changes (it posts a plain RPC call), every statement takes a new snapshot, so a creation that waited for the lock sees the
  previous one's commit and creations are counted one after another. A client transaction at `REPEATABLE READ` or
  `SERIALIZABLE` keeps the snapshot of its first query, taken before it waited, and could count the season as it was and take
  a place that is gone: two creations both took the last place and the season held 513 (reproduced at `REPEATABLE READ` on
  PostgreSQL 17.12 and 18.7, with the Workspace open and closed, for a creation, and open, for a reactivation). `SERIALIZABLE`
  is no safer: behind a creation that ran at `READ COMMITTED`, as every other client does, a `SERIALIZABLE` request was
  admitted as well and the season held 513 (observed on 17.12); PostgreSQL's own serialization failure stopped it only when
  both sessions ran at `SERIALIZABLE` (also observed), which protects nothing against the rest. So the Workspace's `create_entry`, the closed-state
  `create_entry` and the reactivation in the Workspace's `update_entry` (the one change that takes a place) each begin with
  the same statement, after the authority check and before anything is locked or written:
  `IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'unsupported_isolation_level'`.
  Every level but `READ COMMITTED` is refused with that name, `READ UNCOMMITTED` too (PostgreSQL runs it as `READ COMMITTED`
  but reports it by its own name, and the one level that is proved is the one that is allowed). Nothing was written, so a
  refused request changed nothing; a caller who may not add an entry is still told `commissioner_required`, and invalid input
  is still told as invalid, at any level; a rename and a deactivation, which take no place, are not asked about their level.
  **Why a refusal is enough, and no table, lock or counter was added:** the limit is at risk only where a statement can count
  with a snapshot older than a commit it waited for, and that exists only above `READ COMMITTED`. A transaction's level is
  fixed by its first query (`SET TRANSACTION ISOLATION LEVEL must be called before any query`) and a function cannot set it
  (`parameter "transaction_isolation" cannot be set locally in functions`), so the value the check reads is the level the
  count would run under. The concurrency tests run the choreography that exposed the defect (a transaction at the level named
  takes its snapshot, then waits behind a creation that takes the last place) at every level, open and closed, and at
  `READ COMMITTED` the late request is told `entry_limit_reached` with 512 entries. **What the hosted Data API does about
  isolation was not checked.** Should it run requests above `READ COMMITTED`, adding or reactivating an entry would be
  refused at once with `unsupported_isolation_level` (the integrated page says that entries cannot be added through this
  connection and nothing was changed; the released page shows its generic "The request could not be completed"), and never
  admitted past 512: it fails closed. The signed-in acceptance of adding an entry on the hosted site would show it. A database
  built from the earlier six-file bundle lacks the rule, and `verify.sql` refuses it, naming the function: rebuild it from this
  bundle.

  **Known limit of the guard, shared with the Workspace's own function** (it is the same statements), found by independent
  review and left as it is because changing it means changing more of the Workspace migration:
  - *Authority and the season's status are decided when the call starts.* A creation queued behind the season's lock is not
    decided again when its turn comes, so a role removed, or a season completed, while it waits does not stop it (as in the
    Workspace function, and, between its check and its insert, in the released one).

  **A close or a reopen can stop on a lock.** Like the predeployment, each waits at most 5 seconds for each lock it takes on
  the application tables. If a write transaction (a creation in progress, say) holds one longer, the script stops with
  `canceling statement due to lock timeout`; it is one transaction, so nothing was applied (`verify.sql` shows the state),
  and it is safe to run again once that write has finished. While it waits, writers to those tables queue behind it, for at
  most those 5 seconds.

  **A Workspace closed by an earlier revision of this script** (released `create_entry`, no guard) is not the reviewed
  closed state: `verify.sql` with `state=closed` and `reopen-workspace.sql` both refuse it, naming `pool_platform_create_entry`.
  Run `close-workspace.sql` again, which brings it to the reviewed state, and then reopen if wanted. Check the active
  count of every season (`active` plus `eliminated`, per season) before leaving a Workspace in that older state in use.
- **The database, removed.** `remove-workspace.sql`, only while no Workspace table holds a row. Once a role has been
  assigned there is audit history, which is kept for good: close the Workspace instead. Removal returns the exact
  released schema, whose `pool_platform_create_entry` has no capacity guard (as on production today): it is for a
  predeployment nobody has used, not a place to leave a live pool.
- A restore from the backup is the owner's separate decision and is not part of these scripts.

## Backups and restores

Step 1 needs a current encrypted backup and a verified isolated restore. This branch carries no backup tool, and
which arrangement that is for Commercial is the owner's decision. What is known, from a synthetic drill on
2026-11-25 (disposable local PostgreSQL 18, throwaway key, recorded in `../WORKSPACE-INTEGRATION-CHECKPOINT.md`):

- The repository's portable Commercial backup (`pool-platform/ops/backup` on `feat/commissioner-workspace-20261117`,
  not on this branch, never run against Neon) backed up and restored a database with the first four of these migrations
  unmodified (the fifth and sixth were added after that drill and have not been through it): every table's rows, the grants, row-level security, triggers and functions came back identical, the
  audit tables were still append-only on the restored copy, and its comparison reported each of ten deliberately
  injected losses.
- By its own script, that tool's read-only role is granted the tables that exist when the role is created. Create or
  re-create the role after `predeploy.sql`, or the next backup stops with `permission denied` on the six new tables.
- A backup leaves the identity provider out, rightly. On a restored copy the Workspace roster, staff list and result
  history cannot be read until identities are linked again (they name people from `neon_auth`). That re-link has not
  been rehearsed against a real Neon Auth backend. Pool role invitations name an email address and not an identity: a
  restored invitation is accepted by whoever signs in with that verified address.
- A dump taken without privileges (`pg_dump --no-acl`, the format of the retired legacy script) restores functions that
  PUBLIC can execute. After any restore, run `verify.sql`: it refuses such a copy.

## What the rehearsal proves, and what it does not

`tests/workspace-release-rehearsal.test.mjs` runs these scripts with `psql`, as the owning role, on a disposable
PostgreSQL shaped like the live database after the released predeployment, for both invitation states, on
PostgreSQL 18 and 17 in CI: target and baseline refusals, an unreviewed default privilege rolling everything back, the
predeployment with every existing row unchanged, the released frontend's calls answering as before, tenant and role
isolation for every Workspace function, pool roles by invitation with the real identity helpers (only the invited,
verified, code-signed-in account accepts; password-only, unverified and other accounts are all told the same thing; an
invitation is used once), canonical UTC kickoffs still required for final scores, audit tables that their own owner
cannot rewrite, and close, reopen and removal (from the installed and from the closed Workspace). It also proves the 512-entry limit through a close: with the Workspace
open, closed and reopened, a season at 510, whether active or in setup, takes exactly two more entries (eliminated entries
counting, inactive and archived not, and the entries of another season of the same pool not), refuses the next, still
answers its standings, as the released body would not at 513, and every kind of caller is answered as the released or Workspace function answers
them; with every Workspace table and function dropped, the closed-state body still holds the limit (and the Workspace
body, as a control, cannot add an entry at all); and, on real concurrent sessions, simultaneous creations (and, with the
Workspace open, reactivations) never outgrow 512, open and closed, and while a close or a reopen runs with creations in flight, with callers
who may not add entries refused at once and not queued behind the season's lock. It also runs the isolation choreography above, open and closed: at `REPEATABLE READ` and `SERIALIZABLE` a request that
took its snapshot before waiting behind the creation of the last place is refused, the season holds 512, and the same request
at `READ COMMITTED` is told the season is full; the sequential subtest asks every level of every kind of caller. Whether a defect in the guard would be
noticed was checked by breaking it thirteen ways, and the isolation rule five more (see the checkpoint). `tests/workspace-capacity-concurrency.test.mjs`
(opt-in: `POOL_PLATFORM_TEST_CAPACITY=1`, run by CI's SQL fixtures job) starts requests together on the Workspace open and
proves the 512 limit holds when creations, reactivations and deactivations arrive at once.

It does not prove anything about the hosted services. Before a production release these remain, each needing the
owner: the same `status.sql` read against the real target (the baseline check will refuse a production schema that is
not the released one); a rehearsal of `predeploy.sql` on a Neon branch of production; signed-in checks of the
integrated site with real Neon Auth sessions on a protected preview; and the physical iPhone checks of the released
runbook.

## When a migration is added or changed

Add it to `WORKSPACE_MIGRATIONS` in `scripts/build-workspace-release.mjs`, rebuild the bundle, and re-record what
`verify-schema.sql` expects from a database the rehearsal built (never from production):

```sql
SELECT jsonb_pretty(jsonb_object_agg(p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
  encode(sha256(convert_to(concat_ws(E'\n',l.lanname,p.prosecdef::text,p.provolatile::text,pg_get_function_result(p.oid),
    COALESCE(array_to_string(p.proconfig,','),''),p.prosrc),'UTF8')),'hex')))
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
WHERE n.nspname='public' AND p.proname LIKE 'pool\_platform\_%';
```

`core-functions.sql` and `workspace-functions.sql` are `pg_get_functiondef` of the ten replaced functions before and
after the migrations. Review every changed value: the rehearsal fails until the scripts, the recorded fingerprints and
the three schema fingerprints in the test agree again.

`closed-functions.sql` is the one body of the closed state that is neither of those. Changing it changes the closed
state's fingerprint of `pool_platform_create_entry` (`v_closed` in `verify-schema.sql`) and the closed catalog fingerprint
in the rehearsal, and `npm test` fails until they are re-recorded: the first is the query above, run on a database that
`close-workspace.sql` left closed (or `tests/workspace-release-manifest.test.mjs` shows what it expects, computed from the
file). Removing the capacity block from it must leave exactly the released body in `core-functions.sql`, and its guard
statements (the isolation rule, the lock, the count) must stay character for character those of the Workspace body: both are
checked without a database. The same goes for the Workspace's own `create_entry`, whose fingerprint (`v_workspace`) and the
copy in `workspace-functions.sql` move with the migration, and for the reactivation in its `update_entry`.
