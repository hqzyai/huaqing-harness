#!/usr/bin/env bash
# Print only the short image name on stdout. The build log retains the full ID.
set -euo pipefail
if [[ $# == 2 && $1 == --tag-only ]]; then
  id=$2
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 2
else
  ctx=${1:?path to staged managed Docker context}
  shift
  if [[ $# != 0 && ! ( $# == 2 && $1 == --target && ( $2 == current || $2 == reference ) ) ]]; then
    echo 'Only --target current|reference is supported' >&2
    exit 2
  fi
  id=$(docker build --quiet --network=none --pull=false --platform linux/amd64 "$@" "$ctx")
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
