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

FROM toolchain AS runtime
# Office Kit resolves fonts on the conversion host before embedding them in PDFs.
RUN --network=none --mount=type=bind,source=inputs,target=/inputs \
    --mount=type=bind,source=recipe/fonts.sha256,target=/fonts.sha256 \
    set -eu; cd /inputs; sha256sum -c /fonts.sha256; \
    read -r hash fonts < /fonts.sha256; dpkg -i "./$fonts"; fc-cache -f
# WS01 knowledge TLS: only the public CA belongs in the Node runtime.
COPY --chmod=0644 recipe/kxy-weknora-19383.crt /usr/local/share/ca-certificates/kxy-weknora-19383.crt
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/kxy-weknora-19383.crt
RUN --network=none echo "c404862c4e0062abe48e0c2a177e33cac54fdaa4524e5eb4a4307b0e4e8dd5e5  $NODE_EXTRA_CA_CERTS" | sha256sum -c - && \
    openssl x509 -in "$NODE_EXTRA_CA_CERTS" -checkend 2592000 -noout && \
    openssl verify -CAfile "$NODE_EXTRA_CA_CERTS" "$NODE_EXTRA_CA_CERTS"
ENV NARB_DISABLE_NATIVE_CACHE=1 DSH_HOME=/opt/data/harness AGENTOS_HARNESS_VISION_MODELS=dashscope
WORKDIR /opt/agentos-harness
COPY --from=build /out /opt/dsh
COPY agentos/deploy/managed_assets.py /opt/agentos-assets.py
COPY agentos/deploy/harness-runtime/experts.py /opt/harness-runtime/experts.py
COPY agentos/deploy/harness-runtime/*.mjs agentos/deploy/harness-runtime/skill_install.py ./
COPY src/deploy/agentos-runtime/start.mjs src/deploy/agentos-runtime/profile.mjs src/deploy/agentos-runtime/catalog.mjs src/deploy/agentos-runtime/live-catalog.mjs src/deploy/agentos-runtime/reply-language.mjs src/deploy/agentos-runtime/session-registration.mjs ./
COPY recipe/credential-owner.mjs ./
COPY src/native/system/packages/entry/src/main.c /tmp/landlock.c
RUN --network=none --mount=type=bind,source=inputs,target=/inputs \
    --mount=type=bind,source=recipe,target=/recipe \
    set -eu; cd /inputs; grep '  agentos-config$' /recipe/core.sha256 | sha256sum -c -; \
    install -m 755 agentos-config /usr/local/bin/agentos-config; cd /opt/agentos-harness; \
    git apply --whitespace=error /recipe/recognition-relay.patch; node --check managed.mjs; \
    test -x /usr/bin/openssl; chmod 644 *.mjs skill_install.py /opt/harness-runtime/experts.py /opt/agentos-assets.py; \
    node install.mjs; node /recipe/install-compaction.mjs; node /recipe/install-startup.mjs; \
    cc -O2 -std=c11 -Wall -Wextra -Werror -static /tmp/landlock.c -o /tmp/landlock-run; \
    install -Dm755 /tmp/landlock-run "$(node /recipe/drop/sandbox.mjs path)"; rm /tmp/landlock-run /tmp/landlock.c
RUN --network=none --mount=type=bind,from=build,source=/src,target=/src \
    --mount=type=bind,source=recipe,target=/recipe node /recipe/verify-runtime.mjs
WORKDIR /opt/data
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/opt/agentos-harness/start.mjs"]
ARG SOURCE_COMMIT
ARG RUNTIME_COMMIT
ARG RECIPE_SHA
ARG AGENTOS_HQZYAI_NPM_REGISTRY
ENV AGENTOS_HQZYAI_NPM_REGISTRY=${AGENTOS_HQZYAI_NPM_REGISTRY}
LABEL com.hqzyai.dsh.recipe.sha256=$RECIPE_SHA \
      org.opencontainers.image.revision=$SOURCE_COMMIT \
      com.hqzyai.agentos.harness-runtime.revision=$RUNTIME_COMMIT

FROM runtime AS managed
ARG CORE_LOCK=core.sha256
WORKDIR /opt/agentos-harness
COPY recipe/clean/seed-profile.mjs ./
COPY recipe/seed-plugins.mjs recipe/extract.py recipe/addons.mjs ./
COPY recipe/drop/ ./drop/
RUN --network=none --mount=type=bind,source=inputs,target=/inputs \
    --mount=type=bind,source=recipe,target=/recipe \
    set -eu; cd /inputs; sha256sum -c "/recipe/$CORE_LOCK" /recipe/addons.sha256 /recipe/knowledge.sha256; \
    cd /opt/agentos-harness; tar xzf /inputs/core.tgz; \
    rm -r .agentos/installed/dsh-client-ui-agentos-inbox .agentos/installed/dsh-client-ui-agentos-employee-shell .agentos/installed/dsh-client-ui-artifacts; \
    node addons.mjs; chmod -R a+rX .agentos; cd .agentos; sha256sum -c SHA256SUMS; \
    cd installed/dsh-pdf-reader; mkdir -p desktop/runtime/bin; \
    ln -s /usr/bin/python3 desktop/runtime/bin/python3; \
    PYTHONPATH=src:desktop/runtime/site-packages python3 -B -c 'import dsh_pdf_reader.desktop, pypdfium2'
RUN --network=none set -eu; chmod 644 *.mjs extract.py drop/*; chmod 755 drop; \
    cd drop; node configure.mjs; node --check ../start.mjs; node --check ../seed-plugins.mjs
WORKDIR /opt/data
LABEL com.hqzyai.dsh.flavor="managed" \
      com.hqzyai.dsh.plugins="dc794703904d33fceb7737842e77d2002dc44723" \
      com.hqzyai.dsh.knowledge="9ff74a2718bc765ef49efea7305b8c2fbb2e94987dce2c3526ab05ee5e6b56fc"

FROM runtime AS clean
COPY recipe/clean/seed-profile.mjs /opt/agentos-harness/seed-profile.mjs
RUN --network=none set -eu; cd /opt/agentos-harness; chmod 644 seed-profile.mjs; node --check seed-profile.mjs; \
    test "$(grep -Fc 'const args = [process.env.AGENTOS_HARNESS_CLI' start.mjs)" = 1; \
    sed -i "s|const args = \[process.env.AGENTOS_HARNESS_CLI|const args = ['--import','/opt/agentos-harness/seed-profile.mjs',process.env.AGENTOS_HARNESS_CLI|" start.mjs; \
    node --check start.mjs; test -n "$RECIPE_SHA"; test ! -e .agentos; test ! -e drop
LABEL com.hqzyai.dsh.flavor="clean"
