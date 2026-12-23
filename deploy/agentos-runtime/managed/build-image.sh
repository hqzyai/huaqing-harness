#!/usr/bin/env bash
# Print only the verified short image name on stdout.
set -euo pipefail
if [[ $# == 2 && $1 == --tag-only ]]; then
  id=$2
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
else
  [[ $# == 1 ]] || { echo 'Usage: build-image.sh /staged/context' >&2; exit 2; }
  ctx=$(cd "$1" && pwd)
  revision=$(cat "$ctx/revision")
  [[ "$revision" =~ ^[0-9a-f]{40}$ ]]
  managed="$ctx/src/deploy/agentos-runtime/managed"
  (cd "$ctx" && sha256sum -c runtime.sha256 >&2)
  runtime=$(cat "$managed/runtime-revision")
  [[ "$runtime" =~ ^[0-9a-f]{40}$ ]]
  id=$(docker build --quiet --platform linux/amd64 \
    --build-arg "NODE_IMAGE=${NODE_IMAGE:-node:24.22.3-bookworm}" \
    --build-arg "RUNTIME_COMMIT=$runtime" --build-arg "SOURCE_COMMIT=$revision" -f "$managed/Dockerfile" "$ctx")
  test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = "$revision"
  echo "Built $id from Harness $revision and AgentOS $runtime" >&2
  bash "$managed/accept.sh" "$id" "$ctx/agentos/checks" >&2
fi
id=$(docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$id")
[[ "$id" =~ ^sha256:([0-9a-f]{64})\ linux/amd64$ ]] || { echo 'Expected a linux/amd64 image ID' >&2; exit 1; }
hex=${BASH_REMATCH[1]}
tag="hqzyai/agentos-agent-harness:${hex:0:12}-amd64"
existing=$(docker image ls --no-trunc --quiet --filter "reference=$tag")
if [[ -n "$existing" && "$existing" != "sha256:$hex" ]]; then
  echo "Refusing to replace $tag with a different SHA-256" >&2
  exit 1
fi
docker image tag "sha256:$hex" "$tag"
[[ $(docker image inspect --format '{{.Id}}' "$tag") == "sha256:$hex" ]]
echo "$id" >&2
echo "$tag"
