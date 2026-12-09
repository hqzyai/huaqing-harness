---
description: "查看 AgentOS 员工工作区内已封存产物发布和已确认的自动化投递。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-agentos-inbox

[English](README.md) | 中文

## 概览

查看员工实例的新产物发布和自动化投递。已读标记保存到该实例，可跨浏览器恢复。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)

<a id="use-this-package"></a>
## 使用此包

在 [AgentOS 员工 Runtime](../../../deploy/agentos-runtime/README.zh.md) 中打开**通知**。每个显式封存的文件版本和每条已确认的自动化消息各产生一条通知。多个任务共用的同一条自动化消息只显示一次。可从通知打开来源会话。自动化通知显示投递时间，后续 Agent 活动可在来源会话查看。

标记已读会将状态保存到本人的员工实例。重新打开页面、重新连接、重启 Runtime 或从另一浏览器打开同一个实例时，已保存的状态仍然有效。通知显示[产物](../ui-artifacts/README.zh.md)和[自动化](../../schedule/schedule/README.zh.md)仍保留的记录。删除自动化任务会同时删除该任务的投递历史。自动化配置的保留期限和条数也会限制可见范围。

<a id="understand-the-implementation"></a>
## 了解实现

Host 从封存产物目录和自动化投递历史合并分页。仅通过身份验证的实例所有者可访问此服务。读取通知和标记已读均校验对来源会话的访问权限。通知将已读时间保存至本实例的私有存储域 `employee_inbox`。持久化完成后才返回确认。重启后由会话和自动化存储恢复通知内容。

<a id="model-experience"></a>
## 模型体验

无。通知从已有记录生成，已读时间只供员工界面使用。

#### KV Cache 影响

打开通知和标记已读均不改变模型请求或会话事件。
