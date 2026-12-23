#!/usr/bin/env bash
# Run from the exported source tree. No production mounts, credentials or network.
set -euo pipefail
id=${1:?image ID}
checks=${2:?staged AgentOS checks directory}
checks=$(cd "$checks" && pwd)
cd "$(dirname "$0")"
runtime=$(cat runtime-revision)
test "$(docker image inspect --format '{{index .Config.Labels "com.hqzyai.agentos.harness-runtime.revision"}}' "$id")" = "$runtime"
isolated() {
  docker run --rm -i --pull=never --network none \
    --tmpfs /opt/data:rw,exec,nosuid,nodev,mode=1777,size=2g \
    --entrypoint node "$@"
}
run_isolated() {
  local source=$1
  shift
  echo "Running $source $*"
  isolated "$id" - "$@" < "$source"
}
run_isolated recognition-smoke.cjs
for suite in managed image; do
  echo "Running AgentOS $runtime $suite.test.mjs"
  isolated -w /opt/agentos-harness -e HARNESS_IMAGE_TEST=1 "$id" --input-type=module - < "$checks/$suite.test.mjs"
done
bff=$(docker image inspect --format '{{.Id}}' "${BFF_IMAGE:-hqzyai/agentos-server:xasp-$runtime}")
test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$bff")" = "$runtime"
echo "Packaging Skill with isolated BFF $bff"
fixture=$(docker run --rm -i --pull=never --network none --entrypoint /app/.venv/bin/python "$bff" -IB - < skill-fixture.py)
isolated -e "ROLLOUT_FIXTURE=$fixture" "$id" - < boot-smoke.cjs
run_isolated smoke.cjs knowledge
run_isolated smoke.cjs knowledge '' upgrade
run_isolated smoke.cjs knowledge '' opt-out
