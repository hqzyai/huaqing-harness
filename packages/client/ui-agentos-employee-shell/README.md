---
description: "Greet the employee and show employee identity and the monthly monetary budget from the AgentOS Dashboard."
kind: "package-reference"
---

# @hqzyai/dsh-client-ui-agentos-employee-shell

English | [中文](README.zh.md)

## Summary

The New Session home greets you by your Dashboard display name when it is available. Open **Employee menu → Personal settings** in an AgentOS employee Dashboard to see your name, email, department, and monthly budget. The budget shows the amount used, limit, and remaining amount in Chinese yuan, along with the reset time. An uncapped budget displays **Unlimited**. The Personal center and main composer show a warning when usage reaches 95% of a finite budget and display a separate notice when the budget is exhausted.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

The AgentOS Runtime enables these contributions for its employee Dashboard mount. Open the workspace from the AgentOS employee portal to establish the Dashboard session. If the session expires, reopen the workspace from the same portal. Retry temporary failures from the section. In the composer warning, select **View usage** to open Personal center and see the current monthly budget. This action is available when the browser has access to Settings.

The sidebar shows the signed-in employee’s display name and department. The department line fits up to 14 full-width characters. Hover over the employee button, focus it with the keyboard, or open the menu to reveal the end of a longer name. Opening the employee menu refreshes monthly usage. The name, department, and last reported usage stay visible until the request completes. The menu also opens Personal center and the keyboard shortcut reference and lets you sign out through AgentOS. A successful sign-out returns the employee to the A-side login page.

<a id="understand-the-implementation"></a>
## Understand the implementation

The New Session headline, main composer, and Personal center read the version 1 response from `api/agentos/me` relative to the instance's `/web/` base. The existing same-origin Dashboard cookie authenticates the request. Visible contributions share overlapping reads. Hiding the page or removing the last reader cancels the request. Returning to the view reads again. The home uses its standard headline when the profile or display name is unavailable, and the composer displays a budget notice only after a successful read. The notice aligns with the composer card as its width changes. The model gateway controls request admission.

<a id="model-experience"></a>
## Model Experience

None, as the plugin reads private profile and budget data for browser presentation.

#### KV Cache effect

The plugin leaves model inputs and Session events unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

Budget service availability affects the employee views.

- The greeting depends on a valid monthly budget in the same response. A budget service failure can leave the standard home title visible until the profile responds again. [Profile response parser](src/client/personal-center.ts)

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

For Dashboard contract changes, update the [browser integration fixture](../../../apps/web/tests/agentos-personal-center.e2e.ts) with the matching response fields.

</details>
