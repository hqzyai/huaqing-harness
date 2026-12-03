# AgentOS Harness runtime 源码构建

[English](README.md) | 中文

从 `agentos-runtime-dev` 分支的仓库根目录构建。CLI、Web、插件均来自当前源码，不依赖旧 Worker 镜像。默认 Node 版本在 Dockerfile 中固定，首次验证目标为 Linux/amd64。

## 构建与导入

构建包含工作区中尚未提交的代码；SOURCE_COMMIT 仅标识基础提交，不能代表工作区干净。

```sh
docker build --platform linux/amd64 \
  --build-arg SOURCE_COMMIT="$(git rev-parse HEAD)" \
  -f deploy/agentos-runtime/Dockerfile \
  -t hqzyai/agentos-runtime-harness:20261202-143719 .
docker save hqzyai/agentos-runtime-harness:20261202-143719 | gzip > /tmp/agentos-runtime-harness-20261202-143719.tar.gz
```

将文件复制到实际运行 OpenSandbox 容器的 Docker 主机，再导入；多节点时，每个候选节点都必须能获得该镜像。

```sh
gunzip -c /tmp/agentos-runtime-harness-20261202-143719.tar.gz | docker load
```

`package.mjs` 按生产依赖图补齐必需的工作区 peer，在导出结束后恢复原源码清单；不需要持续修改上游 CLI 的依赖列表。镜像只保留独立生产运行目录。

## AgentOS 启用条件

BFF 必须包含 Harness 接入代码。设置 `AI_AGENT_HARNESS_RUNTIME_IMAGE=hqzyai/agentos-runtime-harness:20261202-143719`，将 `AI_AGENT_HARNESS_PUBLIC_BASE_URL` 设置为浏览器实际访问的 BFF 地址，保留 `/api` 等前缀。镜像构建不会自动更新 BFF，也不需要部署额外网关。

重启配置变更后的 BFF，通过正常界面创建新智能体，选择实际发布的 AgentSpec 和此 runtime。不要切换现有 Hermes 智能体，也不要复用旧版 Harness 数据卷。

## 运行方式

每个实例有独立的 `/opt/data`，配置与会话存放于 `/opt/data/harness`，目录选择器从 `/opt/data/harness/workspace` 开始。容器中的 Web 子进程以 UID/GID 1000 运行。

BFF 为每个实例传入 `OPENAI_API_KEY`、`OPENAI_BASE_URL` 和 `AGENTOS_HARNESS_PUBLIC_URL`，不在镜像中保存密钥。模型列表按该虚拟密钥从网关发现；默认选择列表首项，也可通过 `AGENTOS_HARNESS_MODEL` 指定列表内模型。

Harness 监听回环地址 3080，内部认证代理为 9119，健康检查为 8642。入口授权由 AgentOS BFF 执行，Harness 启动令牌与内部 Cookie 不交给浏览器，不直接对外发布这些端口。

镜像包含 pnpm，插件仍须满足当前 Harness 的版本约束。该实验 runtime 不实现 Hermes API/ACP，也不自动安装 AgentSpec Skill。

`AGENTOS_HARNESS_CLI` 仅用于覆盖独立 CLI 路径以开展主机侧测试；容器默认 `/opt/dsh/lib/bin.js`。

## 验证与回滚

`package.mjs` 用于一次性的镜像构建环境，临时调整部署清单并清除导出目录中指向开发工作区的链接；不要在开发工作区并行修改同一份清单。

在 AgentOS 中另外验收新建工作区/会话、模型调用归属、插件安装、匿名访问拒绝、重启后保留数据，以及两个实例之间的数据与权限隔离。回滚前先确认数据格式是否支持旧版本；不支持时保留原卷并新建测试实例。本目录的构建配置不修改云端环境。

## 冒烟测试

镜像构建完成后，用断网容器验证实际 CLI：

```sh
docker run --rm --network none --cpus 2 --memory 3g \
  --mount type=bind,src="$PWD/deploy/agentos-runtime",dst=/tests,readonly \
  -e AGENTOS_HARNESS_CLI=/opt/dsh/lib/bin.js --entrypoint node \
  hqzyai/agentos-runtime-harness:20261202-143719 --test /tests/smoke.test.mjs
```

测试使用临时目录、测试密钥和回环网关，覆盖模型目录鉴权失败、Web 和 WebSocket 启动、内部会话交换及模型调用。

## 模型限制

runtime 将实例可见的 `/v1/models` 与 `/model/info` 中的容量元数据合并；同一逻辑模型取已知线路输出上限的最小值。输出上限未知时默认使用 4096 token，可通过 runtime 环境变量 `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` 配置。内部模型 TLS 信任由网关部署负责，应通过 Ansible 配置模型 CA，不能关闭证书验证。

AgentOS 配置停用 DeepSeek 账号界面和会话日志上传，保留默认插件列表。
