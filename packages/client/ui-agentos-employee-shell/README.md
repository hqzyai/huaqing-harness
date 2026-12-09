---
description: "Greet the employee and show employee identity and the monthly monetary budget from the AgentOS Dashboard."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-agentos-employee-shell

English | [中文](README.zh.md)

## Summary

The New Session home greets you by your Dashboard display name when it is available. Open **Settings → Personal center** in an AgentOS employee Dashboard to see your name, email, department, and monthly budget. The budget shows the amount used, limit, and remaining amount in Chinese yuan, along with the reset time. An uncapped budget displays **Unlimited**.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)

<a id="use-this-package"></a>
## Use this package

The AgentOS Runtime enables these contributions for its employee Dashboard mount. Open the workspace from the AgentOS employee portal to establish the Dashboard session. If the session expires, reopen the workspace from the same portal. Retry temporary failures from the section.

<a id="understand-the-implementation"></a>
## Understand the implementation

The New Session headline and the selected Settings section read the version 1 personal-center response from `api/agentos/me` relative to the instance's `/web/` base. The browser authenticates with the existing same-origin Dashboard cookie. Reads forbid redirects and caching. Leaving the active view, hiding the page, and unloading the plugin cancel its read. Returning to the view reads again. The plugin keeps the profile only in the visible view's memory. The home displays its standard headline when the profile or display name is unavailable.

<a id="model-experience"></a>
## Model Experience

None, as the plugin reads private profile and budget data for browser presentation.

#### KV Cache effect

The plugin leaves model inputs and Session events unchanged.
