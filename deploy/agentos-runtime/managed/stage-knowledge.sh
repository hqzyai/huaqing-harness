#!/usr/bin/env bash
# Only copy reviewed inputs. No environment files or credentials belong in the Docker context.
set -euo pipefail
cd "$(dirname "$0")"
out=${1:?new absolute build context path}
archive=${2:?absolute path of the dsh-knowledge tarball}
[[ "$out" = /* && "$archive" = /* ]]
mkdir "$out"
mkdir "$out/inputs"
cp Dockerfile.knowledge "$out/Dockerfile"
cp ../profile.mjs ../catalog.mjs ../live-catalog.mjs addons.mjs seed-plugins.mjs install-compaction.mjs install-startup.mjs credential-owner.mjs "$out/"
# The pinned host resolves the LLM package under its original scope.
sed 's|"@hqzyai/dsh-llm"|"@deepseek-ai/dsh-llm"|g' ../../../packages/boot/plugin-manager/lib/index.js > "$out/inputs/manager.js"
grep -q '"@deepseek-ai/dsh-llm"' "$out/inputs/manager.js"
grep -q installResultTtlMs "$out/inputs/manager.js"
cp "$archive" "$out/inputs/hqzyai-dsh-knowledge-0.1.0.tgz"
cp knowledge.sha256 "$out/inputs/addons.sha256"
chmod 644 "$out"/*.mjs "$out"/inputs/*
cd "$out/inputs"
shasum -a 256 -c addons.sha256
