#!/usr/bin/env bash
# Pool Platform in a GitHub Codespace of this branch: what the Mac did, interactive, with no Mac.
#
#   bash pool-platform/ops/cloud/codespace.sh g2          G2 (W0): the hosted Workspace acceptance. The sign-in windows
#                                                         open in the codespace's desktop: Ports tab, port 6080, Open
#                                                         in Browser (password: vscode). You sign in; it does the rest.
#                                                         It asks for the three QA addresses unless G2_COMMISSIONER_EMAIL,
#                                                         G2_PARTICIPANT_EMAIL and G2_OUTSIDER_EMAIL (or the --...-email
#                                                         options after g2) give them.
#   bash pool-platform/ops/cloud/codespace.sh rehearsal   W1 rehearsal on synthetic data (both schema shapes). With the
#                                                         Codespaces secrets below it also stores the synthetic package
#                                                         in Drive, encrypted for your keeper key; without them, for a
#                                                         key made for the run and destroyed after it.
#   bash pool-platform/ops/cloud/codespace.sh production  W1 production export: the rehearsal first, then the export only
#                                                         while the hold record is AUTHORIZED, verified by a restore and
#                                                         stored in "Commercial Pool Backups". You type the confirmation;
#                                                         the backup asks for the backup role's password itself, after
#                                                         the rehearsal and only if the hold allows the export. The
#                                                         run's files are kept in memory and nothing is stored.
#
# Codespaces secrets (github.com/settings/codespaces, this repository only): OPS_READ_TOKEN, DRIVE_DROP_URL,
# DRIVE_DROP_KEY, POOL_BACKUP_AGE_RECIPIENT. Never POOL_BACKUP_PGPASSWORD: GitHub would put it in every terminal of the
# codespace; it is typed at the backup's own prompt and never passes through an environment variable.
#
# Free use: GitHub Free includes 120 core-hours and 15 GB-month of Codespaces storage a month; this 2-core codespace
# uses 2 core-hours an hour while it runs. Stop it when you are done, and delete it once G2 and W1 are done: a stopped
# codespace still uses storage. Each command installs only what it needs, the first time.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
app="$(cd "$here/../.." && pwd)"
PLAYWRIGHT_VERSION=1.63.0
pw="$HOME/g2-playwright"
pg="${POOL_PLATFORM_PG_BIN:-/usr/lib/postgresql/18/bin}"
# Secrets that nothing but the backup itself may see.
BACKUP_SECRETS=(OPS_READ_TOKEN DRIVE_DROP_URL DRIVE_DROP_KEY POOL_BACKUP_PGPASSWORD GITHUB_TOKEN GH_TOKEN)

usage() { echo "usage: bash pool-platform/ops/cloud/codespace.sh g2|rehearsal|production [G2 options]"; }
in_codespace() {
  if [ "${CODESPACES:-}" != "true" ]; then
    echo "This is for a GitHub Codespace (CODESPACES=true). On a Mac, use pool-platform/ops/mac/setup.sh."
    exit 64
  fi
}
no_stored_password() {
  if [ -n "${POOL_BACKUP_PGPASSWORD:-}" ]; then
    echo "POOL_BACKUP_PGPASSWORD is in this codespace's environment (a Codespaces secret?). Delete that secret at"
    echo "github.com/settings/codespaces and restart the codespace: the password is typed when it is needed, and only then."
    exit 64
  fi
}
playwright_ready() {
  if [ ! -x "$pw/node_modules/.bin/playwright" ]; then
    npm install --prefix "$pw" --no-save --no-audit --no-fund --ignore-scripts "playwright@$PLAYWRIGHT_VERSION"
  fi
  # Chromium and the system libraries it needs (Playwright installs those with sudo).
  "$pw/node_modules/.bin/playwright" install --with-deps chromium
}
# The run's working files (its password file, its key, the packages) are kept in memory only, and are gone with it.
memory_dir() {
  w1tmp="$HOME/.w1-run"
  mkdir -p "$w1tmp"
  if ! mountpoint -q "$w1tmp"; then
    sudo mount -t tmpfs -o "size=2g,mode=0700,uid=$(id -u),gid=$(id -g)" tmpfs "$w1tmp" || {
      echo "This codespace cannot keep the run's files in memory (mounting a tmpfs failed): nothing was run."
      exit 69
    }
  fi
  trap 'sudo umount "$w1tmp" 2>/dev/null || true' EXIT
  export RUNNER_TEMP="$w1tmp" TMPDIR="$w1tmp"
}
backup_tools_ready() {
  if ! "$pg/pg_dump" --version >/dev/null 2>&1 || ! command -v age >/dev/null 2>&1 || ! command -v age-keygen >/dev/null 2>&1; then
    sudo apt-get update -qq
    sudo apt-get install -y -qq --no-install-recommends postgresql-common ca-certificates age
    sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
    sudo apt-get install -y -qq --no-install-recommends postgresql-client-18
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running in this codespace: rebuild the container (Command Palette: Codespaces: Rebuild Container)."
    exit 69
  fi
}

case "${1:-}" in
  g2)
    in_codespace
    # Nothing G2 starts (npm, Playwright's installer, the browser) gets the backup's secrets.
    for name in "${BACKUP_SECRETS[@]}"; do unset "$name"; done
    playwright_ready
    export DISPLAY="${DISPLAY:-:1}"
    echo
    echo "Open the desktop now: Ports tab > port 6080 > Open in Browser > Connect (password: vscode)."
    echo "Keep port 6080 private (the default). The windows to sign in appear there."
    echo "Keep those windows at 100% zoom (no Ctrl and +/-, no Ctrl and the wheel, no pinch). To fit the desktop to"
    echo "your screen, use noVNC's side menu > Settings > Scaling mode: Local scaling."
    echo
    cd "$app"
    # The report shows account addresses and screenshots: it goes to the home folder, outside the git checkout, so it
    # cannot be committed by mistake (unless you pass your own --evidence).
    evidence=()
    case " ${*:2} " in *" --evidence "*) ;; *) evidence=(--evidence "$HOME/g2-evidence-$(date -u +%Y%m%dT%H%M%SZ)") ;; esac
    NODE_PATH="$pw/node_modules" node tests/e2e/hosted-workspace-acceptance.mjs "${evidence[@]}" "${@:2}"
    ;;
  rehearsal)
    in_codespace
    no_stored_password
    backup_tools_ready
    cd "$app"
    keeper=()
    [ -n "${POOL_BACKUP_AGE_RECIPIENT:-}" ] || keeper=(--ephemeral-keeper)
    PATH="$pg:$PATH" node ops/cloud/cloud-run.mjs --phase run "${keeper[@]}"
    ;;
  production)
    { set +x; } 2>/dev/null
    in_codespace
    no_stored_password
    for name in OPS_READ_TOKEN DRIVE_DROP_URL DRIVE_DROP_KEY POOL_BACKUP_AGE_RECIPIENT; do
      if [ -z "${!name:-}" ]; then
        echo "The Codespaces secret $name is not set for this repository (github.com/settings/codespaces); restart the"
        echo "codespace after adding it."
        exit 64
      fi
    done
    command -v gh >/dev/null || { echo "The GitHub CLI is missing: rebuild the container (it is part of the dev container)."; exit 69; }
    echo "W1 production export of Commercial. First the rehearsal on synthetic data (both shapes) and the synthetic package"
    echo "through the Drive drop; then, only while the hold record is AUTHORIZED, the backup asks for the password of"
    echo "pool_platform_backup, exports, restores and compares, and stores the package in \"Commercial Pool Backups\"."
    echo "Afterwards, delete this codespace."
    IFS= read -r -p "Type commercial-production-export to continue: " confirmation
    if [ "$confirmation" != "commercial-production-export" ]; then
      echo "Not confirmed: nothing was run."
      exit 64
    fi
    backup_tools_ready
    memory_dir
    cd "$app"
    status=0
    PATH="$pg:$PATH" node ops/cloud/cloud-run.mjs --phase run --operation production-export --confirm "$confirmation" || status=$?
    exit "$status"
    ;;
  *)
    usage
    exit 64
    ;;
esac
