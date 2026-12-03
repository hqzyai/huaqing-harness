ARG NODE_IMAGE=node:24.22.3-bookworm
FROM ${NODE_IMAGE} AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential python3 git ca-certificates pkg-config \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@11.28.5
WORKDIR /src
ENV DSH_GATE_CONCURRENCY=2 RAYON_NUM_THREADS=4
COPY . .
RUN pnpm install --frozen-lockfile
ARG SOURCE_COMMIT
RUN test -n "$SOURCE_COMMIT" && \
    DSH_CLIENT_COMMIT_HASH="$SOURCE_COMMIT" pnpm run build:official
RUN node deploy/agentos-runtime/package.mjs /out

FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash ca-certificates curl git openssh-client python3 ripgrep tini \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@11.28.5
COPY --from=build /out /opt/dsh
COPY deploy/agentos-runtime/start.mjs deploy/agentos-runtime/profile.mjs deploy/agentos-runtime/catalog.mjs /opt/agentos-harness/
ENV DSH_HOME=/opt/data/harness
WORKDIR /opt/data
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/opt/agentos-harness/start.mjs"]
