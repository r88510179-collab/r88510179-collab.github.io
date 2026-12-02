#!/bin/bash
# Sets this Mac up for G2 and W1, and is safe to run again: the one command in ops/release/MAC-SETUP.md clones this
# repository and runs this file; afterwards the same command, or this file, brings everything up to date.
#
# Here: macOS and Homebrew, this checkout brought up to date (fast-forward only; local changes are never discarded),
# and the tools that are missing (node, gh, age, PostgreSQL 18 client). Then ops/mac/setup.mjs, which asks only for a
# GitHub sign-in, the keeper's public key, Docker's first start and, if you type it, authorization of a production
# change. Nothing here exports production data or changes production.
set -u
BRANCH="${POOL_PLATFORM_OPS_BRANCH:-ccr-f3d65e2c-j6t9zd}"
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
say() { printf '%s\n' "$*"; }

if [ "$(uname -s)" != Darwin ] && [ "${POOL_PLATFORM_SETUP_ALLOW_NON_MAC:-}" != 1 ]; then
  say "This setup is for macOS."
  exit 64
fi
for brew in /opt/homebrew/bin/brew /usr/local/bin/brew; do
  if [ -x "$brew" ]; then eval "$("$brew" shellenv)"; break; fi
done
if ! command -v brew >/dev/null 2>&1; then
  say "Homebrew is needed first: install it from https://brew.sh (it asks for your Mac password), then run the same command again."
  exit 69
fi

# Up to date with its branch, by fast-forward only.
if [ "${POOL_PLATFORM_SETUP_NO_UPDATE:-}" != 1 ] && git -C "$repo" fetch --quiet origin "$BRANCH" 2>/dev/null; then
  if [ -n "$(git -C "$repo" status --porcelain 2>/dev/null)" ] || ! git -C "$repo" merge-base --is-ancestor HEAD FETCH_HEAD 2>/dev/null; then
    say "Note: this checkout has local changes or has moved away from $BRANCH; it is used as it is."
  elif [ "$(git -C "$repo" rev-parse HEAD)" != "$(git -C "$repo" rev-parse FETCH_HEAD)" ]; then
    say "Updating this checkout to the latest $BRANCH"
    git -C "$repo" merge --quiet --ff-only FETCH_HEAD && exec /bin/bash "$here/setup.sh" "$@"
  fi
fi

# The tools, installed only when missing (a newer one already on the Mac is kept).
need() { # need <command> <formula> [minimum major version, for node]
  if command -v "$1" >/dev/null 2>&1; then
    if [ -z "${3:-}" ] || [ "$("$1" --version 2>/dev/null | sed -E 's/^v?([0-9]+).*/\1/')" -ge "$3" ] 2>/dev/null; then return 0; fi
  fi
  say "Installing $2 with Homebrew"
  brew install "$2" || { say "Could not install $2; run the same command again later."; exit 69; }
}
need node node 22
need gh gh
need age age
pg_major() { "$1" --version 2>/dev/null | sed -E 's/.*\) ([0-9]+).*/\1/'; }
libpq_bin="$(brew --prefix libpq 2>/dev/null)/bin"
if [ ! -x "$libpq_bin/pg_dump" ] || [ "$(pg_major "$libpq_bin/pg_dump")" -lt 18 ] 2>/dev/null; then
  say "Installing the PostgreSQL client (libpq) with Homebrew"
  if brew list --versions libpq >/dev/null 2>&1; then brew upgrade libpq; else brew install libpq; fi || { say "Could not install libpq."; exit 69; }
  libpq_bin="$(brew --prefix libpq)/bin"
fi
export PATH="$libpq_bin:$PATH"
exec node "$here/setup.mjs" "$@"
