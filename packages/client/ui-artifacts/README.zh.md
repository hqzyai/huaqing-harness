---
description: "浏览 AgentOS 员工独占 Runtime 中由 Session 发布的不可变文件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-artifacts

[English](README.md) | 中文

## 概览

打开**产物**，浏览 AgentOS 工作区里的 Session 显式发布的文件。可按文件类型和发布时间筛选，点击**刷新**加载新发布的文件。列表显示文件名、大小和发布时间。可以下载发布时保存的版本，或返回来源 Session。可用纯文本预览不超过 1 MiB 的文本、Markdown、CSV、TSV、日志和 JSON 文件。预览不超过 16 MiB 的 PDF 时，逐页渲染发布时封存的内容。相同大小限制内的 DOC、DOCX、XLS、XLSX、PPT 和 PPTX 文件通过共享 Office Kit 转成 PDF 预览。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)

<a id="use-this-package"></a>
## 使用此包

[AgentOS Runtime](../../../deploy/agentos-runtime/README.zh.md)在具有独立 Session 存储的员工实例上启用此插件。standard 和 PTC 预设通过[交付工具](../../deliverables/tool-present/README.zh.md)封存实例工作区内的文件。浏览器以 Runtime owner 身份连接。启用封存前的发布记录仍可从来源会话访问。

<a id="understand-the-implementation"></a>
## 了解实现

Host 在首次请求时从已持久化的 Session 事件重建目录。重建时依次分批读取各个 Session，之后仅在 Session 通报新发布的快照时补充索引。派生 Session 仅贡献自己发布的事件。索引读取失败时，当前请求返回错误，重试从最后一次成功索引的位置继续。JSONL 首次读取某个 Session 时可能在内部解码它的完整日志。目录的内存用量随实例中发布的快照和 Session 数量增长。

Remote 先按文件名类型及发布时间筛选，再按发布时间倒序返回，每页最多 100 条。游标对应已返回的最后一条结果。发布凭据用发布文件的 Session、事件序号和文件下标标识文件版本。仅允许 owner 通过当前实例 Web 路径下的 `GET api/artifacts.download` 读取该凭据。返回前验证已封存的文件字节，响应禁止缓存。每个实例同时处理一次原件读取。仅 owner 可调用 `GET api/artifacts.officePreview`，该入口可同时处理一次转换。Office Kit 授予输入容量后，入口校验封存的 Office 附件并返回不超过 16 MiB 的私有 PDF。`officePreviewTimeoutMs` 默认 10 秒，包含等待 Office Kit 的时间。BFF 代理的请求超时需高于该值。原件下载保留封存时的格式和字节。

<a id="model-experience"></a>
## 模型体验

无。目录读取已有发布记录，模型请求和工具行为保持原样。

#### KV Cache 影响

读取目录不会修改模型输入或 Session 事件。
