---
description: "从 AgentOS 员工工作台读取员工身份和月度金额预算。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-agentos-employee-shell

[English](README.md) | 中文

## 摘要

在 AgentOS 员工工作台打开 **设置 → 个人中心**，可查看姓名、邮箱、部门和月度预算。页面以人民币显示已用金额、额度和余额，并显示重置时间。没有额度上限时显示 **无上限**。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)

<a id="use-this-package"></a>
## 使用本包

AgentOS Runtime 在员工工作台入口启用此分区。从 AgentOS 员工入口打开工作台，建立工作台会话。会话过期后，从同一入口重新打开工作台。临时故障可在分区内重试。

<a id="understand-the-implementation"></a>
## 了解实现

选中个人中心后，分区根据实例的 `/web/` 基址，通过相对路径 `api/agentos/me` 读取版本 1 的个人资料。浏览器使用现有同源工作台 Cookie 认证。请求禁止重定向和缓存。关闭分区、隐藏页面或卸载插件时会取消请求。返回页面后重新读取。插件只在可见分区的内存中保存个人资料。

<a id="model-experience"></a>
## 模型体验

无，分区读取个人资料和月度预算，仅供浏览器显示。

#### KV Cache 影响

分区不改变模型输入或 Session 事件。
