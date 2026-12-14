---
kind: upgrade-guide
description: "员工 Web profile 使用新作用域的上传和附件插件，并限制单个分片上传文件的大小。"
---

# 更新员工 Web 的上传插件

[English](guide.md) | 中文

## 变更

员工 profile 加载 `@hqzyai/dsh-client-file-upload` 和 `@hqzyai/dsh-client-ui-attachment`。Node Web 客户端对普通大文件分片传输，单个分片上传文件默认上限为 512 MiB。

## 迁移

1. 一起安装对应版本的员工 Web 装配包、上传、附件和会话插件。自定义 profile 保留 `file-upload` 和 `ui-attachment` 行 ID，把这两行的包名作用域从 `@deepseek-ai/` 改为 `@hqzyai/`。[安装说明](../../../../deploy/employee-plugins/README.zh.md)
2. 给暂存和最终附件挂载实例专属的本地持久卷，在 `file-upload` 行配置单文件大小与暂存配额。[上传配置](../../../../packages/client/file-upload/README.zh.md)
3. 在输入框选择一个超过 25 MiB 的 PDF，中断传输，再点击附件卡重试。确认浏览器仅发送缺片，附件卡最终恢复为可发送状态。
