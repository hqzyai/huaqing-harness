# AgentOS employee Web development milestones

English | [中文](development-milestones.zh.md)

## Goal and scope

Deliver the employee Web plugins in `feat/add-plugin` and verify the employee profile as one Runtime image. A supplies employee login. Another developer supplies the experts and skills plugin. This work integrates that plugin and implements the employee UI, business task presentation, artifacts, inbox, automation, and Runtime composition.

## Plugin sequence

| Task | Owner | Acceptance | Implementation | Acceptance status |
| --- | --- | --- | --- | --- |
| EMP-01 | `ui-conversation` | Standalone home contributions work before Session creation and leave the live composer intact. Integrate the employee entry actions once their providers are available. | Home Slots and verified employee greeting implemented; expert actions pending | 77 focused tests and Chrome startup checks passed; employee acceptance pending |
| EMP-02 | `ui-workspace` | Group employee history by date and preserve the existing Session actions and search. | Date view and Runtime content search implemented | 601 focused tests and Chrome history/search checks passed; employee acceptance pending |
| EMP-03 | `ui-model-selection` and `ui-settings-models` | Use verified gateway model visibility and apply the employee display and selection policy. | Managed picker and Models settings visibility implemented; task lock and service permissions pending | Picker and profile checks passed; employee acceptance pending |
| EMP-04 | `ui-schedule` and `dsh-schedule` | Show delivery and execution outcomes from their recorded sources. Verify restart and suspension behavior. | Delivery times, trigger source and persisted Session-turn outcome implemented | Chromium replay and Schedule tests passed; employee acceptance pending |
| EMP-05 | `agentos-employee-runtime` | Check employee and resource ownership. Retain resumable task and delivery operation records. | Instance Web activation and owner guards implemented. Integration with the existing A task ledger and resumable Runtime task operations are pending | Authenticated local CLI verified; A integration pending |
| EMP-06 | `ui-agentos-employee-shell` | Mount employee home, authorised navigation and settings with A employee and usage data. | Personal center and home greeting implemented. Integration with A business grants is pending | Cookie contract and local Chromium passed; paired deployment pending |
| EMP-07 | `ui-agentos-tasks` | Persist material and confirmation state and verify an OA draft can be reconciled and corrected. | Pending | Pending |
| EMP-08 | `dsh-client-ui-artifacts` | List authorised cross-Session deliveries and preview the published file version. | Immutable publication, paged search and filters, text, raster image, PDF and Office previews, and download implemented; OA and expert artifacts pending | Owner access, Chromium and Runtime CLI passed; paired deployment pending |
| EMP-09 | `ui-agentos-inbox` | Restore per-employee durable notifications and read state after reconnect. | Instance publications, Schedule deliveries, and individual and bulk read state implemented; organization messages pending | Restart and Chromium recovery passed; paired deployment pending |
| EMP-10 | AgentOS Runtime composition | Load all feature entries from one built image and verify the A route and two independent employees. | Employee Web mounts the verified components | Built CLI and offline Linux image smoke passed; paired deployment pending |

## Plugin development records

Record actual changes, interface and deployment instructions, verification commands and results, and pending external evidence after each plugin change. Keep package behavior in the owning README. The table distinguishes implementation from acceptance.

### EMP-01 ui-conversation

The first change introduces `conversation.hero.headline` and `conversation.hero.suggestions`. The [package README](../packages/client/ui-conversation/README.md#shell-and-standard-props) describes the supported occurrences. Employee data and entry actions depend on the employee shell and the experts plugin. The new tests cover a home without a Session, headline fallback, embedded isolation, and keeping the composer alive when a Session starts.

`pnpm exec vitest run packages/client/ui-conversation/tests/skeleton.client.spec.tsx packages/client/ui-conversation/tests/apply-inject.client.spec.tsx` passed 77 tests. `pnpm run verify-client-ui-i18n` and pairing for the three changed documents passed. The source and built artifact checks passed before the history view change. Full GUI tests went red on the same three settings and reconnect tests reproduced on the original development branch. The Chromium startup checks verify that connecting the first Workspace preserves the live composer and reopening keeps the composer visible while the Session snapshot is pending. The browser fixture now expects the Huaqing brand image shipped by the development branch.


### EMP-02 ui-workspace and Runtime search

The [Workspace plugin](../packages/client/ui-workspace/README.md) now exposes **By date** in **View options**, using browser-local calendar days. The managed Runtime defaults to date grouping until the employee saves a view preference. The previous sorting and drag order remain available in the other views. The [Runtime profile](../deploy/agentos-runtime/README.md) opens its in-memory message index on the first content search.

`pnpm exec vitest run packages/client/ui-workspace/tests` passed all 601 tests, including calendar boundaries, restored preferences, and manual order. The rebuilt Workspace browser also passed all three recency checks, including the configured default with no saved view. `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` passed all 9 tests. The browser replay finds an unopened Session by message content. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/workspace-recency.e2e.ts apps/web/tests/startup-auto-selection.e2e.ts` passed all four Chromium checks, including switching to date grouping and back to the previous order. Two Runtime smokes passed for gateway rejection and CLI inference with ownership registration.

### EMP-03 dsh-api-gateway

The browser Remote now accepts omitted trailing JSON arguments when their descriptor accepts undefined. `models.catalog()` uses the default cache policy, and `models.catalog(true)` forces a refresh. The Client and Host continue to reject omitted required fields. The [Gateway README](../packages/api/gateway/README.md#client-service-clientremote-ctx-key-remote) describes call semantics.

`pnpm exec vitest run packages/api/gateway/tests/gateway.client.spec.ts packages/api/settings-controller/tests/models.host.spec.ts` passed 145 tests. After rebuilding Gateway, `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/navigation-panes.e2e.ts -t 'finds an unopened seeded session'` passed. The employee model presentation has separate acceptance in EMP-03.

### EMP-03 ui-model-selection and ui-settings-models

The [model selection plugin](../packages/client/ui-model-selection/README.md) accepts `presentation: model-only` from the [AgentOS Runtime overlay](../deploy/agentos-runtime/README.md). A confirmed selectable model becomes read-only when it is the only model. The picker stays available with alternatives or a catalog that needs recovery. The `/model` command refreshes the same directory. The overlay disables `ui-settings-models` to remove the self-service Models page and its setup prompt. Service permissions and the model lock during an active expert task require employee integration.

`pnpm exec vitest run packages/client/ui-model-selection/tests` passed 115 tests. `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` passed 9 tests. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/model-only.e2e.ts` passed in Chromium, including reacting to a catalog change and selecting a second model. The source and artifact build passed for the plugin change.

### EMP-04 ui-schedule

The [Schedule UI](../packages/client/ui-schedule/README.md) shows the saved inbox acknowledgement and the planned or requested time separately in **Delivery records**. Open a saved target Session to see the conversation that handled the delivery. The [Schedule Host](../packages/schedule/schedule/README.md#storage-format) stores the trigger with each new receipt. Historical v1 and v2 receipts retain their existing fields and show an unknown source. The [v3 upgrade guide](upgrade-guide/v0.2.3-alpha.4/schedule-delivery-triggers/guide.md) explains backup and rollback. Select **Check session turn outcome** on one receipt. The Host matches the scheduled message to an actual step in its target Session and reads that turn’s saved end reason. The result is unknown until the log supports a match. Deliveries batched into one message share a Session turn.

`pnpm exec vitest run packages/client/ui-schedule/tests packages/schedule/schedule/tests` passed 1,614 tests, including recovery of the same queued delivery after restart, time-source behavior and receipt pagination. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/schedule-after.e2e.ts -t 'batches one latest occurrence'` passed against the rebuilt client, using the runtime's saved receipts and produced conversation.

The v3 sources passed 1,619 Schedule tests and 97 JSON/SQLite backend tests in an isolated checkout. The branch rerun of `storage-evolution.spec.ts` and `delivery-history.client.spec.tsx` passed 68 tests. Tests verify timed, manual and external triggers after restart, an unchanged v2 file during reads, and explicit rejection by a v2 reader after the first v3 write.

The affected suites passed 2,300 tests. After correcting type-check findings, the complete build, 74 focused regression tests, and 13 Chromium replay tests passed. The browser replay schedules an actual delivery, persists its destination Session, and retrieves the completed turn from one receipt.

### EMP-06 ui-agentos-employee-shell

The [employee shell plugin](../packages/client/ui-agentos-employee-shell/README.md) adds **Settings → Personal center**. It reads identity, department and CNY budget using the existing Dashboard Cookie. Browser requests are scoped to the instance-relative `api/agentos/me` route. The view aborts its request when it closes or becomes hidden, offers retry for temporary errors, and prompts the employee to reopen the A workspace when the session expires. The [Runtime profile](../deploy/agentos-runtime/README.md) enables the plugin only for its configured instance Web mount. The standalone home also greets the employee by their confirmed display name. It reads the same employee endpoint while visible and keeps the default conversation headline if a name is unavailable. The expert shortcuts require the expert provider. Usage history and external connector status depend on their respective data sources.

`pnpm exec vitest run packages/client/ui-agentos-employee-shell/tests` passed 21 tests. `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` passed 10 tests. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-personal-center.e2e.ts` exercised the built settings UI, a prefixed instance URL, a temporary budget failure and an expired session. The subsequent Chromium replay also checked the home greeting, fallback headline, and retained composer. The current A BFF working tree passed its employee Dashboard contract test and task suite in an isolated environment, 14 tests in total.

### EMP-08 tool-present and fs-local

The [present tool](../packages/deliverables/tool-present/README.md) can seal an immutable copy of each file on successful publication. Its optional `snapshot` configuration names the allowed absolute directory and maximum combined bytes. The [local filesystem](../packages/fs/fs-local/README.md) verifies the open file's version before and after the read. The Session event links the original file metadata to the sealed copy; earlier events continue to describe their original source paths. The [persistence record](persistence-changes/2026-12-09-present-snapshots.md) documents reader compatibility.

`pnpm exec vitest run packages/fs/fs-local/tests/filesystem.spec.ts packages/fs/fs-sandbox/tests packages/deliverables/tool-present/tests packages/client/ui-deliverables/tests/present-open.host.spec.ts` passed 171 tests with two platform skips. The build and persistence compatibility check passed.

### EMP-08 dsh-client-ui-artifacts

The [Artifacts plugin](../packages/client/ui-artifacts/README.md) rebuilds its paged index from durable file publications across the instance's Sessions. The owner-only `artifacts.list` Remote returns filenames, sizes, publication times, and source Session receipts. The instance-relative `api/artifacts.download` route serves that same sealed file version for downloads and supported text and PDF previews. The PDF preview reuses the document viewer’s Worker and renders one page at a time. The panel filters by filename family and publication time before pagination and can refresh from the first page. The employee Runtime enables the plugin in its identified Web mount. File sealing is limited to the instance Workspace and defaults to 16 MiB per publication. Expert attribution and OA draft records still require their publishing services.

`pnpm exec vitest run packages/client/ui-artifacts/tests packages/client/ui-workspace/tests/config.host.spec.ts` passed 18 tests, including owner and guest authorization and attachment verification. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` verified that preview and download keep the original filename and bytes after the working file changes. `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs deploy/agentos-runtime/smoke.test.mjs` with the built CLI passed all 17 checks, including the employee Web and WebSocket routes and artifacts listing. The Chromium rerun also verified file-type and publication-time filters before reading the sealed bytes.

The owner-only `api/artifacts.officePreview` route feeds the exact sealed Office version into the installed Office Kit and displays its PDF output. The input and preview limits are 16 MiB, with a default 10-second conversion deadline inside A’s 12-second default proxy timeout. The original download reads the sealed Office file. The final affected package run passed 800 tests. Chromium replay passed 20 checks across seven files, including conversion from a sealed DOCX after the working copy changes.

PNG, JPEG, GIF, and WebP previews read the sealed bytes from `api/artifacts.download` and render them as images. Each preview is limited to 16 MiB. `pnpm exec vitest run packages/client/ui-artifacts/tests` passed 79 tests with 100% measured coverage for the package source. The complete build and the built Chromium artifact scenario passed, including decoding the original PNG after the working copy changed and releasing its preview URL when closed.

Search by the sealed file name or current source conversation title. `artifacts.list` accepts an optional `query`, up to 128 UTF-16 code units. Host title lookups batch unique, authorized source Sessions through Session Query. The same search and access checks apply before pagination. Related business numbers require their publishing service. The package tests cover renamed Sessions, cancellation, revoked access, and search across multiple pages. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` verified search by file name and a persisted Session title, and clearing the search.

### EMP-09 ui-agentos-inbox

The [Notifications plugin](../packages/client/ui-agentos-inbox/README.md) reads retained artifact publications and acknowledged Schedule deliveries. A shared Schedule message appears once. Owner-only Remotes list notifications, acknowledge individual read timestamps after storage commits, and signal when clients should reload. On restart the instance reuses the same source records and read marks. Deleting a Schedule task also removes its delivery history from Notifications. The view opens the source Session through Workspace navigation.

The command `pnpm exec vitest run packages/client/ui-agentos-inbox/tests packages/client/ui-artifacts/tests packages/client/ui-sidebar-documentpreview/tests/pdf-body.client.spec.tsx packages/client/ui-sidebar-documentpreview/tests/pdf-registration.client.spec.ts packages/schedule/schedule/tests/delivery-history.spec.ts packages/experimental/liveshare/tests/endpoint-classification.client.spec.ts` passed 72 tests. Host tests cover restart, owner access, same-time pagination, and concurrent read marking. `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts apps/web/tests/agentos-inbox.e2e.ts` passed both Chromium tests, including PDF rendering and Worker release, keyboard read marking, and a new browser context restoring the same read state.

Use **Mark all as read** to acknowledge all retained workspace notifications. The owner-only `employeeInbox.markAllRead` Remote captures publication sequences and Schedule message identities, then records the read state in one durable write. A notification outside that capture keeps its unread state even with the same timestamp. Later reads preserve the original acknowledgment time and the plugin can still load existing individual read marks. The expanded Host and Client lane passed 49 tests with 100% Inbox source coverage. The full build and both Chromium Inbox checks passed, including new publications and a fresh browser context.

### EMP-05 and EMP-10 AgentOS Runtime

The [employee profile](../deploy/agentos-runtime/README.md) activates the employee shell, Artifacts and Notifications when the declared instance ID matches the BFF-proxied instance Web path. The instance owns its Session logs, attachments and read marks. `pnpm run build` passed all 10 gates. The final Chromium replay passed 21 checks across seven files. The Runtime catalog, live-catalog and smoke tests passed all 17 checks with the built CLI, including authenticated Web, WebSocket, Artifacts, Notifications and the two shipped presets. The earlier local Linux arm64 image passed the same 17 checks with `--network none`. Its local manifest digest is `sha256:36e1be1a2215781d43daf78fc091bac9d2c3f5f2a60b4b1b0a6545f4b3c566dd`, and its `org.opencontainers.image.revision` label identifies the tested source. The final local build and Chromium checks also cover artifact search, raster preview and bulk read marking. The deployed A and DSH pair still needs acceptance with two real employee accounts.

The final combined coverage run passed 188 tests across 17 files. V8 measured 100% statement, branch, function and line coverage for the three new plugins, the shared PDF reader and the two new Schedule readers. The tests include access checks, cancelled reads, pagination and durable read state.

## Integration dependencies

The A working tree on `rbac-dev` at `e88adbc2`, including its staged changes, documents the employee Dashboard session in `docs/employee-client-integration.md`. Its Cookie-authenticated `GET /agent-instances/{id}/web/api/agentos/me` provides identity, department and monthly budget. A handles the login at `/client/login`. At `/client`, A opens the default employee instance through `POST /agent-instances/{id}/dashboard/session` and redirects the browser to the instance Web mount. Paired deployment requires an A build with these routes. The Dashboard Cookie is scoped to the instance Web mount. The existing A task ledger at `/me/task-runs` requires an employee Bearer credential for registration, listing, details and events. Its artifact fields carry metadata. Employee task handling and materials need access from the workspace and an acknowledged Harness event interface. The Harness instance environment does not configure event reporting. The A Runtime event endpoint accepts Hermes events. OA drafts require an authorized OA operator mapping and a reconciliation source. Organization notifications require an employee-scoped API for messages and read state. Expert navigation, skills and launch require the other developer's expert plugin and deployed Registry configuration.
