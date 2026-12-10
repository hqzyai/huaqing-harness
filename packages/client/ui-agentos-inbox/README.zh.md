---
description: "查看 AgentOS 员工工作区内的封存产物发布和自动化消息。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-agentos-inbox

[English](README.md) | 中文

## 概述

查看员工实例的新产物发布和自动化消息。已读标记保存到该实例，可跨浏览器恢复。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

在 [AgentOS 员工 Runtime](../../../deploy/agentos-runtime/README.zh.md) 中打开**通知**。每个显式封存的文件版本和每条已确认的自动化消息各产生一条通知。多个任务共用的同一条自动化消息只显示一次。可从通知打开来源会话。来源不可用时保留通知页面并显示提示。自动化通知显示投递时间。选择**查看执行结果**可读取已保存的会话轮次结果，其中包括模型额度耗尽等明确的失败原因。暂时无法读取时可重试。后续 Agent 活动可在来源会话查看。目标会话不存在时，通知显示任务名，并提供**查看运行记录**入口。入口打开该任务的投递记录，无需激活会话。导航角标统计本人在所有页面的未读保留通知，重新连接后会刷新数字。收起侧栏时，大于 99 的数量显示为 99+，按钮的无障碍描述仍提供精确数量。

标记已读会将状态保存到本人的员工实例。选择**全部已读**会确认本次操作捕获的产物发布和自动化消息，包括较早页面中的消息。来源快照之后新增的消息继续显示为未读，即使时间戳相同。重新打开页面、重新连接、重启 Runtime 或从另一浏览器打开同一个实例时，已保存的状态仍然有效。

<a id="understand-the-implementation"></a>
## 了解实现

Host 从封存产物目录和自动化回执、未投递记录合并分页。仅通过身份验证的实例所有者可访问此服务。读写产物和投递通知时校验来源会话权限。`employeeInbox.deliveryOutcome` 返回已保存的结果前校验准确的投递标识和目标会话权限。消息离开页面时取消读取。未投递通知关联仍保留的任务，此时没有目标会话。通知将已读时间保存至本实例的私有存储域 `employee_inbox`。持久化完成后才返回确认。重启后由会话和自动化存储恢复通知内容。 批量确认在一次写入中保存两个来源的位置，并保留已保存的首次阅读时间。

<a id="model-experience"></a>
## 模型体验

无。通知从已有记录生成，已读时间只供员工界面使用。

#### KV Cache 影响

打开通知和标记已读均不改变模型请求或会话事件。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

通知遵循来源记录的保留规则。

- 列表只显示[产物](../ui-artifacts/README.zh.md)和[自动化](../../schedule/schedule/README.zh.md)仍保留的记录。
- 删除自动化任务会同时删除该任务的运行记录。自动化配置的保留规则决定哪些运行记录仍可见。[自动化使用指南](../../../docs/user/guide/schedule.zh.md)

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作记录（点击展开）</summary>

修改收据排序或已读确认时，请让 [Host 回归测试](tests/inbox.host.spec.ts)与产物目录和自动化存储保持一致。

</details>
