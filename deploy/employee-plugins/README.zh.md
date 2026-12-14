# 在已有 DSH 容器安装员工插件

这个离线包包含 28 个 `@hqzyai` 工作区 npm 包。安装器在指定的 `DSH_HOME/profiles/<名称>` 中创建独立的 Web profile，读取旧镜像提供的 Cordis、React 及其他依赖。已存在的同名 profile 会让安装停止。验收使用 Linux amd64、Node 24 和 `agentos-runtime-harness:employee-amd64-151379bcdd`，其他版本需要单独验证。

## 容器里安装与验证

把交付目录挂载到容器的 `/kit`，以运行 DSH 的同一用户执行以下命令。使用具有写权限的绝对路径作为测试目录。

```sh
export DSH_HOME=/tmp/hqzyai-dsh-check
node /kit/install.mjs hqzyai-web
node --import="$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" /kit/verify.mjs hqzyai-web
node /opt/dsh/lib/bin.js --profile hqzyai-web --dump-config
```

`verify.mjs` 核对清单中所有包的真实路径及版本，以及上传服务和 UI 插件的 Cordis 配置，以及 4 个宿主库从旧包名解析到新安装文件的结果。安装前会校验归档的 SHA-256 和已安装的依赖版本。离线包和安装器应来自同一个受信任的交付目录。

## 启用与回退

普通 DSH Web 用以下命令启动。命令行环境变量仅作用于本次启动。

```sh
NODE_OPTIONS="--import=$DSH_HOME/profiles/hqzyai-web/host-compat.mjs" \
  node /opt/dsh/lib/bin.js --profile hqzyai-web --no-open
```

AgentOS 的员工 launcher 固定传入 `--profile web`。在专用员工测试容器中，选用新的 `DSH_HOME`，以员工运行 UID 执行 `node /kit/install.mjs web`。用同一 `DSH_HOME`、该实例已有的网关和员工入口环境启动 launcher，并给该次启动设置 `NODE_OPTIONS=--import=$DSH_HOME/profiles/web/host-compat.mjs`。员工身份、月额度和退出登录沿用 A 端。回退时停止测试进程，使用原来的 `DSH_HOME`、profile 和启动参数重启即可。

## 替换原理

- `@hqzyai/employee-base-profile` 是安装器生成的基础配置，和 `@hqzyai/dsh-web-app` 一起选入新 profile。两层配置沿用原 Cordis 行 ID，在装配时将对应行绑定到新包名。旧镜像中的同名功能可以在原 profile 继续运行。
- 3 个新增插件在员工 profile 中启用。上传服务和员工 UI 插件使用新模块 ID。新 API Gateway 同时提供旧客户端使用的导入名 `@deepseek-ai/dsh-api-gateway/client`，所以旧镜像的任务和终端控制器可调用同一个网关。
- `host-compat.mjs` 只对该 Node 进程中 DSH 和目标 profile 发起的文件库、模型库导入生效。它将 `dsh-fs`、`dsh-fs-local`、`dsh-util-file-operations` 和 `dsh-llm` 的旧包名解析到各自的 `@hqzyai` 安装目录。前三个是依赖库，不能靠关闭前端插件行来替换。
- `@hqzyai/dsh-experimental-liveshare` 随包安装，员工 Web 默认不启用共享。测试覆盖登录后的员工菜单、预算、来源会话、回复卡片下载和员工间文件隔离。在线模型推理与 Liveshare 分享须按各自部署条件验收。

## 从功能分支构建

在仓库根目录用 Node 24 和项目锁定的 pnpm 运行以下命令。输出目录须为空。

```sh
pnpm install --frozen-lockfile
pnpm run build
node deploy/employee-plugins/pack.mjs /tmp/hqzyai-employee-release
```

## 新增员工插件（3）

| 工作区包 | 实际改动 |
| --- | --- |
| `@hqzyai/dsh-client-ui-agentos-employee-shell` | 用工作台 Cookie 读取真实员工姓名、部门及月额度。提供首页问候、个人中心、预算提醒和左下角账户菜单。菜单可查月用量、开设置或快捷键，以及通过 A 端退出。 |
| `@hqzyai/dsh-client-ui-artifacts` | 新增员工产物页。支持搜索、筛选、预览、下载和返回来源会话。回复下的交付卡片也能下载本轮封存的文件。 |
| `@hqzyai/dsh-client-ui-agentos-inbox` | 把本实例的产物发布、自动化投递和目标缺失记录汇总成通知。提供未读数、逐条或批量已读，以及已保存的执行结果。已读状态支持重启恢复。 |

## 修改的现有客户端插件（11）

| 工作区包 | 实际改动 |
| --- | --- |
| `@hqzyai/dsh-client-file-upload` | 对普通大文件提供分片、续传、限额和完整性校验。 |
| `@hqzyai/dsh-client-ui-attachment` | 传输中断可点击重试，超限时显示允许的文件大小。 |
| `@hqzyai/dsh-client-ui-conversation` | 为独立新会话页增加标题、建议区和输入框上方提醒插槽。员工壳用这些位置显示问候和预算提醒。 |
| `@hqzyai/dsh-client-ui-workspace` | 历史默认按置顶、今天、近 7 天和更早分组；保留员工选择。从产物等入口跳回会话时等待目录加载，对不可访问的来源给出提示。 |
| `@hqzyai/dsh-client-ui-model-selection` | 增加员工托管的 `model-only` 模式，只展示网关可用模型，隐藏推理强度。只有一个确认可用的模型时只读显示，支持刷新目录。 |
| `@hqzyai/dsh-client-ui-schedule` | 在任务详情和记录页展示计划时间、实际投递、触发来源、执行结果和缺失目标的未投递记录。 |
| `@hqzyai/dsh-client-ui-deliverables` | 将交付事件序号、文件索引、名称和字节数交给文件操作插槽。重开历史会话后可从记录还原本轮的封存版本。 |
| `@hqzyai/dsh-client-ui-sidebar-documentpreview` | 抽出产物页可直接使用的内嵌 PDF 渲染器，读取已授权的字节，按页预览，关闭时释放 Worker。 |
| `@hqzyai/dsh-client-ui-settings` | 声明 `settingsNavigation.openSection(id)`，让其他插件可以打开指定设置分区。 |
| `@hqzyai/dsh-client-ui-settings-general` | 在设置壳可用时实现分区导航，让预算提醒和员工菜单直达个人中心，并保留当前对话。 |
| `@hqzyai/dsh-client-ui-shortcuts` | 公开 `shortcutReference.open()`，员工菜单、设置入口和快捷键可打开同一个速查弹窗。 |

## 修改的宿主、权限和基础包（9）

| 工作区包 | 实际改动 |
| --- | --- |
| `@hqzyai/dsh-tool-present` | 在员工标准和 PTC 预设中封存显式交付的工作区文件，校验范围与大小，把文件引用写入交付记录。 |
| `@hqzyai/dsh-fs` | 在文件系统接口增加可选的 `readBytesAtVersion`，指定文件版本、字节数上限和取消信号。 |
| `@hqzyai/dsh-fs-local` | 为本地文件系统实现按指定版本读取完整字节，供交付工具封存。 |
| `@hqzyai/dsh-util-file-operations` | 底层读取检查文件类型、大小和版本，在打开及读取前后核验版本，避免封存并发修改后的内容。 |
| `@hqzyai/dsh-schedule` | 持久化触发来源、回执及缺失目标的未投递记录，提供历史和执行结果查询。v4 存储可读原有 v1–v3 数据。 |
| `@hqzyai/dsh-api-gateway` | 远程调用允许省略声明为可选的尾部 JSON 参数，保留必填参数校验。 |
| `@hqzyai/dsh-credentials-local` | 支持启动环境管理的只读凭据。员工实例使用 A 端注入的网关键，凭据接口拒绝覆盖和删除。 |
| `@hqzyai/dsh-llm` | 识别 LiteLLM 的预算耗尽响应，按额度错误处理，使会话能展示真实失败原因。 |
| `@hqzyai/dsh-experimental-liveshare` | 将新增的产物列表、员工通知、自动化历史和执行结果接口限制为实例所有者访问。 |

## 装配、工具目录、测试及文档（5）

| 工作区包 | 实际改动 |
| --- | --- |
| `@hqzyai/dsh-web-app` | 将三个新包声明为生产依赖并登记 Cordis 插件 ID；普通 Web 默认关闭，员工 Runtime 再启用。标准和 PTC 预设接入文件封存配置。 |
| `@hqzyai/dsh-cordis-client-runner` | 同步生成的客户端 API 和插槽目录，包含交付卡片参数。 |
| `@hqzyai/dsh-cordis-host-runner` | 同步生成的宿主 API 目录，反映新增远程服务。 |
| `@hqzyai/dsh-llm-pi-ai` | 补充模型适配器的预算错误回归测试和文档。实际错误识别逻辑位于 `dsh-llm`。 |
| `@hqzyai/dsh-agent-preset` | 更新随预设提供的 DSH 包索引，记录新增员工包。 |
