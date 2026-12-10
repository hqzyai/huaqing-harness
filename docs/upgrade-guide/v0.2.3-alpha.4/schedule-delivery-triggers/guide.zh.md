---
kind: upgrade-guide
description: "升级后的宿主在首次成功写入时将 Schedule 存储标记为版本 4。"
---

# Schedule 写入版本 4 存储

[English](guide.md) | 中文

## 变更

Schedule 宿主读取标为 v1 至 v3 的存储，并保留已有回执。首次成功写入 Schedule 后，存储将标为 v4。最高支持 v3 的宿主会拒绝打开。本次写入未涉及的行保留原有字段。SQLite 物理 schema 版本保持不变。

自动化任务页面展示新回执的触发来源。缺少来源字段的旧回执继续显示来源未知。运行记录也展示已确认的目标缺失。宿主保留现有回执接口，更新后的页面调用 `schedule.runHistory`。参阅[存储格式](../../../../packages/schedule/schedule/README.zh.md#storage-format)。

## 迁移

1. 停止旧宿主并备份 profile 数据。JSON 存储须保留 `<DSH_HOME>/storages/schedule.json`。SQLite 存储须按 SQLite 备份流程备份完整的已配置数据库。
2. 同时升级宿主和 Web 客户端。用现有 profile 启动已升级的宿主，打开自动化任务并核对旧回执。选择“立即运行”，确认新回执显示“手动投递”。
3. 写入 v4 后若需回退，先停止已升级的宿主，再恢复升级前的数据并启动旧版本。备份只包含备份时已保存的任务状态及回执。
