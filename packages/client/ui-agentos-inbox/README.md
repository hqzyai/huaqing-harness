---
description: "Review sealed publications and Schedule updates in an AgentOS employee workspace."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-agentos-inbox

English | [中文](README.zh.md)

## Summary

Track new file publications and Schedule updates for the owner of one employee Runtime. Read marks follow the employee across browsers.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

Open **Notifications** in the [AgentOS employee Runtime](../../../deploy/agentos-runtime/README.md). Each explicitly sealed file version and each acknowledged Schedule message counts as one update. A scheduled message delivered on behalf of several tasks appears once. Open the source conversation from an update. The Notifications page stays open with a notice if the source is unavailable. Schedule notices show delivery time. Select **Check run outcome** to read the recorded conversation result, including known failure causes such as an exhausted model quota. You can retry if the result is unavailable. The source conversation shows subsequent Agent activity. When a run could not reach a missing destination, its notification names the task and shows **View run records**. This opens the saved Records view without activating a Session. The navigation badge shows the exact number of your unread retained notifications across all pages and returns with a fresh count after reconnecting. The compact sidebar uses 99+ for larger totals and keeps the exact number in the button’s accessible description.

Mark an update as read to save its status in your employee instance. Select **Mark all as read** to acknowledge the retained publications and Schedule updates captured by that action, including older pages. Updates added after their source is captured stay unread even if they have the same timestamp. Reopening the page, reconnecting, restarting the Runtime, or opening the same instance in another browser preserves saved read status.

<a id="understand-the-implementation"></a>
## Understand the implementation

The Host merges bounded pages from the sealed publication catalogue and saved Schedule receipts and refusals. Only the authenticated owner may access the service. Publication and delivery rows use the owner’s access to their source Sessions. The `employeeInbox.deliveryOutcome` Remote verifies the exact retained Schedule message and the destination Session’s access before returning the recorded result. The lookup cancels when its row leaves the page. A refusal is tied to its retained task because it has no destination Session. The inbox stores read timestamps in the private Runtime storage domain `employee_inbox`. An acknowledgment returns after persistence. The source Session and Schedule stores supply the notification content after restart. A bulk acknowledgment saves both source positions in one write and keeps existing first-read times.

<a id="model-experience"></a>
## Model Experience

None, as the inbox projects records for the employee and records read times without adding model inputs.

#### KV Cache effect

Opening the inbox and marking updates read leave model requests and Session events unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

The inbox uses the retention rules of its source records.

- The feed shows only records still retained by [Artifacts](../ui-artifacts/README.md) and [Schedule](../../schedule/schedule/README.md).
- Deleting a Schedule task removes its saved runs. The configured Schedule retention settings bound which runs appear. [Schedule guide](../../../docs/user/guide/schedule.md)

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

When changing receipt ordering or read acknowledgments, keep the [Host regression tests](tests/inbox.host.spec.ts) aligned with the catalogue and Schedule stores.

</details>
