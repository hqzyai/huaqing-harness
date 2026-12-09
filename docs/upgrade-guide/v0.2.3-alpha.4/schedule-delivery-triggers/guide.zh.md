---
kind: upgrade-guide
description: "升级后的宿主在首次成功写入时将 Schedule 存储标记为版本 3。"
---

# Schedule 写入版本 3 存储

[English](guide.md) | 中文

## 变更

Schedule 宿主读取标为 v1 或 v2 的存储，并保留已有回执。首次成功写入 Schedule 后，存储将标为 v3，v1 和 v2 宿主会拒绝打开。本次写入未涉及的行保留原有字段。SQLite 物理 schema 版本保持不变。

自动化任务页面展示新回执的触发来源。缺少来源字段的旧回执继续显示来源未知。宿主在 Schedule 回执中发送可选的 `trigger` 字段。参阅[存储格式](../../../../packages/schedule/schedule/README.zh.md#storage-format)。

## 迁移

1. 停止旧宿主并备份 profile 数据。JSON 存储须保留 `<DSH_HOME>/storages/schedule.json`。SQLite 存储须按 SQLite 备份流程备份完整的已配置数据库。
2. 同时升级宿主和 Web 客户端。用现有 profile 启动已升级的宿主，打开自动化任务并核对旧回执。选择“立即运行”，确认新回执显示“手动投递”。
3. 写入 v3 后若需回退，先停止已升级的宿主，再恢复升级前的数据并启动旧版本。备份只包含备份时已保存的任务状态及回执。
