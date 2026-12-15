# Install employee plugins in an existing DSH container

English | [中文](README.zh.md)

This offline kit contains 28 `@hqzyai` workspace packages. The installer creates a separate Web profile in `DSH_HOME/profiles/<name>` and uses Cordis, React and other dependencies from the installed runtime. It stops if that profile already exists. The reference environment uses Linux amd64 and Node 24. Verify compatibility on each target image.

## Install and verify in a container

Mount the release directory at `/kit`. Run the following commands as the DSH runtime user. Use a writable absolute path for the test directory.

```sh
export DSH_HOME=/tmp/hqzyai-dsh-check
node /kit/install.mjs hqzyai-web
node --import="$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" /kit/verify.mjs hqzyai-web
node /opt/dsh/lib/bin.js --profile hqzyai-web --dump-config
```

The installer checks archive SHA-256 digests and installed dependency versions. Use the installer and archives from the same trusted release. `verify.mjs` checks package paths and versions, the upload service and UI entries in Cordis, and the paths resolved by four existing Host imports. Each UI entry and the upload service should appear only under the new scope.

## Start and roll back

Start a standalone DSH Web process with the following command. The environment setting applies only to this launch.

```sh
NODE_OPTIONS="--import=$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" \
  node /opt/dsh/lib/bin.js --profile hqzyai-web --no-open
```

The AgentOS employee launcher passes `--profile web`. In a dedicated employee test container, select a new `DSH_HOME` and run `node /kit/install.mjs web` as the employee runtime user. Start the launcher with that same `DSH_HOME`, the instance's gateway and employee entry settings, and `NODE_OPTIONS=--import=$DSH_HOME/profiles/web/host-compat.mjs`. AgentOS manages identity, monthly budgets and logout. To roll back, stop the test process and restart with the original `DSH_HOME`, profile and launch arguments.

## How the profile replaces built-in entries

- The installer adds `@hqzyai/employee-base-profile` and `@hqzyai/dsh-web-app` to the new profile. They retain the Cordis entry IDs and bind them to the new package names. The original profile can still use its bundled plugins.
- The employee profile enables the three new plugins. The upload service and employee UI use new module IDs. The API Gateway also exposes `@deepseek-ai/dsh-api-gateway/client` so existing job and terminal controllers can share the gateway.
- `host-compat.mjs` remaps imports from DSH and the target profile in this Node process only. It resolves the old names of `dsh-fs`, `dsh-fs-local`, `dsh-util-file-operations` and `dsh-llm` to their installed `@hqzyai` packages. Disabling a UI entry cannot replace those libraries.
- The kit includes `@hqzyai/dsh-experimental-liveshare`. Employee Web keeps sharing off by default. Tests cover the signed-in employee menu, budgets, source conversations, reply downloads and file isolation between employees. Live model requests and Liveshare sharing require separate verification in their deployment environments.

## Build from the feature branch

Use Node 24 and the repository's pinned pnpm version. Run the following commands at the repository root with an empty output directory.

```sh
pnpm install --frozen-lockfile
pnpm run build
node deploy/employee-plugins/pack.mjs /tmp/hqzyai-employee-release
```

## New employee plugins (3)

| Workspace package | Changes |
| --- | --- |
| `@hqzyai/dsh-client-ui-agentos-employee-shell` | Shows the employee name, department and monthly budget using the workspace cookie. Adds a greeting, personal center, budget alerts and an account menu for usage, settings, shortcuts and AgentOS logout. |
| `@hqzyai/dsh-client-ui-artifacts` | Lists, searches, filters, previews and downloads published files. Links back to the source conversation. Reply cards download the file version sealed during that turn. |
| `@hqzyai/dsh-client-ui-agentos-inbox` | Combines publications, automation deliveries and missing-target records for this instance. Shows saved outcomes and unread counts. Individual and bulk read updates survive restarts. |

## Updated client plugins (11)

| Workspace package | Changes |
| --- | --- |
| `@hqzyai/dsh-client-file-upload` | Uploads large files in resumable parts with size limits and integrity checks. |
| `@hqzyai/dsh-client-ui-attachment` | Offers retries after interruptions and shows the allowed size for oversized files. |
| `@hqzyai/dsh-client-ui-conversation` | Provides slots for the new conversation title, suggestions and alerts above the composer. The employee shell uses them for greetings and budget alerts. |
| `@hqzyai/dsh-client-ui-workspace` | Groups history by pinned, today, the past seven days and older conversations by default. Preserves employee preferences and waits for the catalog before opening a source conversation. Reports inaccessible sources. |
| `@hqzyai/dsh-client-ui-model-selection` | Adds a managed `model-only` mode that shows available gateway models and hides reasoning effort. A single confirmed model is read-only. Users can refresh the catalog. |
| `@hqzyai/dsh-client-ui-schedule` | Shows scheduling and delivery times, trigger sources, results and missed deliveries caused by missing targets. |
| `@hqzyai/dsh-client-ui-deliverables` | Passes the delivery event number, file index, name and byte count to the file action slot. Reopening history restores the sealed version for the turn. |
| `@hqzyai/dsh-client-ui-sidebar-documentpreview` | Provides an embedded PDF renderer that reads authorized bytes, previews pages and releases the worker on close. |
| `@hqzyai/dsh-client-ui-settings` | Declares `settingsNavigation.openSection(id)` so plugins can open a specific settings section. |
| `@hqzyai/dsh-client-ui-settings-general` | Routes budget alerts and the employee menu to the personal center when the settings shell is available. Keeps the conversation open. |
| `@hqzyai/dsh-client-ui-shortcuts` | Exposes `shortcutReference.open()` for the shared shortcut dialog opened from the employee menu, settings or the keyboard. |

## Updated Host, access and library packages (9)

| Workspace package | Changes |
| --- | --- |
| `@hqzyai/dsh-tool-present` | Seals explicitly delivered workspace files in the employee standard and PTC presets. Checks scope and size and records the file reference. |
| `@hqzyai/dsh-fs` | Adds optional `readBytesAtVersion` with a file version, byte limit and cancellation signal. |
| `@hqzyai/dsh-fs-local` | Reads the complete byte sequence at the requested local file version for sealing. |
| `@hqzyai/dsh-util-file-operations` | Checks file type, size and version around open and read operations to detect concurrent changes. |
| `@hqzyai/dsh-schedule` | Persists trigger sources, receipts and missed deliveries for missing targets. Supports history and result queries. Storage v4 reads v1–v3 records. |
| `@hqzyai/dsh-api-gateway` | Allows omitted trailing JSON parameters declared optional and still validates required parameters. |
| `@hqzyai/dsh-credentials-local` | Supports read-only credentials supplied at launch. Rejects attempts to replace or delete the gateway key injected by AgentOS. |
| `@hqzyai/dsh-llm` | Recognizes LiteLLM budget exhaustion and reports a quota error to the conversation. |
| `@hqzyai/dsh-experimental-liveshare` | Restricts the artifact list, employee notifications, automation history and saved results to the instance owner. |

## Composition, catalogs, tests and documentation (5)

| Workspace package | Changes |
| --- | --- |
| `@hqzyai/dsh-web-app` | Registers three production dependencies and their Cordis IDs. They default to disabled in ordinary Web and are enabled in the employee runtime. Both standard and PTC presets configure file sealing. |
| `@hqzyai/dsh-cordis-client-runner` | Updates generated client API and slot catalogs, including delivery card arguments. |
| `@hqzyai/dsh-cordis-host-runner` | Updates the generated Host API catalog for the new remote services. |
| `@hqzyai/dsh-llm-pi-ai` | Adds model adapter regression tests and documentation for budget errors. The detection logic lives in `dsh-llm`. |
| `@hqzyai/dsh-agent-preset` | Lists employee packages in the DSH package index supplied with the preset. |
