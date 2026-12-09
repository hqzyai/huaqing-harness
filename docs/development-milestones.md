# AgentOS employee Web development milestones

English | [中文](development-milestones.zh.md)

## Goal and scope

Deliver the employee Web plugins in `feat/add-plugin` and verify the employee profile as one Runtime image. A supplies employee login. Another developer supplies the experts and skills plugin. This work integrates that plugin and implements the employee UI, business task presentation, artifacts, inbox, automation, and Runtime composition.

## Plugin sequence

| Task | Owner | Acceptance | Implementation | Acceptance status |
| --- | --- | --- | --- | --- |
| EMP-01 | `ui-conversation` | Standalone home contributions work before Session creation and leave the live composer intact. Integrate the employee entry actions once their providers are available. | Home Slots implemented; employee actions pending | 77 focused tests passed; full acceptance pending |
| EMP-02 | `ui-workspace` | Group employee history by date and preserve the existing Session actions and search. | Date view and Runtime content search implemented | Focused tests passed; assembled acceptance pending |
| EMP-03 | `ui-model-selection` and `ui-settings-models` | Use verified gateway model visibility and apply the employee display and selection policy. | Pending | Pending |
| EMP-04 | `ui-schedule` and `dsh-schedule` | Show delivery and execution outcomes from their recorded sources. Verify restart and suspension behavior. | Pending | Pending |
| EMP-05 | `agentos-employee-runtime` | Check employee and resource ownership. Retain resumable task and delivery operation records. | Pending | Pending |
| EMP-06 | `ui-agentos-employee-shell` | Mount employee home, authorised navigation and settings with A employee and usage data. | Pending | Pending |
| EMP-07 | `ui-agentos-tasks` | Persist material and confirmation state and verify an OA draft can be reconciled and corrected. | Pending | Pending |
| EMP-08 | `dsh-client-ui-artifacts` | List authorised cross-Session deliveries and preview the published file version. | Pending | Pending |
| EMP-09 | `ui-agentos-inbox` | Restore per-employee durable notifications and read state after reconnect. | Pending | Pending |
| EMP-10 | AgentOS Runtime composition | Load all feature entries from one built image and verify the A route and two independent employees. | Pending | Pending |

## Plugin development records

Record actual changes, interface and deployment instructions, verification commands and results, and pending external evidence after each plugin change. Keep package behavior in the owning README. The table distinguishes implementation from acceptance.

### EMP-01 ui-conversation

The first change introduces `conversation.hero.headline` and `conversation.hero.suggestions`. The [package README](../packages/client/ui-conversation/README.md#shell-and-standard-props) describes the supported occurrences. Employee data and entry actions depend on the employee shell and the experts plugin. The new tests cover a home without a Session, headline fallback, embedded isolation, and keeping the composer alive when a Session starts.

`pnpm exec vitest run packages/client/ui-conversation/tests/skeleton.client.spec.tsx packages/client/ui-conversation/tests/apply-inject.client.spec.tsx` passed 77 tests. `pnpm run verify-client-ui-i18n` and pairing for the three changed documents passed. The source and built artifact checks passed before the history view change. Full GUI tests went red on the same three settings and reconnect tests reproduced on the original development branch. Assembled Web acceptance is in progress.


### EMP-02 ui-workspace and Runtime search

The [Workspace plugin](../packages/client/ui-workspace/README.md) now exposes **By date** in **View options**, using browser-local calendar days. Recent history is opt-in through the menu. The previous sorting and drag order remain available in the other views. The [Runtime profile](../deploy/agentos-runtime/README.md) opens its in-memory message index on the first content search.

`pnpm exec vitest run packages/client/ui-workspace/tests` passed all 597 tests, including grouping at day boundaries and preserving the prior manual order. `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` passed all 9 tests. The final built Web check covers the employee profile and dev fixture environments separately.

## Integration dependencies

The team needs the current A interfaces for employee identity and usage, task actions and material confirmation, artifact access, and notification read state. The historical BFF event request fields differ from the current Runtime. Live acceptance also requires the experts and skills deliverable. Session history, model selection, and automation UI can proceed independently.
