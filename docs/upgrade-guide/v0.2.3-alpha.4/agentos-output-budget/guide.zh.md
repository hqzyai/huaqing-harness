---
kind: upgrade-guide
description: "AgentOS 托管镜像改用 AGENTOS_HARNESS_MAX_OUTPUT_TOKENS 为所有对话模型统一设置备用输出上限。"
---

# AgentOS 托管镜像统一对话模型的备用输出上限

[English](guide.md) | 中文

## 变更

网关未声明输出上限时，旧版托管镜像为 `dashscope` 默认分配 16384 个输出 token，其他对话模型默认分配 4096 个。新版托管镜像统一默认分配 16384 个，运行时忽略 `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS`。网关明确声明的输出上限仍优先。更长的回复可能增加费用。

## 迁移

1. 从实例配置中移除 `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS`。如需调整备用上限，将 `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` 设为正整数。单个路由的输出上限在网关中配置。
2. 用新版镜像和原数据卷重建实例。选择未声明输出上限的对话路由，刷新模型目录，确认下一次主对话请求的 `max_tokens` 与配置值一致。
