# Mac setup for G2 and W1 — one command, safe to run again

Optional: G2 and W1 also run without a Mac, in a Codespace and on a GitHub-hosted runner (`CLOUD-OPERATIONS.md`).

Paste this into Terminal on the Mac (it needs Homebrew; everything else it installs or checks itself):

```sh
command -v brew >/dev/null || { echo 'Install Homebrew first (https://brew.sh), then run this again.'; false; } && { command -v gh >/dev/null || brew install gh; } && { gh auth status >/dev/null 2>&1 || gh auth login --web --git-protocol https; } && { [ -d ~/pool-platform-ops/.git ] || gh repo clone r88510179-collab/commercial-v1-audit-sandbox ~/pool-platform-ops -- --branch ccr-f3d65e2c-j6t9zd; } && /bin/bash ~/pool-platform-ops/pool-platform/ops/mac/setup.sh
```

Run the same command again at any time: it brings the checkout up to date (fast-forward only), skips what is done,
and reports what is still open. It never performs a production export.

## What it does, in order

| Step | What happens | Pauses for you |
| --- | --- | --- |
| Checkout and tools | `~/pool-platform-ops` (this repository, branch `ccr-f3d65e2c-j6t9zd`); node, gh, age and the PostgreSQL 18 client (`libpq`) from Homebrew, only if missing | the GitHub sign-in, if gh is not signed in |
| W1 configuration | `~/.config/pool-platform/commercial-backup.json` (mode 600): the keeper's public key, the "Commercial Pool Backups" folder (found in Google Drive for desktop), the PostgreSQL tools, requests from your GitHub login | the keeper's age **public** key, once (a private key is refused and not kept) |
| G2 browser tools | `playwright@1.63.0` and Chromium in `~/g2-playwright` | — |
| Docker | starts Docker Desktop if it is installed and not running | its own first-start prompts, if any |
| Readiness | tools, Docker, folder, `~/.pgpass`, the hold record, phone requests; connects to no database | — |
| Rehearsal | the whole backup on synthetic data in a throwaway PostgreSQL 18: production's schema as it is today (the W1 export), then the final schema after W3 and C3 with the backup role updated after each. Once per version of the tooling | — |
| Phone requests | the request check becomes a task of the **existing** maintenance hook (`~/.config/smokke-maintenance/tasks.d`), which your maintenance runner calls about every 15 minutes. If the Mac has a runner that does not call the hook yet, it says so and names the one line; only if the Mac has **no** maintenance runner at all does it schedule the hook's monitor path itself | — |
| Production access | `pool_platform_backup` already exists in production (created 2026-11-28 with the reviewed `backup-role.sql`); the setup never creates it or changes its privileges. It checks the role read-only (catalogs only) when `~/.pgpass` has its line. Otherwise it asks for the password: paste one (from the Neon Console: Roles, Reset password), which is checked by connecting before it is written to `~/.pgpass`, or set a new one from the Mac, which changes only that role's password and needs `authorize-backup-password` and the `neondb_owner` password (used once, never stored; the new password is made on the Mac and kept only in `~/.pgpass`). After W3 and C3 it reports when the role needs the reviewed script again | the password, or your authorization for a new one |
| G2 | offered: the hosted Workspace acceptance (about 10 minutes) | the Netlify team login and three sign-ins, only if you answer `y` |
| Summary | what is done, what is open, and the hold state | — |

The production export stays refused until the hold record (smokke-dashboard `public/data/commercial-backup-hold.json`)
says AUTHORIZED; see `W1-COMMERCIAL-BACKUP.md`, "The hold".

## Rerunning and options

- `/bin/bash ~/pool-platform-ops/pool-platform/ops/mac/setup.sh --rehearse-again` rehearses even if this version passed.
- `--no-schedule` never schedules the monitor path, even on a Mac without a maintenance runner.
- Files it writes: the configuration and `mac-setup-state.json` in `~/.config/pool-platform`, the task in
  `~/.config/smokke-maintenance/tasks.d`, `~/g2-playwright`, `~/.pgpass` (one line, only once the password has worked),
  evidence in `~/pool-backups`. On a Mac without a runner also `~/.config/smokke-maintenance/monitor-path.sh` and
  `~/Library/LaunchAgents/com.smokke.maintenance.monitor-path.plist`.
