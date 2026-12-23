# AgentOS Harness runtime 源码构建

[English](README.md) | 中文

从包含 AgentOS Runtime 接入的 Harness 提交构建。CLI、Web 和插件均来自同一份源码。默认 Node 版本在 Dockerfile 中固定，首次验证目标为 Linux/amd64。

## 构建与导入

Docker 构建仅生成 Harness Host 和 Web 所需产物，跳过 Desktop 应用的编译和打包。BuildKit 按目标架构复用 pnpm 缓存。

在 Harness 仓库根目录运行。源码归档只包含指定提交跟踪的文件。将镜像 ID、平台和 OCI 提交标签与验收结果一起记录。员工 Runtime 验收和分发使用同一镜像。

```sh
runtime_revision=$(git rev-parse HEAD)
runtime_tag=$(git rev-parse --short=10 "$runtime_revision")
runtime_image="hqzyai/agentos-runtime-harness:$runtime_tag"
runtime_archive="/tmp/agentos-runtime-harness-$runtime_tag.tar.gz"
git archive "$runtime_revision" | docker build --platform linux/amd64 \
  --build-arg "SOURCE_COMMIT=$runtime_revision" \
  --label "org.opencontainers.image.revision=$runtime_revision" \
  -f deploy/agentos-runtime/Dockerfile -t "$runtime_image" -
docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$runtime_image"
docker save "$runtime_image" | gzip > "$runtime_archive"
```

将文件复制到实际运行 OpenSandbox 容器的 Docker 主机。每个候选节点都必须能获得该镜像。在目标主机将 `runtime_archive` 设为复制后的文件路径。

```sh
gunzip -c "$runtime_archive" | docker load
```

`package.mjs` 按生产依赖图补齐必需的工作区 peer，在导出结束后恢复原源码清单；不需要持续修改上游 CLI 的依赖列表。镜像只保留独立生产运行目录。

## 托管镜像

托管构建使用固定的 Linux/amd64 宿主镜像。将 `inputs` 设为私有目录的绝对路径，放入宿主镜像归档（SHA-256 为 `e887f790b53de8498050228571f021d35225ea8771efce2e61eedff2b0d28d75`）和 `core.tgz`（原四个插件包与 PDF 离线依赖，按 `managed/core.sha256` 校验）。导入前先核对归档摘要。将 `plugins` 设为包含 `pack-addons.sh` 所指定版本 的 dsh-plugins 仓库路径，`release` 设为未占用的标签前缀。打包使用 TypeScript 5.9.3 和 npm 11.17.0。在仓库根目录使用 Docker BuildKit 构建。

基准镜像恢复简体中文回复、启动时扫描 `.agentos/skills/` 和 `.agentos/plugins/`、沙箱启动器以及确认后安装 Skill 和 Plugin 的功能。新版镜像增加识别和运行观测插件。服务凭据在运行时提供。离线测试验证沙箱权限、安装和重启后加载，不调用外部服务。

新版镜像从同一次本地构建中安装附件和会话客户端，以及[文件上传](../../packages/client/file-upload/README.zh.md)的客户端与服务端。离线测试将单次请求限制为 25 MiB，验证镜像内的客户端把 25 MiB 加 1 字节的文件分成四片发送，并核对服务端返回的凭证、字节数和 SHA-256 摘要。托管版 `dashscope` 模型组缺少图片能力元数据时，默认允许发送图片。

旧卷保留最初分发的产物插件包时，托管版按文件名和 SHA-256 识别该包，加载镜像中的右栏预览插件并保留卷内原件。其他自定义包仍从卷中加载。在下方隔离测试中，可在 `knowledge` 后追加容器内旧包路径，验证升级和重启。

在已校验的分片上传镜像上增加知识库插件时，先构建 Harness 和 `@hqzyai/dsh-knowledge`，再执行 `bash deploy/agentos-runtime/managed/stage-knowledge.sh "$context" "$archive"`。两个参数均为绝对路径，分别指定不存在的目录和匹配 `managed/knowledge.sha256` 的插件包。用 `docker build --network=none --pull=false --platform linux/amd64 -t "$tag" "$context"` 构建，并在下方隔离测试命令中将最后一个参数改为 `knowledge`。配置中心为单个 runtime 设置 `KNOWLEDGE_BASE_URL` 和密钥引用 `KNOWLEDGE_API_KEY`，可用 `KNOWLEDGE_BASE_IDS` 指定逗号分隔的默认知识库。未提供凭据时不注册工具。请勿将凭据写入构建目录。

```sh
pnpm run build:artifacts
managed=deploy/agentos-runtime/managed
echo "e887f790b53de8498050228571f021d35225ea8771efce2e61eedff2b0d28d75  $inputs/host-v1.tar" | sha256sum -c - || exit 1
docker load -i "$inputs/host-v1.tar" || exit 1
bash "$managed/pack-addons.sh" "$plugins" "$inputs"
for target in reference current; do
  tag="hqzyai/agentos-runtime-harness:$release-$target"
  bash "$managed/build.sh" "$target" "$inputs" "$tag" || exit 1
  docker run --rm --network=none --tmpfs /opt/data:rw,exec,nosuid,nodev,mode=1777,size=2g \
    -i --entrypoint node "$tag" - "$target" <"$managed/smoke.cjs" || exit 1
done
```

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

打开模型选择器时，Runtime 会查询实例可见的模型目录，合并并发请求，默认复用 10 秒内的成功结果，可用 `AGENTOS_HARNESS_MODEL_CACHE_MS` 调整。目录加载失败后重试，或在 API 请求中传入 `force: true`，可跳过缓存。查询成功但目录为空时，AgentOS 提供方暂停展示，直到有模型可用。网关因额度用尽拒绝查询时，运行中的实例保留已确认的模型，下次读取目录时立即重试，即使缓存尚未过期。若列表查询成功但额度不足以获取必需的元数据，实例仍会移除列表中已消失或明确不支持对话的模型。推理失败保留 `QUOTA` 提示，额度恢复后需重新发送请求。其他列表查询失败仍会报错。启动时必须取得可用的实例模型目录。对话选择器只列出网关元数据确认属于 chat 的模型。托管配置中的选择器隐藏推理强度控件，确认唯一模型后以只读方式展示。只读状态下可通过 `/model` 刷新目录。托管配置关闭模型设置页及供应商配置引导。首次打开会话历史时按日期分组，员工切换后以所选视图为准。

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

runtime 将实例可见的 `/v1/models` 与 `/model/info` 中的容量元数据合并；同一逻辑模型取已知线路输出上限的最小值。输出上限未知时使用 `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS`，默认 4096。托管镜像通过 `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS` 为模型 ID 严格等于 `dashscope` 的模型单独设置 16384 的备用值。网关已声明的输出上限始终优先。托管版的四个 Web 预设均为 `agentos/dashscope` 额外预留 16384 个 token，详见[压缩门槛计算](../../docs/postmortem/0005-managed-dashscope-compaction.zh.md)。内部模型 TLS 信任由网关部署负责，应通过 Ansible 配置模型 CA，不能关闭证书验证。

AgentOS 配置停用 DeepSeek 账号界面和会话日志上传，保留默认插件列表。
