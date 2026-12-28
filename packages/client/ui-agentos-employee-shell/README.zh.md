---
description: "在 AgentOS 员工工作台显示员工问候、员工身份和月度金额预算。"
kind: "package-reference"
---

# @hqzyai/dsh-client-ui-agentos-employee-shell

[English](README.md) | 中文

## 概述

新会话首页在可用时使用工作台中的显示姓名问候员工。在 AgentOS 员工工作台打开 **左下角员工菜单 → 个人与设置**，可查看姓名、邮箱、部门和月度预算。页面以人民币显示已用金额、额度和余额，并显示重置时间。没有额度上限时显示 **无上限**。有限预算使用达到 95% 时，个人中心和主会话输入区显示预警。达到上限后显示用尽提醒。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用本包

AgentOS Runtime 在员工工作台入口启用这些功能。从 AgentOS 员工入口打开工作台，建立工作台会话。会话过期后，从同一入口重新打开工作台。临时故障可在分区内重试。在输入区预算提醒中选择**查看用量**，即可打开个人中心查看当月预算。浏览器有权打开设置时显示此操作。

侧边栏底部显示当前员工的姓名和部门。部门名称最多占 14 个汉字的宽度。鼠标悬停在员工信息上、用键盘聚焦或打开菜单时，超长名称会滚动到末尾。打开员工菜单会刷新本月用量。等待响应时，姓名、部门和上次获取的用量保持可见。菜单还可用于进入个人中心、查看快捷键速查或退出登录。A 端确认退出后，浏览器返回员工登录页。

<a id="understand-the-implementation"></a>
## 了解实现

新会话首页标题、主会话输入区和个人中心根据实例的 `/web/` 基址，通过相对路径 `api/agentos/me` 读取版本 1 的响应。浏览器使用现有同源工作台 Cookie 认证。可见的组件共享同时发起的读取。隐藏页面或最后一个调用者退出时取消请求。返回视图后重新读取。个人资料或显示姓名不可用时，首页显示默认标题。输入区读取成功后才显示预算提醒。提醒随输入框宽度变化并对齐两侧边缘。模型网关负责请求准入。

<a id="model-experience"></a>
## 模型体验

无，插件读取个人资料和月度预算，仅供浏览器显示。

#### KV Cache 影响

插件不改变模型输入或 Session 事件。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

预算服务的可用性会影响员工界面。

- 首页问候依赖同一份响应中的有效月度预算。预算服务故障时，首页会显示默认标题，直到个人资料恢复可用。[个人资料响应解析](src/client/personal-center.ts)

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作记录（点击展开）</summary>

修改工作台接口时，请同步更新[浏览器集成测试样例](../../../apps/web/tests/agentos-personal-center.e2e.ts)中的响应字段。

</details>
