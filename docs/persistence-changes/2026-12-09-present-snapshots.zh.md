---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-09-present-snapshots

[English](2026-12-09-present-snapshots.md) | 中文

## 概述

显式交付文件时增加可选的附件引用，记录已封存的文件字节。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-09-present-snapshots
baseline: false
changes:
  - root: "event:deliverables/presented"
    previous: "2026-09-11-initial"
    after: "540849e4b3d2194b0a05d25aab91835740774857cab5c3b741659dd3678d4cea"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

早期交付没有快照，仍指向源路径。旧读取方使用原有的轮次、调用标识和文件列表，忽略新增 snapshots。支持快照的读取方在该字段缺失时按源路径声明处理。事件及文件头版本保持原值。

<a id="verification"></a>
## 验证

present 与本地文件系统专项测试通过 104 项，按平台跳过 2 项。测试覆盖默认声明、按版本读取期间的同路径替换、总字节限制以及覆写原路径后仍可读到已交付字节。

<a id="dev-note"></a>
## 开发备注

无。
