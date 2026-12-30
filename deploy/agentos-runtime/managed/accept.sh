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
  docker run --rm -i --platform linux/amd64 --pull=never --network none \
    --tmpfs /opt/data:rw,noexec,nosuid,nodev,mode=0755,size=2g \
    --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=1g \
    --entrypoint node "$@"
}
run_isolated() {
  local source=$1
  shift
  echo "Running $source $*"
  isolated "$id" - "$@" < "$source"
}
isolated --user 1000:1000 -e HOME=/tmp "$id" - < office-smoke.cjs
isolated --user 1000:1000 "$id" -e '
  const assert = require("node:assert/strict");
  const { X509Certificate } = require("node:crypto");
  const { getCACertificates } = require("node:tls");
  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, "0");
  const extra = getCACertificates("extra");
  assert.equal(extra.length, 1);
  const ca = new X509Certificate(extra[0]);
  assert.equal(ca.ca, true);
  assert.equal(ca.fingerprint256.replaceAll(":", "").toLowerCase(), "aeb235cb80d3305656703e20ac6c76ba8e1f7eeb3025c7c9a4722f1ca0c40fc0");
  assert(getCACertificates("default").includes(extra[0]));
  assert(ca.validFromDate <= new Date() && ca.validToDate.getTime() > Date.now() + 30 * 86400000);
'
isolated -w /opt/agentos-harness "$id" -e '
  const fs = require("node:fs"), assert = require("node:assert/strict");
  assert.equal(process.env.NARB_DISABLE_NATIVE_CACHE, "1");
  for (const path of ["npm_install.py","dsh_npm_package.py","/opt/data/.agent"]) assert(!fs.existsSync(path));
  for (const path of ["/opt/data","/tmp"]) {
    const row = fs.readFileSync("/proc/mounts","utf8").split("\n").find(line=>line.split(" ")[1] === path);
    assert(row.split(" ")[3].split(",").includes("noexec"));
  }
  require("node:child_process").execFileSync("sha256sum", ["-c", "-"], {stdio:"inherit"});
' < "$checks/files.sha256"
flavor=$(docker image inspect --format '{{index .Config.Labels "com.hqzyai.dsh.flavor"}}' "$id")
isolated --user 1000:1000 -e HOME=/tmp "$id" - < clean/seed-profile.test.cjs
if [[ $flavor == clean ]]; then
  read -r _ file < <(grep '  hqzyai-dsh-ai-recognition-' addons.sha256)
  (cd "$checks" && grep '  hqzyai-dsh-ai-recognition-' "$OLDPWD/addons.sha256" | sha256sum -c -)
  isolated --mount "type=bind,source=$checks/$file,target=/recognition.tgz,readonly" \
    "$id" - clean < recognition-smoke.cjs
else
  run_isolated recognition-smoke.cjs
fi
for suite in managed image single-skills repair; do
  echo "Running AgentOS $runtime $suite.test.mjs"
  isolated -w /opt/agentos-harness -e HARNESS_IMAGE_TEST=1 -e AGENTOS_ISOLATED_SKILL_TEST=1 "$id" --input-type=module - < "$checks/$suite.test.mjs"
done
if [[ $flavor == clean ]]; then
  read -r _ file < knowledge.sha256
  (cd "$checks" && sha256sum -c "$OLDPWD/knowledge.sha256")
  isolated --mount "type=bind,source=$checks/$file,target=/fixture.tgz,readonly" \
    --mount "type=bind,source=$PWD/clean/npm-smoke.cjs,target=/npm-smoke.cjs,readonly" \
    -e AGENTOS_HQZYAI_NPM_REGISTRY= "$id" - clean < smoke.cjs
  exit 0
fi
if [[ -s "$checks/skill.json" ]]; then
  fixture=$(cat "$checks/skill.json")
else
  bff=$(docker image inspect --format '{{.Id}}' "${BFF_IMAGE:-hqzyai/agentos-server:xasp-$runtime}")
  test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$bff")" = "$runtime"
  echo "Packaging Skill with isolated BFF $bff"
  fixture=$(docker run --rm -i --platform linux/amd64 --pull=never --network none --entrypoint /app/.venv/bin/python "$bff" -IB - < skill-fixture.py)
fi
isolated -e "ROLLOUT_FIXTURE=$fixture" "$id" - < boot-smoke.cjs
isolated --mount "type=bind,source=$PWD/clean/npm-smoke.cjs,target=/npm-smoke.cjs,readonly" \
  "$id" - knowledge < smoke.cjs
run_isolated smoke.cjs knowledge '' upgrade
run_isolated smoke.cjs knowledge '' opt-out

# Keep the release gate strict. A local Mac run reports unsupported LinuxKit kernels separately.
if isolated "$id" -e '
  const cp = require("node:child_process");
  const file = "/opt/agentos-harness/drop/sandbox.mjs";
  const bin = cp.execFileSync(process.execPath,[file,"path"],{encoding:"utf8"}).trim();
  const options = {uid:1000,gid:1000,stdio:"inherit"};
  const probe = cp.spawnSync(bin,["--probe"],options);
  if(probe.status === 125 && require("node:os").release().includes("linuxkit")) process.exit(125);
  require("node:assert/strict").equal(probe.status,0);
  cp.execFileSync("install",["-d","-o","1000","-g","1000","/opt/data/harness","/opt/data/harness/workspace"]);
  cp.execFileSync(process.execPath,[file],options);
'; then
  echo 'PASS Landlock'
else
  status=$?
  if [[ $status != 125 || ${LOCAL_MAC_ACCEPT:-0} != 1 || $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
    exit "$status"
  fi
  echo 'LIMITATION LinuxKit Landlock probe returned 125. Local checks only, Linux validation required.' >&2
fi
