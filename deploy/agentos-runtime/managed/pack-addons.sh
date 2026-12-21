#!/usr/bin/env bash
# Package only the two reviewed bundles from a pinned plugins revision.
set -euo pipefail
repo=$(cd "${1:?plugins repository}" && pwd)
out=$(cd "${2:?output directory}" && pwd)
rev=dc794703904d33fceb7737842e77d2002dc44723
test "$(tsc --version)" = "Version 5.9.3"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
export npm_config_cache="$stage/npm-cache"
git -C "$repo" archive "$rev" plugins/dsh-ai-observability plugins/dsh-ai-recognition | tar xf - -C "$stage"
cd "$stage/plugins/dsh-ai-observability"
tsc -p tsconfig.json
node scripts/build-client.mjs
npm pack --ignore-scripts --pack-destination "$out"
cd ../dsh-ai-recognition
node scripts/pack.mjs "$out"
