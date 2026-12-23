#!/usr/bin/env bash
# Build from an exported code tree and separately verified private inputs.
set -euo pipefail
cd "$(dirname "$0")"
target=${1:?reference or current}
inputs=${2:?absolute directory containing the locked bundles}
tag=${3:?new image tag}
case "$target" in reference|current) ;; *) exit 2 ;; esac
[[ "$inputs" = /* && "$tag" =~ ^[a-z0-9./_-]+:[a-zA-Z0-9_.-]+$ ]]
base=agentos-build-input:managed-host-v1
test "$(docker image inspect "$base" --format '{{.Id}}')" = sha256:11568801a65ae1e47cc0f402662b1a9501816e100582b10e8c21e801657a8b34
if docker image inspect "$tag" >/dev/null 2>&1; then echo "Existing tag: $tag" >&2; exit 1; fi
ctx=$(mktemp -d)
trap 'rm -rf "$ctx"' EXIT
mkdir "$ctx"/{inputs,drop}
cp Dockerfile seed-plugins.mjs link-ui.mjs extract.py addons.mjs ../{profile,reply-language}.mjs "$ctx/"
cp ../../../native/system/packages/entry/src/main.c "$ctx/landlock.c"
cp drop/{client.js,index.js,package.json,configure.mjs,handler.mjs,safe.py,sandbox.mjs,worker.mjs} "$ctx/drop/"
cp core.sha256 addons.sha256 "$ctx/inputs/"
cp "$inputs/core.tgz" "$ctx/inputs/"
if [[ "$target" = current ]]; then
  cp ../catalog.mjs ../live-catalog.mjs install-composer.mjs install-upload.mjs install-compaction.mjs install-startup.mjs credential-owner.mjs "$ctx/"
  for entry in client index; do
    cp "../../../packages/client/file-upload/lib/$entry.js" "$ctx/upload-$entry.js"
  done
  for ui in attachment conversation; do
    cp "../../../packages/client/ui-$ui/lib/client.js" "$ctx/$ui.js"
  done
  while read -r digest name; do
    [[ "$name" =~ ^hqzyai-dsh-ai-[a-z]+-[0-9.]+\.tgz$ ]]
    cp "$inputs/$name" "$ctx/inputs/"
  done <addons.sha256
fi
chmod 755 "$ctx/drop"
chmod 644 "$ctx"/*.{mjs,py,c} "$ctx/drop/"*
docker build --network=none --pull=false --platform linux/amd64 --target "$target" --tag "$tag" "$ctx"
docker image inspect --format '{{.Id}}' "$tag"
