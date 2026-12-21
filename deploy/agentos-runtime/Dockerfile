ARG NODE_IMAGE=node:24.22.3-bookworm
FROM ${NODE_IMAGE} AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential python3 git ca-certificates pkg-config \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@11.28.5
WORKDIR /src
ENV DSH_GATE_CONCURRENCY=2 RAYON_NUM_THREADS=4
ARG TARGETARCH
COPY . .
RUN --mount=type=cache,id=dsh-${TARGETARCH}-catalog-store,target=/root/.local/share/pnpm/store \
    pnpm install --prefer-offline --frozen-lockfile
ARG SOURCE_COMMIT
RUN test -n "$SOURCE_COMMIT" && \
    DSH_CLIENT_COMMIT_HASH="$SOURCE_COMMIT" pnpm exec tsx scripts/build.ts --profile official --scope artifacts --web-runtime --stage-dsh-docs
RUN --mount=type=cache,id=dsh-${TARGETARCH}-catalog-store,target=/root/.local/share/pnpm/store \
    npm_config_prefer_offline=true node deploy/agentos-runtime/package.mjs /out

FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash ca-certificates curl git openssh-client python3 ripgrep tini \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@11.28.5
COPY --from=build /out /opt/dsh
# Reject a stale client build or a different bundle copied by production packaging.
RUN --mount=type=bind,from=build,source=/src/packages/client/ui-conversation/lib,target=/tmp/conversation-build \
    set -eu; \
    module=$(find /opt/dsh -path '*/dsh-client-ui-conversation/lib/client.js'); \
    test -f "$module"; \
    cmp /tmp/conversation-build/client.js "$module"; \
    if grep -Eq 'hero\.preview|previewBadge' "$module"; then \
      echo 'Packaged Harness conversation client still contains the preview badge' >&2; \
      exit 1; \
    fi
COPY deploy/agentos-runtime/start.mjs deploy/agentos-runtime/profile.mjs deploy/agentos-runtime/reply-language.mjs deploy/agentos-runtime/catalog.mjs deploy/agentos-runtime/live-catalog.mjs deploy/agentos-runtime/session-registration.mjs /opt/agentos-harness/
ENV DSH_HOME=/opt/data/harness
WORKDIR /opt/data
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/opt/agentos-harness/start.mjs"]
