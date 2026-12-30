---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-30-expert-required-skills

English | [中文](2026-12-30-expert-required-skills.zh.md)

## Summary

User RPC messages may carry an ordered list of required built-in skills on their source. The prompt text stays unchanged.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-30-expert-required-skills
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "2ac7e37a4a720d0fa8bdded1f05f66e24cce4e726027482ee50456a4c8c69b98"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "891c2184fd364ee09ec5784f967fc49a7c8dffa7f848dc56506cf5b62196c04b"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "1aaf8ac17af26e396bf0f2c6cb736030d1ced3e30d93a61e6b8fa6b44682a375"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "e70de5c4ec617b0855b3ad7565e0cd7890ea914c0357bb01ac9b8d0de16402f7"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing messages omit the optional field and keep their previous behavior. Older readers ignore the field and still read the user content and recorded skill invocations. Complete pending expert turns before downgrading because an older runner cannot enforce the selection.

<a id="verification"></a>
## Verification

The Session admission tests cover missing and personal skills, duplicate names and accepted text. The tool tests cover ordered group injection. Two consecutive Web prompts recorded the selected skill separately from their content.

<a id="dev-note"></a>
## Dev Note

None.
