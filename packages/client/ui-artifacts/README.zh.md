---
description: "浏览 AgentOS 员工独占 Runtime 中由 Session 发布的不可变文件。"
kind: "package-reference"
---

# @hqzyai/dsh-client-ui-artifacts

[English](README.md) | 中文

## 概述

打开**产物**，可按文件名或来源会话标题搜索，按文件类型或发布时间筛选，也可刷新列表。每行显示文件名、大小、发布时间和可用的最新来源会话标题。点击来源后，工作区目录就绪即可打开会话。来源不可用时保留产物页面并显示提示。支持预览适用的文件和下载封存版本。来源会话归档后仍可获取封存文件。在工作区取消归档后，可从产物页打开来源会话。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

[AgentOS Runtime](../../../deploy/agentos-runtime/README.zh.md)在具有独立 Session 存储的员工实例上启用此插件。standard 和 PTC 预设通过[交付工具](../../deliverables/tool-present/README.zh.md)封存实例工作区内的文件。浏览器以 Runtime owner 身份连接。

在会话回复下方，每个已封存文件的交付卡片上都有下载按钮。重新打开会话后，点击按钮仍会下载该轮发布的版本。将鼠标悬停在下载按钮上，浏览器会提示要下载的文件名。下载失败时，可在原卡片上点击**重试**。

可用纯文本预览不超过 1 MiB 的文本、Markdown、CSV、TSV、日志和 JSON 文件。不超过 16 MiB 的封存 PDF、PNG、JPEG、GIF 和 WebP 文件可预览。PDF 按页显示。相同大小限制内的 DOC、DOCX、XLS、XLSX、PPT 和 PPTX 文件由 Office Kit 转成 PDF 预览。

宽屏下，文件列表和右侧预览区可独立滚动。点击另一行的预览按钮即可切换文件。空间不足时，预览占满产物页。关闭预览时，键盘焦点回到打开预览的按钮。该文件行已不可见时，焦点移至产物标题。

<a id="understand-the-implementation"></a>
## 了解实现

Host 在首次请求时从已持久化的 Session 事件重建目录。重建时依次分批读取各个 Session，之后仅在 Session 通报新发布的快照时补充索引。派生 Session 仅贡献自己发布的事件。索引读取失败时，当前请求返回错误，重试从最后一次成功索引的位置继续。JSONL 首次读取某个 Session 时可能在内部解码它的完整日志。目录的内存用量随实例中发布的快照和 Session 数量增长。消息 Host 在索引中直接统计有权限的版本凭据，无需生成目录分页。

Remote 先按文件类型、发布时间及搜索条件筛选，再按发布时间倒序返回，每页最多 100 条。文件名和会话标题搜索忽略大小写。标题通过 Session Query 批量读取有权限的来源会话，每个会话处理一次。搜索词长度上限为 128 个 UTF-16 码元。游标对应已返回的最后一条结果。发布凭据用发布文件的 Session、事件序号和文件下标标识文件版本。仅允许 owner 通过当前实例 Web 路径下的 `GET api/artifacts.download` 读取该凭据。返回前验证已封存的文件字节，响应禁止缓存。下载和 Office 预览响应禁用压缩，客户端可通过 `Content-Length` 校验文件字节数。每个实例同时处理一次原件读取。仅 owner 可调用 `GET api/artifacts.officePreview`，该入口可同时处理一次转换。Office Kit 授予输入容量后，入口校验封存的 Office 附件并返回不超过 16 MiB 的私有 PDF。`officePreviewTimeoutMs` 默认 10 秒，包含等待 Office Kit 的时间。BFF 代理的请求超时需高于该值。原件下载保留封存时的格式和字节。

Web 面板调用 `artifacts.list` 时传入 `includeSourceTitles: true`。未使用搜索词时，Host 只批量查询当前页有权限的不同来源会话。按标题搜索时复用筛选阶段已读的标题。返回分页前再次校验权限。标题不可用时，仍保留封存文件和打开来源会话的操作。刷新列表可获取改名后的标题。

<a id="model-experience"></a>
## 模型体验

无。目录读取已有发布记录，模型请求和工具行为保持原样。

#### KV Cache 影响

读取目录不会修改模型输入或 Session 事件。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

发布历史和预览可用性取决于保留的 Session 事件和配置的预览提供方。

- 启用封存前的发布记录仍可从来源会话访问。[文件发布和存储](../../../docs/subsystems/deliverables.zh.md)
- Office 转换失败或超时时，可以通过**下载**获取封存的原件。[Office 预览测试](tests/office-preview.host.spec.ts)

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作记录（点击展开）</summary>

修改预览时，请用 [Chromium 产物场景](../../../apps/web/tests/agentos-artifacts.e2e.ts)一并验证封存原件、PDF 翻页和 Office 转换。

</details>
