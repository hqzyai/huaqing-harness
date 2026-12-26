---
kind: upgrade-guide
description: "AgentOS 托管对话未配置输出上限时，默认由网关决定上限。"
---

# AgentOS 托管对话的输出上限

[English](guide.md) | 中文

## 变更

网关未声明输出上限时，旧版托管镜像会指定备用上限。新版托管对话请求默认省略 `max_tokens` 和 `max_completion_tokens`，由网关或模型决定上限，回复长度、耗时和费用可能发生变化。网关明确声明的输出上限仍优先。上下文窗口和压缩摘要上限继续独立配置。

## 迁移

1. 从实例配置中移除 `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS`。如需使用网关默认值，请勿设置 `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS`。如需为所有对话模型保留固定备用上限，将其设为正整数，例如 `16384`。
2. 用新版镜像和原数据卷重建实例，刷新模型目录。选择未声明输出上限的路由，确认下一次对话请求省略这两个字段，或通过 `max_tokens` 发送指定的备用上限。选择明确声明上限的路由，确认请求遵守该上限。
