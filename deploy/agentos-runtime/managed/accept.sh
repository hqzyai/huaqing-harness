#!/usr/bin/env bash
# Test the final image without production mounts, credentials or network.
set -euo pipefail
cd "$(dirname "$0")"
id=${1:?image ID}
run_isolated() {
  local source=$1
  shift
  docker run --rm -i --pull=never --network none \
    --tmpfs /opt/data:rw,exec,nosuid,nodev,mode=1777,size=2g \
    --entrypoint node "$id" - "$@" < "$source"
}
run_isolated recognition-smoke.cjs
run_isolated smoke.cjs knowledge
run_isolated smoke.cjs knowledge '' upgrade
run_isolated smoke.cjs knowledge '' opt-out
run_isolated boot-smoke.cjs
