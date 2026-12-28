#!/usr/bin/env bash
# Export committed application sources. The private inputs travel separately from Git.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
managed=deploy/agentos-runtime/managed
local_recipe=false
if [[ ${1:-} == --local-recipe ]]; then
  local_recipe=true
  shift
fi
flavor=clean
case ${1:-} in
  --clean) shift ;;
  --with-plugins) flavor=managed; shift ;;
esac
if [[ $# != 3 ]]; then
  echo "Usage: build.sh [--local-recipe] [--clean|--with-plugins] /agentos/repo /private/inputs /new/context" >&2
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
if $local_recipe; then
  test -z "$(git status --porcelain -- . ':!deploy/agentos-runtime/managed/' ':!deploy/agentos-runtime/README.*')"
else
  test -z "$(git status --porcelain)"
fi
test "$(git ls-remote --exit-code origin refs/heads/feat/xasp-custom | cut -f1)" = "$(git rev-parse origin/feat/xasp-custom)"
git merge-base --is-ancestor origin/feat/xasp-custom "$revision"
mkdir "$ctx"
mkdir "$ctx"/{src,agentos,inputs}
git archive "$revision" -- . ':!apps/desktop/.env*' | tar -xf - -C "$ctx/src"
git -C "$agentos" archive "$runtime" -- deploy/managed_assets.py \
  deploy/harness-runtime/{assets,managed,observe,events,install,single-skills,managed.test,image.test,single-skills.test,repair.test}.mjs \
  deploy/harness-runtime/{experts,skill_install}.py | tar -xf - -C "$ctx/agentos"
cp -R "$ctx/src/$managed" "$ctx/recipe"
if $local_recipe; then
  # Keep the compiled source tree identical to HEAD. Stage only reviewed recipe paths.
  (
    cd "$managed"
    mkdir -p "$ctx/recipe/clean"
    { git ls-files -- .; printf '%s\n' clean/{seed-profile.mjs,npm-smoke.cjs} core-local.sha256; } |
      while read -r path; do
        [[ -f "$path" && ! -L "$path" ]]
        cp "$path" "$ctx/recipe/$path"
      done
  )
fi
managed="$ctx/recipe"
test "$(cat "$managed/runtime-revision")" = "$runtime"
(cd "$ctx" && find recipe -type f | LC_ALL=C sort | while read -r file; do shasum -a 256 "$file"; done > recipe.sha256)
mkdir "$ctx/agentos/checks"
mv "$ctx"/agentos/deploy/harness-runtime/*.test.mjs "$ctx/agentos/checks/"
(
  cd "$ctx/agentos/deploy/harness-runtime"
  git apply --check --whitespace=error "$managed/recognition-relay.patch"
  cp managed.mjs "$ctx/agentos/checks/managed.mjs"
  cd "$ctx/agentos/checks"
  git apply --whitespace=error "$managed/recognition-relay.patch"
  shasum -a 256 managed.mjs > files.sha256
  (cd ../deploy/harness-runtime && shasum -a 256 assets.mjs single-skills.mjs skill_install.py events.mjs observe.mjs install.mjs
    shasum -a 256 experts.py | sed 's@  experts.py@  /opt/harness-runtime/experts.py@'
    shasum -a 256 ../managed_assets.py | sed 's@  ../managed_assets.py@  /opt/agentos-assets.py@') >> files.sha256
  grep '  agentos-config$' "$managed/core.sha256" | sed 's@  agentos-config@  /usr/local/bin/agentos-config@' >> files.sha256
)
(cd "$ctx" && shasum -a 256 recipe/runtime-revision \
  agentos/deploy/managed_assets.py agentos/deploy/harness-runtime/*.{mjs,py} agentos/checks/files.sha256 agentos/checks/*.test.mjs > runtime.sha256)
if [[ $flavor == clean ]]; then
  cp "$inputs/agentos-config" "$ctx/inputs/"
  (cd "$ctx/inputs" && grep '  agentos-config$' "$managed/core.sha256" | shasum -a 256 -c -)
  # Acceptance fixtures are mounted read-only after the build, never installed into a runtime layer.
  grep '  hqzyai-dsh-ai-recognition-' "$managed/addons.sha256" > "$ctx/agentos/checks/recognition.sha256"
  for lock in "$ctx/agentos/checks/recognition.sha256" "$managed/knowledge.sha256"; do
    read -r hash file < "$lock"
    [[ $hash =~ ^[a-f0-9]{64}$ && $file =~ ^[a-z0-9.-]+$ ]]
    cp "$inputs/$file" "$ctx/agentos/checks/"
    (cd "$ctx/agentos/checks" && shasum -a 256 -c "$lock")
  done
else
  if $local_recipe && [[ -x "$agentos/apps/bff/.venv/bin/python" ]]; then
    mkdir "$ctx/bff"
    git -C "$agentos" archive "$runtime" -- apps/bff/src/agentos_bff | tar xf - -C "$ctx/bff"
    "$agentos/apps/bff/.venv/bin/python" -IB "$managed/skill-fixture.py" "$ctx/bff/apps/bff/src" > "$ctx/agentos/checks/skill.json"
  fi
  core=core.sha256
  if $local_recipe && (cd "$inputs" && shasum -a 256 -c "$managed/core-local.sha256" >/dev/null 2>&1); then
    core=core-local.sha256
  fi
  printf '%s\n' "$core" > "$ctx/core-lock"
  for lock in "$managed/$core" "$managed"/{addons,knowledge}.sha256; do
    while read -r hash file; do
      [[ $hash =~ ^[a-f0-9]{64}$ && $file =~ ^[a-z0-9.-]+$ ]]
      cp "$inputs/$file" "$ctx/inputs/"
    done < "$lock"
    (cd "$ctx/inputs" && shasum -a 256 -c "$lock")
  done
fi
# Use the same verified Debian font package for clean and preinstalled profiles.
read -r _ fonts < "$managed/fonts.sha256"
[[ "$fonts" =~ ^fonts-noto-cjk_[a-z0-9.+-]+_all[.]deb$ ]]
if [[ -f "$inputs/$fonts" ]]; then
  cp "$inputs/$fonts" "$ctx/inputs/"
else
  curl --proto '=https' --fail --show-error --silent --retry 3 --max-time 300 \
    "https://deb.debian.org/debian/pool/main/f/fonts-noto-cjk/$fonts" -o "$ctx/inputs/$fonts"
fi
(cd "$ctx/inputs" && shasum -a 256 -c "$managed/fonts.sha256")
printf '%s\n' "$flavor" > "$ctx/flavor"
chmod -R a+rX "$ctx/src" "$ctx/agentos" "$ctx/recipe"
printf '%s\n' "$revision" > "$ctx/revision"
(cd "$ctx" && shasum -a 256 flavor >> runtime.sha256)
echo "Staged Harness $revision ($flavor) with AgentOS $runtime"
