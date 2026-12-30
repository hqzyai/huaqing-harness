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

Managed images use `hqzyai/agentos-agent-harness:<12 hex digits>-amd64`. The tag uses the first 12 digits of the Docker image ID. Inspect `org.opencontainers.image.revision` for the full Harness commit. The build rejects tag collisions.

Both managed profiles install Debian 12’s `fonts-noto-cjk` for Chinese Office previews. The build checks the package against [the pinned SHA-256](managed/fonts.sha256). To avoid fetching it from `deb.debian.org`, put the named package in the private input directory. Font substitution can change line breaks and page counts.

Run from a clean `feat/xasp-custom` checkout that includes the latest remote tip. The script archives HEAD and the pinned AgentOS runtime sources. Use absolute paths for the AgentOS checkout, private inputs and a new staging directory. The default clean build takes the Linux/amd64 `agentos-config` executable and the pinned recognition and knowledge archives. Only the executable ships. Offline checks mount both archives read-only and install a plugin from a temporary npm registry. Keep secrets outside the build context.

```sh
bash deploy/agentos-runtime/managed/build.sh "$agentos" "$inputs" "$context"
tag=$(bash "$context/recipe/build-image.sh" "$context") || exit 1
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag"
```

For installations that mix private and public plugins, export `AGENTOS_HQZYAI_NPM_REGISTRY` before running `build-image.sh`, or set it on the container before its first start. Use an HTTP(S) registry URL without credentials, query or fragment. A new Web profile routes only `@hqzyai` packages to that registry. Other packages use the selected registry. Leave the variable empty to keep pnpm’s default routing. New profiles pin the pnpm store to `$DSH_HOME/workspace/.local/share/pnpm/store` across different values of `HOME`. Startup preserves existing profiles and workspace settings.

The optional `--clean` flag selects the same default. To preload external plugins, replace the first command with `bash deploy/agentos-runtime/managed/build.sh --with-plugins "$agentos" "$inputs" "$context"`. This variant requires all inputs listed in `managed/{core,addons,knowledge}.sha256`, including `core.tgz` and the observability archive.

The `com.hqzyai.dsh.flavor=clean` image keeps the employee UI, inbox, artifacts, Session Search and AgentOS Skill rollouts. Use the Web plugin manager or AgentOS batch commands to install compatible npm packages, including ASR and observability. For batch upgrades, specify the package name and exact version. The command checks the target before removing the current package. Check the new version in a fresh session. The clean profile skips legacy workspace plugin and skill folders and the drag-and-drop installer. Existing profile packages and release caches remain on the volume. Use a new volume for a fresh installation.

Transfer the entire staging directory to the Docker host before the second command if needed. BuildKit compiles Host and Web with Node 24.22.3 and pnpm 11.28.5. An optional `NODE_IMAGE` must supply a clean Bookworm toolchain. The build checks deployed workspace JavaScript against compiler output, checks the managed credential lock adaptation separately and exercises the packaged Chat filter. An empty successful OCR receipt stays hidden. Errors and recognized text remain visible.

The commit in `managed/runtime-revision` selects the adapter, its tests and the image label `com.hqzyai.agentos.harness-runtime.revision`. For the preloaded build, provide the matching BFF image `hqzyai/agentos-server:xasp-<commit>` or set `BFF_IMAGE` to a local image with the same revision label. Offline acceptance uses its Skill packager with in-memory storage. Run `bash managed/accept.sh "$tag" "$context/agentos/checks"` from this directory to repeat the checks.

Asset rollout uses `/drain/assets` between tasks, even with idle chat tabs open. Active turns, jobs and model requests block rollout. Use `/resume` after cancellation. Ordinary `/drain` still waits for pages to disconnect. Set `AGENTOS_SKILL_IDENTITY` for single Skill installation. The native provider loads each verified entry from `/opt/data/.agents/skills/<name>/SKILL.md`. Replacement removes the old directory first. Deletion affects one managed Skill. Legacy Skill snapshots are rejected. There is no history, migration or rollback.

For local recipe development, pass `--local-recipe` before any other options. This keeps application sources at HEAD and records the staged recipe under `com.hqzyai.dsh.recipe.sha256`. Local staging also accepts the private archive pinned in `core-local.sha256` and can use the AgentOS checkout’s BFF virtual environment with the pinned BFF sources for the offline fixture. On Apple silicon, `LOCAL_MAC_ACCEPT=1` reports a LinuxKit Landlock probe failure (125) separately. Run the strict checks on a supported Linux kernel before release.

The final image must pass isolated startup, migration, sandbox, installation, [chunked upload](../../packages/client/file-upload/README.md), model and quota checks before tagging. Both variants load Simplified Chinese instructions and platform skills. Only the preloaded variant also loads workspace `.agentos/skills/` and `.agentos/plugins/`. The compiled employee shell, inbox and artifact preview run directly from the Web profile. Old distribution archives remain on the volume.

The managed relay forwards multipart requests from the installed ASR and native OCR tools to the instance gateway. The offline image check compares file bytes, model names, returned text and error status against a local fixture. To verify a deployment, upload a short WAV with known speech, request transcription and check both the `agentos_asr` result and the reply against the recording.

On upgrade, the Web profile switches from `@deepseek-ai/dsh-web-app` to `@hqzyai/dsh-web-app`. The first managed initialization enables [Session Search](../../packages/experimental/session-search/README.md). Later opt-outs persist. Back up the data volume and instance configuration before upgrading. Restore that profile with the old image on rollback.

Register the image repository with AgentOS and allow the full tag in the sandbox policy. Set `KNOWLEDGE_BASE_URL` and a secret reference for `KNOWLEDGE_API_KEY` at runtime. Optionally set comma-separated `KNOWLEDGE_BASE_IDS`. Without credentials the knowledge plugin registers no tools.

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

The runtime combines scoped `/v1/models` visibility with `/model/info` capacity metadata. A logical group uses the smallest known deployment output cap. When the gateway omits the output cap, managed chat requests omit both `max_tokens` and `max_completion_tokens` so the gateway or model chooses its default. Set `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` to a positive integer to supply an explicit fallback. A standalone runtime defaults to 4096. Context windows and output limits are independent. The four managed Web presets reserve 4096 additional tokens for compaction and cap summaries at 16384. See the [migration guide](../../docs/upgrade-guide/v0.2.3-alpha.4/agentos-output-budget/guide.md) and [compaction threshold calculation](../../docs/postmortem/0005-managed-dashscope-compaction.md). Internal model TLS trust is a gateway deployment responsibility; add the model CA through Ansible rather than disabling certificate verification.

The AgentOS overlay disables DeepSeek account UI and Session-log upload and keeps the default plugin catalog available.
