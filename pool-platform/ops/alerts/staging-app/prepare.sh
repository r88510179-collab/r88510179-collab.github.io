#!/usr/bin/env bash
# Builds the reviewed Commercial app for the hosted staging site (README.md), ready to upload: pool-platform/ exactly as
# it is at a commit, built here with the staging values only (the isolated QA backend, synthetic pools), checked to name
# no production system, with this folder's netlify.staging.toml (from the same commit) as its netlify.toml. Nothing is
# uploaded here. Usage: pool-platform/ops/alerts/staging-app/prepare.sh <commit> <empty directory>
set -euo pipefail
commit="${1:?commit}"; out="${2:?output directory}"
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
full="$(git -C "$root" rev-parse --verify "$commit^{commit}")"
[[ -d "$out" && -z "$(ls -A "$out")" ]] || { echo 'The output directory must exist and be empty' >&2; exit 1; }
git -C "$root" archive --format=tar "$full" pool-platform | tar -x -C "$out" --strip-components=1
cp "$out/ops/alerts/staging-app/netlify.staging.toml" "$out/netlify.toml"
echo "$full" > "$out/STAGING_COMMIT"

# The browser's build values; the functions' values are the site's variables (README.md).
STAGING_DATA_URL='https://ep-polished-dawn-bdd4qwyw.apirest.c-8.us-east-2.aws.neon.tech/neondb/rest/v1'
(cd "$out" && env -u POOL_PLATFORM_AUTH_URL POOL_PLATFORM_MODE=live POOL_PLATFORM_DATA_URL="$STAGING_DATA_URL" \
  POOL_PLATFORM_DEFAULT_POOL_SLUG=c99-synthetic-alpha-pickem bash -c 'npm ci --no-audit --no-fund >/dev/null && npm run --silent build && node scripts/netlify-headers.mjs' >/dev/null)

# The output names the staging backend and nothing of production (Commercial production: project fancy-brook-65396623,
# branch br-hidden-darkness-b55g0j83, endpoint ep-still-recipe-b5g7680z).
grep -q "$STAGING_DATA_URL" "$out/dist/platform-config.js" || { echo 'platform-config.js does not name the staging Data API' >&2; exit 1; }
grep -q "connect-src 'self' https://ep-polished-dawn-bdd4qwyw.apirest.c-8.us-east-2.aws.neon.tech;" "$out/dist/_headers" \
  || { echo 'the CSP does not allow exactly the staging Data API' >&2; exit 1; }
if grep -rlE 'ep-still-recipe-b5g7680z|br-hidden-darkness-b55g0j83|fancy-brook-65396623' "$out/dist" "$out/netlify.toml"; then
  echo 'the staging build names a production system' >&2; exit 1
fi
rm -rf "$out/node_modules"
(cd "$out/dist" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) > "$out/STAGING_DIST.sha256"
echo "Built pool-platform at $full for staging in $out: $(wc -l < "$out/STAGING_DIST.sha256") files in dist, functions: $(ls "$out/netlify/functions" | tr '\n' ' ')"
