# The host contains the AgentOS launcher and the matching Harness Web build.
FROM agentos-build-input:managed-host-v1 AS reference
WORKDIR /opt/agentos-harness
COPY profile.mjs reply-language.mjs seed-plugins.mjs extract.py link-ui.mjs ./
COPY drop/ ./drop/
COPY landlock.c ./drop/
RUN --mount=type=bind,source=inputs,target=/inputs \
    set -eu; cd /inputs; sha256sum -c core.sha256; \
    cd /opt/agentos-harness; tar xzf /inputs/core.tgz; \
    chmod -R a+rX .agentos; cd .agentos; sha256sum -c SHA256SUMS; \
    cd installed/dsh-pdf-reader; mkdir -p desktop/runtime/bin; \
    ln -s /usr/bin/python3 desktop/runtime/bin/python3; \
    PYTHONPATH=src:desktop/runtime/site-packages python3 -B -c 'import dsh_pdf_reader.desktop, pypdfium2'
RUN set -eu; node link-ui.mjs; cd drop; node configure.mjs; \
    node --check ../start.mjs; node --check ../seed-plugins.mjs; node --check client.js; \
    node --check worker.mjs; node --check handler.mjs; \
    cc -O2 -std=c11 -Wall -Wextra -Werror -static landlock.c -o landlock-run; \
    install -Dm755 landlock-run "$(node sandbox.mjs path)"; rm landlock-run
LABEL com.hqzyai.dsh.plugins="c4a7a5dbad8f622765b266bbfc0b0376a954756b" com.hqzyai.dsh.language="zh-11e41010"
WORKDIR /opt/data

FROM reference AS current
ENV AGENTOS_HARNESS_VISION_MODELS=dashscope AGENTOS_HARNESS_MAX_OUTPUT_TOKENS=16384
COPY credential-owner.mjs catalog.mjs live-catalog.mjs /opt/agentos-harness/
RUN --mount=type=bind,source=.,target=/build node /build/install-composer.mjs && node /build/install-upload.mjs && node /build/install-compaction.mjs && node /build/install-startup.mjs
COPY addons.mjs /opt/agentos-harness/
RUN --mount=type=bind,source=inputs,target=/inputs \
    cd /inputs && sha256sum -c addons.sha256 && node /opt/agentos-harness/addons.mjs && \
    chmod -R a+rX /opt/agentos-harness/.agentos/installed/dsh-ai-* /opt/agentos-harness/.agentos/plugins/dsh-ai-*
LABEL com.hqzyai.dsh.plugins="dc794703904d33fceb7737842e77d2002dc44723"
