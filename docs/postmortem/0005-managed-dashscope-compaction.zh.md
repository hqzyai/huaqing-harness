# 事故复盘 0005 · 托管版 dashscope 在长任务中反复压缩会话

[English](0005-managed-dashscope-compaction.md) | 中文

## 执行摘要

托管版 DSH 将 `dashscope` 的单次输出预算提高到 16384 token 后，压缩器仍额外预留 65536 token。一个 128000 token 的窗口只用到约 36% 就可能触发压缩。短对话测试验证了输出上限，却没覆盖连续工具调用。修复镜像将该路由的额外预留调到 16384，触发门槛提高到 95232，同时保留自动压缩和超窗恢复。

## 现场与影响

2026 年 12 月 21 日，WS01 上一次长任务的第 4 轮执行了 30 步，记录了 38 次压缩尝试和 28 条摘要，其中 12 条摘要各自只覆盖一条历史记录。反复请求摘要占用了模型额度，拖慢了任务。

用户手动停止后，最后一条 `turn/end` 的原因是 `aborted`，发起方为 `user`，两次查询均返回 `running=false`。轨迹页保留已结束的压缩记录。判断任务是否仍在执行时，核对当前轮次的运行状态和新增事件，保留历史记录。

## 根因

为缓解模型推理耗尽输出额度的问题，上一版将网关未声明输出上限时的备用值从 4096 提到 16384。上下文窗口、单次请求的输出预算和压缩额外预留分别参与[门槛计算](../../packages/compaction/compaction-basic/src/config.ts)。在默认比例 0.8 下，触发门槛为 `floor(min(窗口 × 0.8, 窗口 − 输出预算 − headroomTokens))`。

| 同一窗口下的配置 | 窗口 | 输出预算 | 额外预留 | 压缩门槛 |
|---|---:|---:|---:|---:|
| 最初的备用值 | 128000 | 4096 | 65536 | 58368 |
| 出现频繁压缩时 | 128000 | 16384 | 65536 | 46080 |
| 修复镜像 | 128000 | 16384 | 16384 | 95232 |

工具持续返回结果时，单步请求的输入量多次达到约 5 万 token。压缩器保留近期消息，较早的历史有时只剩一条摘要可再压缩。压缩后仍超过门槛时，默认允许再试一次，所以上述 30 步可触发 38 次尝试。

当新摘要连同消息格式的估算长度达到 1993 token，而原内容只有 1968 token 时，[长度检查](../../packages/compaction/compaction-basic/src/region.ts) 会拒绝替换，显示 `summary is not smaller than the shadowed content`。保留这项检查可避免摘要反而占用更多空间。

## 镜像修复与登记

修复镜像 `hqzyai/agentos-runtime-harness:ws01-f72e61d-13541437-compact-a4047806` 从上一版 `hqzyai/agentos-runtime-harness:ws01-f72e61d-dc79470-13541437` 派生。构建时在 [Web 预设目录](../../packages/bundle/web-app/presets) 的 `standard.patch.yml`、`ptc.patch.yml`、`minimal.patch.yml` 和 `cordis.patch.yml` 中，给各自的 `compaction-basic` 条目加入以下配置。

```yaml
config:
  modelPolicies:
    - provider: agentos
      model: dashscope
      headroomTokens: 16384
```

策略只匹配 `agentos/dashscope`。本次没有单独指定摘要的 `maxTokens`，因此摘要上限也随预留降到 16384。主对话仍按网关声明或备用值确定输出预算，实际可用额度受剩余窗口限制。该配置随派生镜像交付，后续从其他基础镜像构建时需核对四个预设，避免丢失策略。

WS01 首次构建后，AgentOS 的「运行镜像」下拉框仍只显示旧版。管理员备份配置，将新标签追加到 `AI_AGENT_HARNESS_RUNTIME_IMAGE` 和沙箱许可 `images.harness`，再用原镜像重建 `agentos-server` 容器以加载配置。服务恢复健康后，`runtime_image_options()` 和许可列表都只包含一个新标签。此次登记保留了原默认镜像及 7 个运行实例。刷新页面并重新打开「配置运行环境」后，可按 `compact-a4047806` 后缀识别修复版。

## 验证与回归检查

以下对照在断网临时容器中运行真实 Harness Web，使用模拟网关和相同的合成输入。线上现场统计与这些测试结果分别记录。

| 场景 | 上一版 | 修复镜像 |
|---|---|---|
| 预热 4 轮后执行 30 步，包含 29 次 `glob` 调用，模拟每次输入 51500 token | 尝试压缩 30 次，生成 3 条摘要 | 未触发压缩，完成 30 步 |
| 连续 14 轮，每轮约 32000 个字符 | 第 6 轮首次压缩，共 5 次 | 第 12 轮首次压缩，共 1 次 |

后续调整模型输出上限或上下文窗口时，按实际路由重新计算门槛。用 `compaction/start` 统计尝试次数，用 `compaction/summary` 统计生效摘要。回归检查同时覆盖中等用量下的连续工具调用和接近窗口上限的长对话，确认后一种情况仍能压缩并继续运行。
