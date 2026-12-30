---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-30-expert-required-skills

[English](2026-12-30-expert-required-skills.md) | 中文

## 概述

用户 RPC 消息来源可按顺序记录所需内置技能，提问文字保持不变。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

旧消息缺少可选字段时保留原有行为。旧读取端忽略新增字段，仍可读取用户正文与已记录的技能调用。旧执行端无法强制检查排队中的专家任务，降级前需等待这些任务结束。

<a id="verification"></a>
## 验证

会话准入测试覆盖依赖缺失、个人技能、重复名称和正常正文。工具测试覆盖整组技能的顺序加载。Web 连续两次提交均将所选技能与正文分别记录。

<a id="dev-note"></a>
## 开发备注

无。
