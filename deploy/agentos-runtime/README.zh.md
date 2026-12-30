# AgentOS Harness runtime 源码构建

[English](README.md) | 中文

从包含 AgentOS Runtime 接入的 Harness 提交构建。CLI、Web 和插件均来自同一份源码。默认 Node 版本在 Dockerfile 中固定，首次验证目标为 Linux/amd64。

## 构建与导入

Docker 构建仅生成 Harness Host 和 Web 所需产物，跳过 Desktop 应用的编译和打包。BuildKit 按目标架构复用 pnpm 缓存。

在 Harness 仓库根目录运行。源码归档只包含指定提交跟踪的文件。将镜像 ID、平台和 OCI 提交标签与验收结果一起记录。员工 Runtime 验收和分发使用同一镜像。

```sh
runtime_revision=$(git rev-parse HEAD)
runtime_id=$(git archive "$runtime_revision" | docker build --quiet --platform linux/amd64 \
  --build-arg "SOURCE_COMMIT=$runtime_revision" \
  --label "org.opencontainers.image.revision=$runtime_revision" \
  -f deploy/agentos-runtime/Dockerfile -) || exit 1
runtime_image=$(bash deploy/agentos-runtime/managed/build-image.sh --tag-only "$runtime_id") || exit 1
runtime_archive="/tmp/agentos-agent-harness-${runtime_image##*:}.tar.gz"
docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$runtime_image"
docker save "$runtime_image" | gzip > "$runtime_archive"
```

将文件复制到实际运行 OpenSandbox 容器的 Docker 主机。每个候选节点都必须能获得该镜像。在目标主机将 `runtime_archive` 设为复制后的文件路径。

```sh
gunzip -c "$runtime_archive" | docker load
```

`package.mjs` 按生产依赖图补齐必需的工作区 peer，在导出结束后恢复原源码清单；不需要持续修改上游 CLI 的依赖列表。镜像只保留独立生产运行目录。

## 托管镜像

托管镜像使用 `hqzyai/agentos-agent-harness:<12位十六进制摘要>-amd64`。标签取 Docker 镜像 ID 前 12 位，完整 Harness 提交记录在 `org.opencontainers.image.revision`。标签冲突时构建停止。

两种托管镜像都安装 Debian 12 的 `fonts-noto-cjk`，供 Office 转换时嵌入中文字体。构建脚本按[固定的 SHA-256](managed/fonts.sha256) 校验字体包。将清单中的同名文件放到私有输入目录即可跳过从 `deb.debian.org` 下载。字体替代可能改变换行和分页。

在包含远端最新提交的干净 `feat/xasp-custom` 工作树中运行。脚本导出 HEAD 和固定版本的 AgentOS 运行时源码。请为 AgentOS 仓库、私有输入目录和待创建的构建目录指定绝对路径。默认构建干净版，需提供 Linux/amd64 的 `agentos-config` 可执行文件及清单指定的识别和知识库插件包。只有可执行文件随镜像发布。离线验收只读挂载两个测试包，并从临时 npm 源安装插件。请将密钥保存在构建目录之外。

```sh
bash deploy/agentos-runtime/managed/build.sh "$agentos" "$inputs" "$context"
tag=$(bash "$context/recipe/build-image.sh" "$context") || exit 1
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag"
```

混装内网和公开插件时，在运行 `build-image.sh` 前导出 `AGENTOS_HQZYAI_NPM_REGISTRY`，也可在容器首次启动前设置。使用不含凭据、查询参数和片段的 HTTP(S) 源地址。新建 Web 配置仅将 `@hqzyai` 包指向该源，其他包使用所选的源。变量留空时沿用 pnpm 默认选源规则。新配置将 pnpm 存储目录固定为 `$DSH_HOME/workspace/.local/share/pnpm/store`，切换 `HOME` 也能复用。启动时保留已有配置及工作区设置。

保留 `--clean` 参数也会构建默认版本。如需预装外部插件，将第一条命令替换为 `bash deploy/agentos-runtime/managed/build.sh --with-plugins "$agentos" "$inputs" "$context"`。预装版需提供 `managed/{core,addons,knowledge}.sha256` 列出的全部文件，包括 `core.tgz` 和观测插件包。

带有 `com.hqzyai.dsh.flavor=clean` 标签的镜像保留员工界面、收件箱、产物预览、会话搜索和 AgentOS 技能分发。请通过 Web 插件管理器或 AgentOS 批量执行命令安装兼容的 npm 包，包括语音识别和观测插件。批量升级时填写包名及精确版本，命令先检查目标版本再卸载当前包。请在新会话中核对生效版本。干净版跳过原工作区的插件、技能目录和拖包安装器。已有 Web 配置中的 npm 包和历史分发缓存仍在数据卷中。验证全新安装时请使用空卷。

异机构建时，执行第二条命令前将整个构建目录传至 Docker 主机。BuildKit 使用 Node 24.22.3 与 pnpm 11.28.5 编译 Host 和 Web。可选的 `NODE_IMAGE` 必须提供干净的 Bookworm 工具链。构建时将镜像中工作区的 JavaScript 与编译结果逐项比对，单独核对托管凭据锁适配，并执行聊天界面的 OCR 回执判断。无正文的成功回执隐藏，错误和识别正文保留。

构建脚本按 `managed/runtime-revision` 中的提交导出适配层和测试，并写入镜像标签 `com.hqzyai.agentos.harness-runtime.revision`。预装版的 Docker 主机需提前准备同版本的 BFF 镜像 `hqzyai/agentos-server:xasp-<提交>`，也可设置 `BFF_IMAGE` 指向提交标签一致的本地镜像。断网验收使用该镜像中的 Skill 打包逻辑和内存存储。在本目录运行 `bash managed/accept.sh "$tag" "$context/agentos/checks"` 可复验。

资产分发通过 `/drain/assets` 在任务间隙排空，允许空闲对话页保持连接。正在执行的对话轮次、后台任务和模型请求仍会阻止分发。取消后用 `/resume` 恢复。普通 `/drain` 仍等待对话页断开。通过 `AGENTOS_SKILL_IDENTITY` 启用单份技能安装。原生加载器从 `/opt/data/.agents/skills/<技能名>/SKILL.md` 加载核准的技能。更新先删除旧目录，删除操作仅针对指定受管技能。运行时拒绝旧技能快照，不保留历史，不迁移或回滚。

本地调试构建脚本时，将 `--local-recipe` 放在所有选项之前。应用源码仍取自 HEAD，镜像通过 `com.hqzyai.dsh.recipe.sha256` 记录实际构建脚本的摘要。本地模式也接受 `core-local.sha256` 锁定的私有归档，可使用 AgentOS 仓库的 BFF 虚拟环境运行固定提交中的 BFF 源码，生成离线测试包。在 Apple 芯片的 Mac 上，`LOCAL_MAC_ACCEPT=1` 会单独报告 LinuxKit 的 Landlock 探测失败（125）。正式发布前需在支持 Landlock 的 Linux 内核上完成严格验收。

最终镜像通过隔离启动、配置迁移、沙箱、安装、[分片上传](../../packages/client/file-upload/README.zh.md)、模型和额度检查后才打标签。两种镜像均加载简体中文回复指令和平台技能。仅预装版还加载工作区的 `.agentos/skills/` 与 `.agentos/plugins/`。员工界面、消息和产物预览直接使用 Web 配置内的本次编译结果，原有分发包保留在数据卷中。

托管代理将已安装的 ASR 和专用 OCR 工具的 multipart 请求转发给实例网关。镜像离线验收使用本地模拟服务核对文件字节、模型名、返回文本和错误状态。部署后，上传一段内容已知的 WAV 录音并要求转写，对照录音检查 `agentos_asr` 的工具结果和对话回复。

升级时 Web 配置从 `@deepseek-ai/dsh-web-app` 迁移至 `@hqzyai/dsh-web-app`。托管版首次初始化时启用[会话搜索](../../packages/experimental/session-search/README.zh.md)，之后保留用户关闭插件的选择。升级前备份数据卷与实例配置，回滚旧镜像时一并恢复旧配置。

将镜像仓库登记到 AgentOS，并在沙箱许可中添加完整标签。运行时设置 `KNOWLEDGE_BASE_URL` 和 `KNOWLEDGE_API_KEY` 的密钥引用，可用 `KNOWLEDGE_BASE_IDS` 指定逗号分隔的知识库。未提供凭据时知识库插件不注册工具。

## AgentOS 启用条件

BFF 必须包含 Harness 接入代码。将 `AI_AGENT_HARNESS_RUNTIME_IMAGE` 设为已验收的镜像标签，将 `AI_AGENT_HARNESS_PUBLIC_BASE_URL` 设置为浏览器实际访问的 BFF 地址，保留 `/api` 等前缀。镜像构建不会自动更新 BFF，也不需要部署额外网关。

重启配置变更后的 BFF，通过正常界面创建新智能体，选择实际发布的 AgentSpec 和此 runtime。不要切换现有 Hermes 智能体，也不要复用旧版 Harness 数据卷。

BFF 提供运行时事件地址和实例凭证时，托管运行时会向 AgentOS 登记已结束轮次的 Harness 会话，并同步标题更新。观测插件继续将追踪直写 Langfuse。在托管 profile 启用 Langfuse 导出后，可以在智能体的会话详情中查看追踪。

## 运行方式

每个实例有独立的 `/opt/data`，配置与会话存放于 `/opt/data/harness`，目录选择器从 `/opt/data/harness/workspace` 开始。容器中的 Web 子进程以 UID/GID 1000 运行。

BFF 为每个实例传入 `OPENAI_API_KEY`、`OPENAI_BASE_URL` 和 `AGENTOS_HARNESS_PUBLIC_URL`，不在镜像中保存密钥。模型列表按该虚拟密钥从网关发现。选择器优先显示 AgentOS 的展示名称，缺失时显示调用名称。模型请求使用调用名称。默认选择列表首项，也可通过 `AGENTOS_HARNESS_MODEL` 指定列表内模型。

BFF 传入 `AGENTOS_AGENT_INSTANCE_ID` 和以对应实例 `/web/` 路径结尾的 `AGENTOS_HARNESS_PUBLIC_URL` 时，Runtime 启用[员工个人中心](../../packages/client/ui-agentos-employee-shell/README.zh.md)。从员工工作台打开**左下角员工菜单 → 个人与设置**。浏览器携带工作台 Cookie 请求该路径下同源的 `api/agentos/me`。部署 Runtime 镜像时须配套提供该路由的 BFF 版本。

托管员工实例默认用简体中文说明进度、解释任务和给出最终回复。用户可以指定其他语言或要求翻译。`agentos-reply-language` 插件在系统提示中单独添加语言规则，各 Web 预设可以保留自己的角色说明。独立运行的实例沿用原有语言设置。

员工实例还启用[成果物](../../packages/client/ui-artifacts/README.zh.md)。标准和 PTC 预设中的 `present` 会封存从实例工作区发布的文件，并在成果物页面列出已保存的版本。Runtime 的 `AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES` 限制单次 `present` 发布文件的总字节数，默认 16 MiB，可配置为 1 至 67108864 的十进制整数。无效值会阻止员工 Runtime 启动。

员工实例还启用[通知](../../packages/client/ui-agentos-inbox/README.zh.md)。使用同一员工数据卷重启 Runtime 后，仍可查看发布的文件、已确认的日程投递、目标会话缺失的未投递记录和保存的已读状态。

打开模型选择器时，Runtime 会查询实例可见的模型目录，合并并发请求，默认复用 10 秒内的成功结果，可用 `AGENTOS_HARNESS_MODEL_CACHE_MS` 调整。目录加载失败后重试，或在 API 请求中传入 `force: true`，可跳过缓存。查询成功但目录为空时，AgentOS 提供方暂停展示，直到有模型可用。网关因额度用尽拒绝查询时，运行中的实例保留已确认的模型，下次读取目录时立即重试，即使缓存尚未过期。若列表查询成功但额度不足以获取必需的元数据，实例仍会移除列表中已消失或明确不支持对话的模型。推理失败保留 `QUOTA` 提示，额度恢复后需重新发送请求。其他列表查询失败仍会报错。启动时若网关明确拒绝预算，Web 和历史会话仍可打开，模型列表暂为空。额度恢复后，刷新模型选择器即可在原会话重试。其他目录发现错误和首次查询没有可用对话模型时仍会阻止启动。对话选择器只列出网关元数据确认属于 chat 的模型。托管配置中的选择器隐藏推理强度控件，确认唯一模型后以只读方式展示。只读状态下可通过 `/model` 刷新目录。托管配置关闭模型设置页及供应商配置引导。首次打开会话历史时按日期分组，员工切换后以所选视图为准。

模型发现和推理使用实例启动环境中的 `OPENAI_API_KEY`。其他引用使用 `DSH_HOME` 下的默认凭据文件。凭据 API 将该网关键标为只读并拒绝修改。通过 AgentOS 轮换密钥后重启实例。 [凭据迁移](../../docs/upgrade-guide/v0.2.3-alpha.4/agentos-gateway-credential/guide.zh.md)

会话搜索也匹配当前实例中有权查看的消息正文。首次正文搜索时打开内存 SQLite 索引。搜索数据来自持久化会话日志。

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
  "$runtime_image" \
  --test /tests/catalog.test.mjs /tests/live-catalog.test.mjs /tests/smoke.test.mjs
```

测试使用临时目录、测试凭证和回环服务，覆盖模型目录鉴权失败、Web 和 WebSocket 启动、内部会话交换、产物搜索、未读计数、批量已读、模型调用及会话登记。员工用例从已到期且目标会话缺失的 v3 调度任务启动，检查宿主保存的 v4 未投递记录、对应消息标识，以及逐条和批量确认后保留的首次已读时间。

网关声明支持图片输入的对话模型可以接收图片附件。在 AgentOS 中为对话模型组勾选「支持图片输入」，再重新打开 Harness 的模型选择器。对于已验证支持图片输入但网关缺少能力元数据的模型，可在 runtime 的 `AGENTOS_HARNESS_VISION_MODELS` 中填写模型 ID，多个 ID 用逗号分隔。模型组或任一后端明确声明 `supports_vision: false` 时，即使在配置列表中也会禁止发送图片。将 `AGENTOS_HARNESS_VISION_MODELS` 设为空字符串可关闭托管版的默认补充配置。

使用已授权对应模型组的 AgentOS 虚拟密钥调用 AI Gateway。支持图片输入的对话模型使用 `POST /v1/chat/completions`，消息中带 `image_url` 内容块。专用 OCR 模型使用 `POST /v1/ocr`。ASR 使用 `POST /v1/audio/transcriptions`，以 multipart 表单传递 `model` 与 `file`。图片和视频生成分别使用 `POST /v1/images/generations` 与 `POST /v1/videos`。

## 模型限制

runtime 将实例可见的 `/v1/models` 与 `/model/info` 中的容量元数据合并；同一逻辑模型取已知线路输出上限的最小值。网关未声明输出上限时，托管对话请求默认省略 `max_tokens` 和 `max_completion_tokens`，由网关或模型决定输出上限。如需指定备用上限，将 `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` 设为正整数。独立运行时默认 4096。上下文窗口和输出上限分别配置。托管版的四个 Web 预设为压缩额外预留 4096 个 token，摘要上限为 16384。详见[迁移指南](../../docs/upgrade-guide/v0.2.3-alpha.4/agentos-output-budget/guide.zh.md)和[压缩门槛计算](../../docs/postmortem/0005-managed-dashscope-compaction.zh.md)。内部模型 TLS 信任由网关部署负责，应通过 Ansible 配置模型 CA，不能关闭证书验证。

AgentOS 配置停用 DeepSeek 账号界面和会话日志上传，保留默认插件列表。
