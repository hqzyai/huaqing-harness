#!/usr/bin/env bash
# Print only the verified short image name on stdout.
set -euo pipefail
if [[ $# == 2 && $1 == --tag-only ]]; then
  id=$2
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
else
  [[ $# == 1 ]] || { echo 'Usage: build-image.sh /staged/context' >&2; exit 2; }
  # Build arguments and image metadata must never contain registry credentials.
  if [[ -n ${AGENTOS_HQZYAI_NPM_REGISTRY:-} && ! $AGENTOS_HQZYAI_NPM_REGISTRY =~ ^https?://[^@?#[:space:]]+$ ]]; then
    echo 'Expected a plain HTTP(S) URL for AGENTOS_HQZYAI_NPM_REGISTRY' >&2
    exit 2
  fi
  ctx=$(cd "$1" && pwd)
  revision=$(cat "$ctx/revision")
  [[ "$revision" =~ ^[0-9a-f]{40}$ ]]
  managed="$ctx/recipe"
  (cd "$ctx" && shasum -a 256 -c runtime.sha256 recipe.sha256 >&2)
  runtime=$(cat "$managed/runtime-revision")
  [[ "$runtime" =~ ^[0-9a-f]{40}$ ]]
  flavor=$(cat "$ctx/flavor")
  [[ $flavor == clean || $flavor == managed ]]
  recipe=$(shasum -a 256 "$ctx/recipe.sha256" | cut -d' ' -f1)
  core=core.sha256
  if [[ $flavor == managed ]]; then
    core=$(cat "$ctx/core-lock")
    [[ $core == core.sha256 || $core == core-local.sha256 ]]
  fi
  docker build --progress=plain --iidfile "$ctx/image-id" --platform linux/amd64 --target "$flavor" --build-arg "RECIPE_SHA=$recipe" --build-arg "CORE_LOCK=$core" \
    --build-arg "NODE_IMAGE=${NODE_IMAGE:-node:24.22.3-bookworm}" \
    --build-arg "AGENTOS_HQZYAI_NPM_REGISTRY=${AGENTOS_HQZYAI_NPM_REGISTRY:-}" \
    --build-arg "RUNTIME_COMMIT=$runtime" --build-arg "SOURCE_COMMIT=$revision" -f "$managed/Dockerfile" "$ctx" >&2
  id=$(cat "$ctx/image-id")
  test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = "$revision"
  test "$(docker image inspect --format '{{index .Config.Labels "com.hqzyai.dsh.recipe.sha256"}}' "$id")" = "$recipe"
  test "$(docker image inspect --format '{{index .Config.Labels "com.hqzyai.dsh.flavor"}}' "$id")" = "$flavor"
  echo "Built $id ($flavor) from Harness $revision and AgentOS $runtime" >&2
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
