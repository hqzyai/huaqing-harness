# AgentOS Harness runtime (source build)

English | [中文](README.zh.md)

Build this image from a Harness commit that contains the AgentOS Runtime integration.
The Web frontend, plugins and CLI are compiled from the same source tree; the
final image receives the deployed production dependencies and their required workspace peers.
`package.mjs` assembles those peer providers during deployment and restores the source manifest;
it does not require permanent edits to upstream CLI/package dependency lists.
Node must satisfy the repository's engines; the default is pinned in Dockerfile.
Linux/amd64 is the initial test target. Do not reuse a Hermes or older Harness volume.

## Build and transfer

The Docker build emits the Harness Host and browser artifacts. The Desktop application and its bundle are excluded. BuildKit reuses the pnpm store by target architecture across rebuilds.

Run from the Harness repository root. The archive contains only files tracked at the selected commit. Record the image ID, platform, and OCI revision label together with its acceptance results. Use the same image for the employee Runtime checks and distribution.

```sh
runtime_revision=$(git rev-parse HEAD)
runtime_id=$(git archive "$runtime_revision" | docker build --quiet --platform linux/amd64 \
  --build-arg "SOURCE_COMMIT=$runtime_revision" \
  --label "org.opencontainers.image.revision=$runtime_revision" \
  -f deploy/agentos-runtime/Dockerfile -) || exit 1
runtime_image=$(bash deploy/agentos-runtime/managed/build-image.sh --tag-only "$runtime_id") || exit 1
runtime_archive="/tmp/agentos-agent-harness-${runtime_image##*:}.tar.gz"
docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$runtime_image"
docker save "$runtime_image" | gzip > "$runtime_archive"
```

Import the archive into the **Docker daemon used by OpenSandbox**, not just a
separate control-plane daemon. If OpenSandbox uses multiple nodes, make the image
available on every eligible node or publish it to their configured registry. Set `runtime_archive` to the path of the copied archive on the target host.

```sh
gunzip -c "$runtime_archive" | docker load
```

## Managed images

Managed images use `hqzyai/agentos-agent-harness:<12 hex digits>-amd64`. The tag takes the first 12 digits of the local Docker image ID's SHA-256. The build script checks the platform and refuses an existing tag with a different full ID. AgentOS identifies Harness by repository. Add the new repository to the image options and register the full image name in the sandbox policy.

Managed Web enables the official experimental [Session Search](../../packages/experimental/session-search/README.md) bundle once for new and upgraded profiles. Agents can search other sessions in the same working directory on demand. Disabling the bundle later persists across restarts. Replace `"$target"` in the isolated test below with `knowledge '' upgrade` to check migration and restart after opting out.

Use the managed build for the pinned Linux/amd64 host. Set `inputs` to an absolute private directory with the archived host image (SHA-256 `e887f790b53de8498050228571f021d35225ea8771efce2e61eedff2b0d28d75`) and `core.tgz` (four original bundles and offline PDF dependencies, checked against `managed/core.sha256`). Verify the archive before loading. Set `plugins` to a dsh-plugins checkout containing the revision pinned in `pack-addons.sh`. Packaging uses TypeScript 5.9.3 and npm 11.17.0. Run from this repository root with Docker BuildKit.

The reference image restores Simplified Chinese replies, startup discovery under `.agentos/skills/` and `.agentos/plugins/`, the sandbox launcher and confirmed Skill and Plugin installation. The current image adds recognition and observability. Supply provider credentials at runtime. The offline test checks sandbox access, installation and discovery after restart. It makes no provider requests.

The current image installs the attachment and conversation clients and both [file upload](../../packages/client/file-upload/README.md) bundles from the same local build. The offline test limits each request to 25 MiB and verifies that the bundled client sends a 25 MiB + 1 byte file in four parts. It checks the Host receipt, byte count and SHA-256 digest. Its managed `dashscope` group accepts images when gateway vision metadata is missing.

Managed profiles keep centrally delivered skills, workspace `.agentos/skills` and plugin skill directories together. Each volume must have a single PID namespace for credential writers. The Linux runtime checks the boot ID and process start time in new credential locks. It reclaims a legacy PID lock only after detecting an exited owner, a thread ID or a process started after the lock. Run the isolated startup check with `docker run --rm -i --network none --tmpfs /opt/data:rw,exec,mode=1777 --entrypoint node "$tag" - < deploy/agentos-runtime/managed/boot-smoke.cjs`.

When a volume retains the original managed artifacts archive, the runtime matches its filename and SHA-256, loads the bundled right-pane preview, and preserves the archive. Custom packages still load from the volume. To test the upgrade and restart, pass the path inside the container to the original archive after `knowledge` in the isolated smoke test below.

To add knowledge tools to the verified upload image, build Harness and `@hqzyai/dsh-knowledge`, then run `bash deploy/agentos-runtime/managed/stage-knowledge.sh "$context" "$archive"` with absolute paths to a new directory and the archive matching `managed/knowledge.sha256`. Build with `tag=$(bash deploy/agentos-runtime/managed/build-image.sh "$context")` and pass `knowledge` as the last argument to the isolated smoke test below. Set `KNOWLEDGE_BASE_URL` and a `KNOWLEDGE_API_KEY` secret reference on the individual runtime. Optionally supply comma-separated defaults in `KNOWLEDGE_BASE_IDS`. Without credentials, the plugin registers no tools. Keep credentials outside the build context.

```sh
pnpm run build:artifacts
managed=deploy/agentos-runtime/managed
echo "e887f790b53de8498050228571f021d35225ea8771efce2e61eedff2b0d28d75  $inputs/host-v1.tar" | sha256sum -c - || exit 1
docker load -i "$inputs/host-v1.tar" || exit 1
bash "$managed/pack-addons.sh" "$plugins" "$inputs"
for target in reference current; do
  tag=$(bash "$managed/build.sh" "$target" "$inputs") || exit 1
  docker run --rm --network=none --tmpfs /opt/data:rw,exec,nosuid,nodev,mode=1777,size=2g \
    -i --entrypoint node "$tag" - "$target" <"$managed/smoke.cjs" || exit 1
done
```

## AgentOS configuration

AgentOS BFF must contain the Harness runtime integration. Set its existing
`AI_AGENT_HARNESS_RUNTIME_IMAGE` to the accepted image tag and
`AI_AGENT_HARNESS_PUBLIC_BASE_URL` to the actual browser-facing BFF base URL,
including `/api` when present. Restart only the affected BFF service using the
local server's actual Compose files. No new gateway service is needed.

Create a new agent and select this runtime. The BFF supplies OPENAI_BASE_URL,
OPENAI_API_KEY and AGENTOS_HARNESS_PUBLIC_URL per instance. Do not put a shared
master key into the image or publish its internal listeners directly.

When the BFF supplies `AGENTOS_AGENT_INSTANCE_ID` and an `AGENTOS_HARNESS_PUBLIC_URL` ending in that instance's `/web/` mount, Runtime enables the [employee personal center](../../packages/client/ui-agentos-employee-shell/README.md). Open **Employee menu → Personal settings** from the employee Dashboard. The browser calls the same-origin `api/agentos/me` below that mount using the Dashboard Cookie. Deploy the BFF version that provides this route alongside the Runtime image.

Managed employee instances use Simplified Chinese for progress updates, explanations and final replies by default. Users can request another language or a translation. The `agentos-reply-language` plugin adds a separate system prompt section so each Web preset can keep its own persona. Standalone instances keep their existing language behavior.

The employee instance also enables [Artifacts](../../packages/client/ui-artifacts/README.md). The standard and PTC presets seal files published with `present` from the instance workspace and list the saved versions in Artifacts. Set `AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES` on the Runtime to limit the combined file bytes per `present` call. The default is 16 MiB and accepted values are decimal integers from 1 to 67108864. An invalid limit prevents employee Runtime startup.

The employee instance also enables [Notifications](../../packages/client/ui-agentos-inbox/README.md). Published files, acknowledged Schedule deliveries, retained attempts with missing destination Sessions, and saved read status are available after the Runtime restarts from the same employee data volume.

When the BFF supplies its runtime event endpoint and instance credential, the managed runtime registers completed Harness sessions and title updates with AgentOS. The observability plugin continues to write traces directly to Langfuse. Enable Langfuse export on the managed profile to see the traces in the agent's session details.

## Runtime behavior

Harness Web on loopback 3080; internal authenticated proxy on loopback 9119;
  readiness on loopback 8642. AgentOS checks authorization on every outer request.

Each agent persists its own `/opt/data`; HOME and the directory picker start at
  `/opt/data/harness/workspace`, owned by UID/GID 1000 in the container.

Scoped gateway model discovery configures the AgentOS provider. The default is
  AGENTOS_HARNESS_MODEL when present in the catalog, otherwise the first model.

The model selector uses the AgentOS display name when available and falls back to the gateway model alias. Requests use the alias.

Opening a model selector rechecks the instance-scoped catalog. The runtime shares concurrent requests and reuses a successful result for 10 seconds by default (`AGENTOS_HARNESS_MODEL_CACHE_MS`). A retry after a catalog error or an API request with `force: true` skips the freshness cache. A successful empty listing withdraws the AgentOS provider until models become available again. When the gateway rejects discovery for exhausted quota, the running instance keeps its confirmed models and retries on the next catalog read, even within the cache window. A successful listing still removes absent or non-chat routes if quota blocks required metadata. A failed inference reports `QUOTA` and requires a new request after the budget is restored. Other listing failures still report a query error. An explicit budget denial at startup allows Web and existing sessions to open with no advertised routes. After restoring the budget, refresh the selector and retry in the same session. Other discovery failures and an empty initial chat catalog still block startup. The conversation selector lists only models identified as chat by the gateway metadata. In the managed profile it hides reasoning controls and shows a confirmed single model as read-only. Use `/model` to refresh the catalog when the picker is read-only. The managed profile disables the Models settings page and its provider setup prompt. Session history defaults to date grouping until the employee selects another view.

Model discovery and inference use the instance’s `OPENAI_API_KEY` from the launching environment. The Runtime uses the default credentials document under `DSH_HOME` for other references. The credential API describes the gateway key as read-only and rejects changes to it. Rotate the key through AgentOS and restart the instance. [Credential migration](../../docs/upgrade-guide/v0.2.3-alpha.4/agentos-gateway-credential/guide.md)

Session search also matches visible message content in the current instance. The first content search opens an in-memory SQLite index. The persisted Session log remains the source of the search data.

The native launch token and signed session cookie stay inside the runtime.

pnpm is installed for Harness plugin management. Plugins must satisfy this
  Harness version's engine requirements; no compatibility bypass is applied.

Hermes API/ACP integration and automatic AgentSpec Skill installation are not
  implemented by this experimental runtime.

AGENTOS_HARNESS_CLI overrides the packaged CLI path for host-side smoke tests;
container deployments use `/opt/dsh/lib/bin.js`.

## Acceptance and rollback

Use a new disposable agent. Verify page/WS access, workspace/session creation,
model call attribution, plugin metadata/install, anonymous access denial and
persistence after restarting the agent. Then verify two agents have independent
data and permissions. Record image digest and build output before deployment.
Rollback switches the test profile back to its prior image only if its data format
is compatible; otherwise retain the old volume and create a fresh test profile.
No cloud environment is changed by these build files.

## Smoke tests

`package.mjs` runs in the disposable image builder. It temporarily adjusts deployment
manifests and removes workspace-only links from the exported directory. Do not run
packaging concurrently with editing the same manifests in a development checkout.

After building the image, test its actual CLI in an isolated, offline container:

```sh
docker run --rm --network none --cpus 2 --memory 3g \
  --mount type=bind,src="$PWD/deploy/agentos-runtime",dst=/tests,readonly \
  -e AGENTOS_HARNESS_CLI=/opt/dsh/lib/bin.js --entrypoint node \
  "$runtime_image" \
  --test /tests/catalog.test.mjs /tests/live-catalog.test.mjs /tests/smoke.test.mjs
```

The tests cover failed catalog authentication, Web and WebSocket startup, internal session exchange, artifact search, unread count, bulk inbox acknowledgment, model completion, and session registration. They use temporary homes, test credentials and loopback services. The employee smoke starts with a due v3 Schedule task whose existing destination is absent. It verifies the saved v4 refusal, its notification identity and the retained first-read timestamp after individual and bulk acknowledgment.

A scoped chat model accepts picture attachments when its gateway metadata declares image support. In AgentOS, enable Supports image input for the chat model group, then reopen the Harness picker. When the gateway omits the capability for a verified image-input model, list its exact ID in the runtime’s comma-separated `AGENTOS_HARNESS_VISION_MODELS` setting. An explicit `supports_vision: false` on the group or any deployment blocks image input even for configured models. Set `AGENTOS_HARNESS_VISION_MODELS` to an empty string to disable the managed fallback.

Call the AgentOS AI Gateway with a virtual key that grants the model group. Chat models that accept images use `POST /v1/chat/completions` with an `image_url` content part. Dedicated OCR models use `POST /v1/ocr`. ASR uses `POST /v1/audio/transcriptions` with multipart `model` and `file`. Image and video generation use `POST /v1/images/generations` and `POST /v1/videos`.

## Model limits

The runtime combines scoped `/v1/models` visibility with `/model/info` capacity metadata. A logical group uses the smallest known deployment output cap. The managed image sets `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` to 16384 for every chat alias without a declared output cap. Set a positive integer to override this fallback. A standalone runtime defaults to 4096. Context windows and output limits are independent. The four managed Web presets reserve 4096 additional tokens for compaction and cap summaries at 16384. See the [migration guide](../../docs/upgrade-guide/v0.2.3-alpha.4/agentos-output-budget/guide.md) and [compaction threshold calculation](../../docs/postmortem/0005-managed-dashscope-compaction.md). Internal model TLS trust is a gateway deployment responsibility; add the model CA through Ansible rather than disabling certificate verification.

The AgentOS overlay disables DeepSeek account UI and Session-log upload and keeps the default plugin catalog available.
