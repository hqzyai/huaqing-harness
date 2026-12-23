ARG NODE_IMAGE=node:24.22.3-bookworm
FROM ${NODE_IMAGE} AS toolchain
RUN set -eu; test "$(node -v)" = v24.22.3; test ! -e /opt/dsh; test ! -e /opt/agentos-harness; \
    if ! command -v tini || ! command -v rg; then apt-get update && apt-get install -y --no-install-recommends bash ca-certificates curl git openssh-client python3 ripgrep tini && rm -rf /var/lib/apt/lists/*; fi; \
    if ! command -v pnpm; then npm install --global pnpm@11.28.5; fi; test "$(pnpm -v)" = 11.28.5

FROM toolchain AS build
WORKDIR /src
ENV DSH_GATE_CONCURRENCY=2 RAYON_NUM_THREADS=4
COPY src/ ./
RUN --mount=type=cache,id=hq-runtime-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --prefer-offline --frozen-lockfile
ARG SOURCE_COMMIT
RUN test -n "$SOURCE_COMMIT" && DSH_CLIENT_COMMIT_HASH="$SOURCE_COMMIT" pnpm exec tsx scripts/build.ts --profile official --scope artifacts --web-runtime --stage-dsh-docs
RUN --mount=type=cache,id=hq-runtime-pnpm,target=/root/.local/share/pnpm/store \
    npm_config_prefer_offline=true node deploy/agentos-runtime/package.mjs /out

FROM toolchain AS managed
ENV DSH_HOME=/opt/data/harness AGENTOS_HARNESS_VISION_MODELS=dashscope AGENTOS_HARNESS_MAX_OUTPUT_TOKENS=16384
WORKDIR /opt/agentos-harness
COPY --from=build /out /opt/dsh
COPY agentos/deploy/managed_assets.py /opt/agentos-assets.py
COPY agentos/deploy/harness-runtime/*.mjs ./
COPY src/deploy/agentos-runtime/start.mjs src/deploy/agentos-runtime/profile.mjs src/deploy/agentos-runtime/catalog.mjs src/deploy/agentos-runtime/live-catalog.mjs src/deploy/agentos-runtime/reply-language.mjs src/deploy/agentos-runtime/session-registration.mjs ./
COPY src/deploy/agentos-runtime/managed/credential-owner.mjs src/deploy/agentos-runtime/managed/seed-plugins.mjs src/deploy/agentos-runtime/managed/extract.py src/deploy/agentos-runtime/managed/addons.mjs ./
COPY src/deploy/agentos-runtime/managed/drop/ ./drop/
COPY src/native/system/packages/entry/src/main.c ./drop/landlock.c
RUN --network=none --mount=type=bind,source=inputs,target=/inputs \
    --mount=type=bind,source=src/deploy/agentos-runtime/managed,target=/recipe \
    set -eu; cd /inputs; sha256sum -c /recipe/core.sha256 /recipe/addons.sha256 /recipe/knowledge.sha256; \
    install -m 755 agentos-config /usr/local/bin/agentos-config; \
    cd /opt/agentos-harness; tar xzf /inputs/core.tgz; \
    rm -r .agentos/installed/dsh-client-ui-agentos-inbox .agentos/installed/dsh-client-ui-agentos-employee-shell .agentos/installed/dsh-client-ui-artifacts; \
    node addons.mjs; chmod -R a+rX .agentos; cd .agentos; sha256sum -c SHA256SUMS; \
    cd installed/dsh-pdf-reader; mkdir -p desktop/runtime/bin; \
    ln -s /usr/bin/python3 desktop/runtime/bin/python3; \
    PYTHONPATH=src:desktop/runtime/site-packages python3 -B -c 'import dsh_pdf_reader.desktop, pypdfium2'
RUN --network=none --mount=type=bind,source=src/deploy/agentos-runtime/managed,target=/recipe \
    set -eu; git apply --whitespace=error /recipe/recognition-relay.patch; node --check managed.mjs; \
    chmod 644 *.mjs extract.py drop/*; chmod 755 drop; node install.mjs; node /recipe/install-compaction.mjs; node /recipe/install-startup.mjs; \
    cd drop; node configure.mjs; node --check ../start.mjs; node --check ../seed-plugins.mjs; \
    cc -O2 -std=c11 -Wall -Wextra -Werror -static landlock.c -o landlock-run; \
    install -Dm755 landlock-run "$(node sandbox.mjs path)"; rm landlock-run
RUN --network=none --mount=type=bind,from=build,source=/src,target=/src \
    node /src/deploy/agentos-runtime/managed/verify-runtime.mjs
WORKDIR /opt/data
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/opt/agentos-harness/start.mjs"]
ARG SOURCE_COMMIT
LABEL org.opencontainers.image.revision=$SOURCE_COMMIT \
      com.hqzyai.agentos.harness-runtime.revision=f72e61dc7cd9fbd8cf710f563af5e09824230c30 \
      com.hqzyai.dsh.plugins="dc794703904d33fceb7737842e77d2002dc44723" \
      com.hqzyai.dsh.knowledge="9ff74a2718bc765ef49efea7305b8c2fbb2e94987dce2c3526ab05ee5e6b56fc"
