#!/usr/bin/env bash
# Export only committed source trees. The private inputs travel separately from Git.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
if [[ $# != 3 ]]; then
  echo "Usage: build.sh /agentos/repo /private/inputs /new/context" >&2
  exit 2
fi
agentos=$1
inputs=$2
ctx=$3
[[ "$agentos" = /* && "$inputs" = /* && "$ctx" = /* ]]
revision=$(git rev-parse --verify HEAD)
runtime=$(cat deploy/agentos-runtime/managed/runtime-revision)
[[ "$runtime" =~ ^[0-9a-f]{40}$ ]]
test "$(git -C "$agentos" rev-parse --verify "$runtime^{commit}")" = "$runtime"
test "$(git branch --show-current)" = feat/xasp-custom
test -z "$(git status --porcelain)"
test "$(git ls-remote --exit-code origin refs/heads/feat/xasp-custom | cut -f1)" = "$(git rev-parse origin/feat/xasp-custom)"
git merge-base --is-ancestor origin/feat/xasp-custom "$revision"
mkdir "$ctx"
mkdir "$ctx"/{src,agentos,inputs}
git archive "$revision" -- . ':!apps/desktop/.env*' | tar -xf - -C "$ctx/src"
git -C "$agentos" archive "$runtime" -- deploy/managed_assets.py \
  deploy/harness-runtime/{assets,managed,observe,events,install,managed.test,image.test}.mjs | tar -xf - -C "$ctx/agentos"
managed="$ctx/src/deploy/agentos-runtime/managed"
mkdir "$ctx/agentos/checks"
mv "$ctx"/agentos/deploy/harness-runtime/*.test.mjs "$ctx/agentos/checks/"
(
  cd "$ctx/agentos/deploy/harness-runtime"
  git apply --check --whitespace=error "$managed/recognition-relay.patch"
)
(cd "$ctx" && shasum -a 256 src/deploy/agentos-runtime/managed/runtime-revision \
  agentos/deploy/managed_assets.py agentos/deploy/harness-runtime/*.mjs agentos/checks/*.test.mjs > runtime.sha256)
for lock in "$managed"/{core,addons,knowledge}.sha256; do
  while read -r hash file; do
    [[ $hash =~ ^[a-f0-9]{64}$ && $file =~ ^[a-z0-9.-]+$ ]]
    cp "$inputs/$file" "$ctx/inputs/"
  done < "$lock"
  (cd "$ctx/inputs" && shasum -a 256 -c "$lock")
done
chmod -R a+rX "$ctx/src" "$ctx/agentos"
printf '%s\n' "$revision" > "$ctx/revision"
echo "Staged Harness $revision with AgentOS $runtime"
