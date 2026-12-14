# 本地服务器测试交付

目标主机名 `hqzyai-ubuntu-workstation-001`，本机 SSH 配置名 `hqzyai-agentos-workstation-001`，地址 `192.168.2.11`。本次构建目录为 `/tmp/agentos-harness-build-20261202.FPcKqr`，未修改 `/srv/apps/agentos` 下的原始部署文件。

镜像采用现行 `hqzyai/agentos-runtime-<类型>:<构建时间>` 命名。它存放在上述本地服务器的默认 Docker 中，并由挂载该 Docker socket 的本地沙箱服务使用；名称中的 `hqzyai/` 不代表已推送到远端仓库。

## 已准备的镜像

| 用途 | 镜像 |
| --- | --- |
| Harness runtime | `hqzyai/agentos-runtime-harness:20261202-143719` |
| BFF 接入候选 | `hqzyai/agentos-server:harness-source-test-20261202` |

runtime 使用 `agentos-runtime-dev` 的源码构建产物，基础提交 `841f76d3c51966375ebed9b25512ebce4ac02079`，包含尚未提交的华清品牌与 AgentOS 适配代码。DSH 版本为 0.2.3-alpha.3，Node 24.22.3，pnpm 11.28.5。

runtime 镜像身份为 `sha256:6824a9b4ce6da0f93449d422a81c64ef99d36dac3cff6e86c419c5259911881e`。构建与测试记录保存在本次目录中；`container-smoke-fixed.log` 记录镜像内 3 项测试通过，覆盖模型列表鉴权失败、Web/WS/内部认证代理和模拟网关推理。测试容器断网、自动删除，不使用业务密钥或卷。

BFF 候选基于正在运行的 `hqzyai/agentos-server:v0.1.19-dev-ae745ffc-b11b420640d9`，仅叠加三个 Harness 接入源码文件，未合入无关的工作区修改。6 项 BFF Harness 测试通过。候选镜像尚未启用，现有 BFF 保持原镜像。

## 启用

本次 SSH 账号可管理 Docker，但无法读取 `/srv/apps/agentos`，也没有免密 sudo。以下命令需要用户在服务器终端输入自己的 sudo 密码，无需向聊天提供密码。

```sh
ssh hqzyai-agentos-workstation-001
sudo bash /tmp/agentos-harness-build-20261202.FPcKqr/agentos-harness-test.sh enable
```

脚本保留原有的五份 Compose 文件与两份环境文件，只覆盖 BFF 镜像，并新增两个 Harness 环境值。公开地址沿用现有 Web 的 `http://192.168.2.11/api`。脚本仅重建 `agentos-server`，不重建现有智能体、网关或数据库；若 180 秒内未健康，会恢复原 BFF。

成功后刷新本地 AgentOS，在智能体配置中创建新智能体，选择 `hqzyai/agentos-runtime-harness:20261202-143719`。通过正常界面选择实际发布的 AgentSpec。不要转换现有 Hermes 实例或复用旧版 Harness 数据卷。

本次尚未完成通过真实 AgentOS 账号创建实例后的端到端验收；需在启用后检查工作区/会话创建、真实模型调用归属、插件安装和实例重启后的数据保留。

## 回滚与状态

```sh
sudo bash /tmp/agentos-harness-build-20261202.FPcKqr/agentos-harness-test.sh status
sudo bash /tmp/agentos-harness-build-20261202.FPcKqr/agentos-harness-test.sh rollback
```

回滚恢复原 Compose 的 BFF 镜像，不删除实例数据或 Docker 镜像。请先停用测试智能体，再回滚不支持 Harness 的 BFF。本次覆盖文件位于临时目录；服务器重启或一键部署后，需核对配置并重新启用，不能视为已合入正式部署。

云端环境未变更。本次代码尚未提交或推送。
