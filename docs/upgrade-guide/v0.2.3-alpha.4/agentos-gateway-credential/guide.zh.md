---
kind: upgrade-guide
description: "AgentOS Runtime 使用实例启动环境中的网关凭据。"
---

# AgentOS Runtime 使用启动时下发的网关凭据

[English](guide.md) | 中文

## 变更

AgentOS Runtime 的推理使用 AgentOS 启动实例时下发的 `OPENAI_API_KEY`。过去，本地凭据文件中的 `OPENAI_API_KEY` 可能在推理时优先使用。凭据 API 在 AgentOS Runtime 中将该引用标为只读。文件中的原有值仍保存在磁盘上。其他引用使用默认凭据文件 `$DSH_HOME/.credentials.yaml`。

## 迁移

1. 核对实例通过 `OPENAI_API_KEY` 获得已分配的 AgentOS 网关键。若需轮换密钥，先在 AgentOS 完成轮换，再使用新镜像重启实例。
2. 若此前使用了非默认凭据文件，先备份，再将仍需使用的其他引用和记录复制到 `$DSH_HOME/.credentials.yaml`。保留原属主和私有权限。网关键由启动环境提供。
3. 打开员工工作台，核对获分配的供应商与模型列表，再发送一条测试消息。确认网关将该请求归到该实例的密钥。 [Runtime 验证](../../../../deploy/agentos-runtime/README.zh.md)
