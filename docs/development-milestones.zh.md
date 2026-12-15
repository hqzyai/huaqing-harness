# AgentOS 员工 Web 开发里程碑

[English](development-milestones.md) | 中文

## 目标和范围

在 `feat/xasp-custom` 交付员工 Web 插件，并通过同一 Runtime 镜像验收员工配置。A 端负责员工登录。本次开发包括员工界面、文件产物、实例内通知、自动化和 Runtime 装配。Demo 中的对话和示例数据用于理解交互。本期暂缓任务中心、补件和确认、OA 草稿及其产物入口，以及组织消息。专家与技能插件及其入口不在本次范围。本期暂缓员工版专属的归档入口、已归档会话列表和恢复流程，以上各项移出本期开发和验收。既有归档和取消归档操作通过 [DSH 工作区](../packages/client/ui-workspace/README.zh.md)使用。个人中心沿用 A 端现有接口显示身份、部门和人民币月度额度。近 7 天及按模型用量、企业连接器与企业 IM 连接均移出本期。

## 插件开发顺序

| 任务 | 负责插件 | 验收项 | 实现状态 | 验收状态 |
| --- | --- | --- | --- | --- |
| EMP-01 | `ui-conversation` | 独立首页在创建 Session 前即可展示插件内容。进入会话时保留输入框。 | 首页插槽和真实员工问候已实现 | 77 项定向测试和 Chromium 启动检查通过，待员工联调 |
| EMP-02 | `ui-workspace` | 按日期分组员工会话历史，保留现有会话操作和搜索。 | 日期分组和 Runtime 正文搜索已实现 | 601 项定向测试和 Chromium 历史、搜索检查通过，待员工联调 |
| EMP-03 | `ui-model-selection` 与 `ui-settings-models` | 读取网关的授权模型，落实员工侧展示和选择规则。 | 托管选择器及模型设置入口已实现。模型目录和网关键已通过本地服务端检查 | 选择器、目录撤回恢复及配置检查通过，待员工联调 |
| EMP-04 | `ui-schedule` 与 `dsh-schedule` | 根据真实记录展示投递与执行结果，验证重启和休眠后的行为。 | 投递回执、触发来源、会话轮次结果及目标缺失的未投递记录已实现 | Chromium 回放及打包镜像停机、冻结和重启检查通过，待部署环境员工验收 |
| EMP-05 | `agentos-employee-runtime` | 核验员工实例入口及资源归属。 | 已装配员工实例入口与 owner 校验。可恢复的业务办理操作随任务中心暂缓 | 鉴权 CLI 和本地 A 端代理检查通过，待部署环境验收 |
| EMP-06 | `ui-agentos-employee-shell` | 接入 A 端员工身份和人民币月度额度，挂载员工首页、授权导航和设置。 | 个人中心、首页问候和月度预算提示已实现 | Cookie 协议、本地 A 端代理和窄屏 Chromium 通过，待配套部署 |
| EMP-07 | `ui-agentos-tasks` | 任务中心、补件、确认和 OA 草稿。 | 本期暂缓 | 本期暂缓 |
| EMP-08 | `dsh-client-ui-artifacts` | 只列出员工有权访问的跨会话产物，预览已发布的文件版本。 | 文件封存、来源会话标题、跨会话搜索与分页筛选、文本、栅格图片、PDF 和 Office 预览、下载已实现 | 权限、Chromium 和打包镜像 Office 转换通过，待配套部署 |
| EMP-09 | `ui-agentos-inbox` | 重连后恢复每位员工的消息及已读状态。 | 实例内产物、自动化投递及已保存的执行结果、目标缺失通知、逐条及批量已读持久化和未读计数已实现 | 重启和 Chromium 恢复通过，待配套部署 |
| EMP-10 | AgentOS Runtime 装配 | 从同一制品加载各插件，验证 A 端入口和两位员工的数据隔离。 | 员工 Web 已启用完成的插件 | 构建后 CLI、断网 Linux 镜像及本地 A 端代理联调通过，待部署环境员工验收 |
| EMP-11 | [员工桌面客户端](../deploy/agentos-desktop/README.zh.md) | 在 Windows 与 macOS 打开员工网页，经 AgentOS 登录并恢复工作台会话。 | 已实现可配置的 Electron 客户端与平台打包 | macOS 本机 AgentOS 员工登录、进入 Harness 工作台、WebSocket 数据和重启恢复通过。Windows 安装、正式签名和内网单点登录待验收 |
| EMP-12 | [普通附件分片上传](../packages/client/file-upload/README.zh.md) | 上传超过代理单请求限制的 PDF，中断后补传缺片。 | 修改 file-upload、ui-conversation 和 ui-attachment，沿用会话凭证和现有 A 端入口。 | 隔离实例经单请求上限 25 MiB 的代理，将 32 MiB 加 17 字节的文件分为 5 片上传。重启后只补传剩余 3 片，文件逐字节一致。镜像已登记到 AgentOS，待手动切换员工实例后验收。 |

## 插件开发记录

每个插件改动后记录实际变更、接口和装配方式、验证命令及结果、待联调项。插件行为记在所属 README。上表分别记录实现与验收状态。

### EMP-01 ui-conversation

首项改动新增 `conversation.hero.headline` 和 `conversation.hero.suggestions`。[插件 README](../packages/client/ui-conversation/README.zh.md#shell-and-standard-props)说明适用的页面位置。员工壳提供首页问候。新增测试覆盖无 Session 首页、标题回退、嵌入页隔离及切换会话时保留输入框。

已执行 `pnpm exec vitest run packages/client/ui-conversation/tests/skeleton.client.spec.tsx packages/client/ui-conversation/tests/apply-inject.client.spec.tsx`，77 项通过。`pnpm run verify-client-ui-i18n` 和三份定向双语文档记录检查通过。加入历史分组前的源码和制品构建检查通过。全量 GUI 有三项设置及重连测试失败，原开发分支能复现相同失败。Chromium 启动检查验证了首次连接工作区保留输入框，以及重开会话加载快照时输入框仍可见。浏览器夹具已按开发分支实际使用的 Huaqing 品牌图片验证。


### EMP-02 ui-workspace 与 Runtime 搜索

[工作区插件](../packages/client/ui-workspace/README.zh.md)在**视图选项**增加**按日期**，以浏览器本地日期分组。托管 Runtime 对未保存视图偏好的员工默认使用日期分组。员工仍可在其他视图使用原先的排序和拖动顺序。[Runtime 配置](../deploy/agentos-runtime/README.zh.md)在首次搜正文时打开内存索引。

`pnpm exec vitest run packages/client/ui-workspace/tests` 的 601 项测试通过，覆盖日期边界、保存偏好和手动顺序。工作区插件重建后的 3 项 Chromium 历史用例通过，覆盖无保存偏好时启用默认分组。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 9 项测试通过。本地浏览器已回放未打开会话的正文搜索。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/workspace-recency.e2e.ts apps/web/tests/startup-auto-selection.e2e.ts` 的 4 项 Chromium 检查通过，覆盖切换日期分组及恢复原排序。Runtime 拒绝无效网关和通过 CLI 运行、登记会话的两项 smoke 通过。

工作区在切换面板前按当前归档列表检查直达目标。从产物或通知打开已归档的来源时，显示现有归档提醒并保留当前面板。

工作区的 `openLinkedSession(sessionId)` 在缺少来源会话时刷新会话目录，并等待工作区初始归档状态。切换页面、卸载插件或来源不可用时，等待中的请求不会替换当前面板。已归档和不可用的来源分别显示对应提示。 [工作区导航](../packages/client/ui-workspace/README.zh.md)

### EMP-03 dsh-api-gateway

修复浏览器 Remote 对末尾可省略 JSON 参数的校验。`models.catalog()` 使用默认缓存策略，`models.catalog(true)` 仍可强制刷新。客户端和 Host 继续拒绝缺少必填字段的请求。[Gateway README](../packages/api/gateway/README.zh.md#client-service-clientremote-ctx-key-remote)描述调用规则。

`pnpm exec vitest run packages/api/gateway/tests/gateway.client.spec.ts packages/api/settings-controller/tests/models.host.spec.ts` 的 145 项测试通过。重建 Gateway 后，`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/navigation-panes.e2e.ts -t 'finds an unopened seeded session'` 通过。员工模型展示另按 EMP-03 验收。

### EMP-03 ui-model-selection 与 ui-settings-models

[模型选择插件](../packages/client/ui-model-selection/README.zh.md)通过 [AgentOS Runtime 配置](../deploy/agentos-runtime/README.zh.md)启用 `presentation: model-only`。唯一可用且已选中的模型以只读方式展示；目录有其他模型或需要恢复时，选择器仍可打开。`/model` 可刷新同一模型目录。托管配置停用 `ui-settings-models`，关闭模型设置页和供应商配置引导。服务端权限需使用部署环境的员工授权验收。

`pnpm exec vitest run packages/client/ui-model-selection/tests` 的 115 项测试通过。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 9 项测试通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/model-only.e2e.ts` 在 Chromium 通过，覆盖目录更新、当前模型被撤回后恢复选择，以及切换到可用模型时保留未发送草稿。插件源码与制品构建通过。

Chromium 夹具通过经过鉴权的 `settings/update` 更新托管模型列表，验证员工可替换已撤回的模型，并保留输入区草稿。

### EMP-03 credentials-local 与 AgentOS Runtime

AgentOS 模型发现和推理使用实例下发的网关键。[凭据提供方](../packages/credentials/credentials-local/README.zh.md)从启动环境读取 `OPENAI_API_KEY`，将该引用标为只读并拒绝写入。实例数据卷中已有的同名条目保留在磁盘，网关仍使用启动环境值。其他引用沿用原有的凭据解析与写入规则。已有部署可按[凭据迁移指南](upgrade-guide/v0.2.3-alpha.4/agentos-gateway-credential/guide.zh.md)升级。

`pnpm exec vitest run --maxWorkers=2 packages/credentials/credentials-local/tests packages/api/settings-controller/tests/credentials-controller.host.spec.ts` 的 131 项通过。用已构建的 CLI 与本地回环网关执行 Runtime 目录和冒烟检查，17 项通过。Web 冒烟验证凭据 API 将托管密钥标为只读、拒绝修改并保留原文件。实际 CLI 推理使用启动密钥。Host 接受已授权模型，拒绝目录外模型，也拒绝再次选择已撤回的模型。部署环境的网关用量归属和 A 端业务授权待验收。

### EMP-04 ui-schedule

[自动化插件](../packages/client/ui-schedule/README.zh.md)在**投递记录**中分别显示会话收件箱确认的实际投递时间、计划或请求时间，并保留打开目标会话的入口。[Schedule 宿主](../packages/schedule/schedule/README.zh.md#storage-format)将触发来源与新回执一起保存。旧 v1 和 v2 回执保留原有字段，页面显示来源未知。[Schedule 升级指南](upgrade-guide/v0.2.3-alpha.4/schedule-delivery-triggers/guide.zh.md)说明了备份和回退步骤。在单条回执点击**查看会话轮次结果**。Host 在目标会话的实际步骤中匹配调度消息，读取该轮已保存的结束原因。缺少对应记录时显示未知。合并投递使用同一条消息，因此共享同一轮次和结果。

`pnpm exec vitest run packages/client/ui-schedule/tests packages/schedule/schedule/tests` 的 1,614 项测试通过，覆盖重启恢复同一已排队投递、时钟行为和回执分页。重建客户端后执行 `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/schedule-after.e2e.ts -t 'batches one latest occurrence'`，使用 Runtime 保存的回执及生成的会话完成浏览器回放。

v3 源码在隔离检出通过 1,619 项 Schedule 测试和 97 项 JSON/SQLite 后端测试。实际分支复跑 `storage-evolution.spec.ts` 和 `delivery-history.client.spec.tsx` 的 68 项测试通过，覆盖重启后恢复定时、手动和外部触发来源、只读打开 v2 时文件字节不变，以及首次写入后 v2 读取器明确拒绝 v3 存储。

合计 2,300 项受影响测试通过。修正类型检查后，完整构建、74 项聚焦回归和 13 项 Chromium 回放通过。浏览器用例通过实际定时投递、会话持久化和单条回执读取，验收已完成的轮次结果。隔离 Linux arm64 镜像在单次自动化到期前停止，挂载同一数据卷恢复后保存一条定时投递回执。计划时间保留，实际投递晚于启动时间。目标会话由隔离的本地模型夹具完成轮次。再次重启后可读取同一回执和已保存的轮次结果。Linux amd64 镜像复验通过，并在冻结同一 Runtime 进程直到另一个单次任务到期后，解冻投递一次且完成对应轮次。仍需在部署环境验证 OpenSandbox 空闲休眠策略下的调度。

仅 owner 可调用 `schedule.deliveryOutcome`。保存的轮次有已知错误时，返回 `failureReason`。在**投递记录 → 查看会话轮次结果**可看到额度耗尽、限流、凭据或授权问题、模型不可用和上下文超限。原因依据回执关联轮次实际记录的结束错误码，其他错误沿用通用提示。响应传回分类和轮次编号。 [Schedule 宿主](../packages/schedule/schedule/README.zh.md) · [自动化页面](../packages/client/ui-schedule/README.zh.md)

`pnpm exec vitest run --maxWorkers=2 packages/schedule/schedule/tests/delivery-outcome.spec.ts packages/client/ui-schedule/tests` 的 812 项测试通过。完整构建通过 10 项检查。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/schedule-after.e2e.ts` 的 12 项 Chromium 检查通过，覆盖自动化已投递后因额度耗尽终止并显示对应记录。构建后的 CLI 通过 17 项 Runtime 目录和冒烟检查。

入队前确认已有目标会话不存在时，Host 保存未投递记录。仅 owner 可通过 `schedule.runHistory` 读取。**投递记录**显示计划时间、尝试时间、触发来源及重新选择会话的提示。定时触发在同一次写入暂停规则。手动或外部触发保留原计划，并返回原错误。已确认的会话收件箱回执继续由 `schedule.history` 返回。v4 存储可读 v1 至 v3，首次写入后需要支持 v4 的宿主。 [Schedule 存储](../packages/schedule/schedule/README.zh.md#storage-format) · [升级指南](upgrade-guide/v0.2.3-alpha.4/schedule-delivery-triggers/guide.zh.md)

`pnpm exec vitest run --maxWorkers=2 packages/schedule/schedule/tests packages/client/ui-schedule/tests packages/experimental/liveshare/tests/viewer-access-policy.spec.ts packages/storage/storage-json/tests packages/storage/storage-sqlite/tests` 的 1,802 项测试通过，覆盖 owner 权限、游标拒绝、v3 到 v4 存储、重启，以及时钟回拨并裁剪后的顺序。完整构建通过 10 项检查。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/schedule-after.e2e.ts` 的 13 项 Chromium 检查通过。构建后的 CLI 通过 17 项 Runtime 目录与冒烟检查。浏览器已检查桌面宽度和 390px 下浅色及深色显示。

自动化任务页通过插槽注入的 `useRecordRequest` Hook 读取打开「记录」页签的请求。投递记录中的按钮从当前行发起查询，并在该行展示结果。

### EMP-06 ui-agentos-employee-shell

员工菜单版镜像包含员工菜单和会话文件下载。Linux/amd64 镜像通过 17 项离线检查。两名隔离员工从 A 端登录，经浏览器核对各自的身份和月度用量、访问个人设置和快捷键、下载各自会话中封存的 TXT，并确认退出后原工作台会话已失效。

员工插件接管侧边栏底部的账户入口。姓名、部门和本月人民币用量来自工作台接口。菜单复用个人中心和快捷键速查，退出登录先由 A 端撤销会话，再返回员工登录页。

[员工壳插件](../packages/client/ui-agentos-employee-shell/README.zh.md)增加**设置 → 个人中心**，沿用工作台 Cookie 读取员工身份、部门和人民币预算。浏览器请求实例路径下的 `api/agentos/me`。面板关闭或隐藏后取消请求，临时故障可重试，会话过期时提示从 A 端员工入口重新打开。[Runtime 配置](../deploy/agentos-runtime/README.zh.md)仅在对应实例的 Web 路径启用此插件。独立首页也通过同一员工接口读取姓名，资料不可用时沿用默认标题。本期用量统一采用该接口的人民币月度预算。

`pnpm exec vitest run packages/client/ui-agentos-employee-shell/tests` 的 21 项测试通过。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 10 项测试通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-personal-center.e2e.ts` 验证了实际设置页面、带部署前缀的实例路径、预算临时故障和会话过期。首页新增问候、默认标题及输入框保留也在后续 Chromium 回放通过。A 当前 BFF 工作区的员工工作台协议和任务测试在隔离环境通过，共 14 项。

新增 `conversation.composer.notice` 插槽在主输入框上方展示预算提示，保留已挂载的输入框。个人中心共用同一提示。有限月度预算的用量达到 95% 时提示接近上限，用尽或额度为零时提示达到上限，无上限预算不显示预警。可见区域共用重叠的工作台读取，发送权限由网关校验。员工壳和会话定向检查通过 85 项，员工壳定向源码覆盖率为 100%。完整构建和 3 项 Chromium 检查通过，覆盖输入区预警、设置中额度用尽，以及接口失败和会话过期。同一浏览器套件随后验证浅色和深色主题下预算提示在 390px 与输入框两侧对齐，设置中的长文本在 390px 和 768px 换行，并可通过键盘打开和关闭个人中心。

[模型适配器](../packages/llm/llm-pi-ai/README.zh.md)将 LiteLLM 的支出上限拒绝映射为 `QUOTA`。默认策略结束请求，无自动重试。Web 提示和保存的会话轮次均显示额度耗尽。`pnpm exec vitest run --maxWorkers=2 packages/llm/llm/tests packages/llm/llm-pi-ai/tests/adapter.spec.ts packages/client/ui-agentos-employee-shell/tests` 的 402 项测试通过。构建后的 CLI 通过 17 项 Runtime 目录和冒烟检查。`agentos-personal-center.e2e.ts` 与 `live-interactions.e2e.ts` 共四项 Chromium 回放通过，覆盖资料、预算、额度提示和失败记录。

点击输入区预算提醒中的**查看用量**，可打开个人中心查看当月预算。浏览器有权打开设置时，设置壳提供 `settingsNavigation.openSection(id)`。员工壳观察该服务并传入 `agentos-personal-center` 分区 ID。当前视图和未发送草稿保留，关闭设置后焦点返回预算提醒中的操作按钮。`pnpm exec vitest run --maxWorkers=2 packages/client/ui-agentos-employee-shell/tests packages/client/ui-settings-general/tests` 的 170 项测试通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-personal-center.e2e.ts` 的两项 Chromium 检查通过，覆盖键盘操作、草稿保留、浅色及深色主题下的窄屏布局。完整构建通过 10 项检查，构建后的 CLI 通过 17 项 Runtime 目录与冒烟检查。

最终个人中心复验执行 `pnpm exec vitest run --maxWorkers=2 packages/client/ui-agentos-employee-shell/tests` 通过 40 项，`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-personal-center.e2e.ts` 通过两项 Chromium 检查。浏览器用例覆盖月度消耗和额度、用量直达操作，以及关闭后恢复焦点并保留草稿。

### EMP-08 tool-present 与 fs-local

[交付工具](../packages/deliverables/tool-present/README.zh.md)可在交付成功时封存文件。可选的 `snapshot` 配置指定允许发布的绝对目录和单次合计字节上限。[本地文件系统](../packages/fs/fs-local/README.zh.md)会在读取前后校验同一打开文件的版本。Session 交付事件将原文件信息与封存版本关联，旧事件继续保留原文件路径。[持久化记录](persistence-changes/2026-12-09-present-snapshots.zh.md)说明读取兼容性。

`pnpm exec vitest run packages/fs/fs-local/tests/filesystem.spec.ts packages/fs/fs-sandbox/tests packages/deliverables/tool-present/tests packages/client/ui-deliverables/tests/present-open.host.spec.ts` 通过 171 项，2 项按平台跳过。构建和持久化兼容检查通过。

`dsh-fs` 声明受保护的 `readBytesAtVersion` 读取。共用的 `dsh-util-file-operations` 在读取已打开的文件前后校验预期元数据版本。上述文件系统和发布用例覆盖版本校验及封存文件路径。

### EMP-08 dsh-client-ui-artifacts

工作站 WS01 已备好会话下载测试镜像。镜像通过 17 项离线 Runtime 检查。两名隔离测试员工分别在桌面和窄屏会话中下载了各自封存的 TXT。WS01 员工实例由操作者手动切换。

会话交付卡片将封存文件的事件序号、文件序号、文件名和字节数传给产物插件。卡片和产物页共用下载操作并校验字节数。只记录路径的历史交付仍可预览。下载失败可在原卡片重试。

[产物插件](../packages/client/ui-artifacts/README.zh.md)从实例各会话持久保存的文件发布记录重建分页索引。仅 owner 可调用 `artifacts.list` 获取文件名、大小、发布时间和来源会话凭据。实例路径下的 `api/artifacts.download` 为下载、文本和 PDF 预览读取同一封存版本。PDF 复用文档预览的 Worker，每次渲染一页。列表按文件类型和发布时间筛选后再分页，可刷新首屏。员工 Runtime 只在已识别的实例 Web 路径启用插件。发布限于实例工作区，单次默认最多封存 16 MiB。

`pnpm exec vitest run packages/client/ui-artifacts/tests packages/client/ui-workspace/tests/config.host.spec.ts` 的 18 项通过，覆盖 owner、访客权限和附件校验。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` 验证工作区文件改写后，预览和下载仍取得发布时的文件名与内容。使用已构建的 CLI 运行 `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs deploy/agentos-runtime/smoke.test.mjs`，17 项通过，覆盖员工 Web、WebSocket 及产物列表。Chromium 复跑也验证了按文件类型和发布时间筛选后能读取同一封存版本。

仅 owner 可调用 `api/artifacts.officePreview`。接口把封存的 Office 原件送入已安装的 Office Kit，再呈现 PDF。输入和预览均限制为 16 MiB，默认在 A 端 12 秒代理时限内给转换留 10 秒。原件下载读取封存的 Office 文件。最终定向包测试 800 项通过，7 个文件中的 20 项 Chromium 回放通过，包括工作区 DOCX 被覆盖后仍能预览封存版本。断开外部网络的 Linux arm64 打包镜像也返回了逐字节一致的封存 DOCX，镜像内的原生 Office Kit 从封存原件转出完整的 11,576 字节 PDF。

PNG、JPEG、GIF 和 WebP 预览从 `api/artifacts.download` 读取同一封存版本，预览上限为 16 MiB。`pnpm exec vitest run packages/client/ui-artifacts/tests` 通过 79 项，插件源码的定向覆盖率为 100%。完整构建和产物 Chromium 场景通过，验证修改工作区 PNG 后仍可解码封存原图，以及关闭预览时释放图片 URL。

产物可按封存文件名或来源会话当前标题搜索。`artifacts.list` 支持可选的 `query`，最多 128 个 UTF-16 码元。Host 通过 Session Query 批量读取有权限的来源会话标题，统一匹配后再分页。关联业务单号需接入相应发布服务。插件测试覆盖会话改名、查询取消、撤回来源权限和跨页搜索。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` 验证按文件名和已持久化的会话标题搜索，以及清空搜索。

关闭预览时，焦点回到触发预览的按钮。筛选后该文件行已移除时，焦点移至产物标题。来源归档后仍可访问封存文件，取消归档后可再次跳转到来源会话。本轮 `pnpm run build` 的 10 项通过。`pnpm exec vitest run --maxWorkers=2 packages/client/ui-workspace/tests/workspaces-service.client.spec.ts packages/client/ui-artifacts/tests packages/client/ui-agentos-inbox/tests` 的 235 项通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` 验证键盘焦点、归档后的封存文件下载和取消归档后的跳转。现有 Chromium 取消归档用例也通过。

产物行显示可用的最新来源会话标题，点击标题可打开对应会话。浏览器调用 `artifacts.list` 时传入 `includeSourceTitles: true`。Host 批量查询不同的获授权来源，复用标题搜索结果，并在查询期间权限变化时重新计算分页。标题读取失败时仍可获取封存版本，并提供打开来源会话的通用入口。

使用 `pnpm exec vitest run --maxWorkers=2 --coverage --coverage.include 'packages/client/ui-artifacts/src/**/*.{ts,tsx}' packages/client/ui-artifacts/tests packages/client/ui-agentos-inbox/tests` 验证。131 项定向测试通过，产物插件源码覆盖率为 100%。`pnpm run build` 通过全部 10 项检查。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts apps/web/tests/agentos-inbox.e2e.ts` 通过五项 Chromium 检查。来源链接打开正确会话、遵循归档会话访问限制，且在 390px 的列表内保留操作。已查看桌面及 390px 浅色、深色的渲染结果。使用构建后的 macOS CLI 运行三份 Runtime 冒烟测试文件，通过 17 项。

两名隔离测试员工走 A 端已构建的登录页和 BFF 代理，进入各自的 macOS Runtime 进程。70 项 BFF 断言和 6 项 Chromium 检查通过。两人只看到本人的产物来源标题，点击进入对应会话。覆盖工作区副本后，BFF 仍返回原始封存字节。两名员工的 Bearer 调用任务列表均返回 HTTP 200，同一接口仅使用工作台 Cookie 时均返回 HTTP 401。

产物和通知通过 `openLinkedSession` 打开来源。新增浏览器用例持有会话目录响应，等员工点击来源后才返回。修复前的构建在等待会话打开时超时，修复后的构建在收到响应后打开会话。工作区服务及两个插件注册共 131 项定向检查通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts apps/web/tests/agentos-inbox.e2e.ts` 通过 6 项 Chromium 检查。

### EMP-09 ui-agentos-inbox

[通知插件](../packages/client/ui-agentos-inbox/README.zh.md)从仍保留的产物发布和自动化投递回执生成通知。多项自动化共用一次投递时只显示一条。仅 owner 可读取通知或标记已读，写入持久存储后返回确认。插件通过连接通知客户端重新读取，实例重启后可由同一来源记录与已读标记恢复。删除自动化任务会同时移除其中的投递通知。可在通知中打开来源会话。

`pnpm exec vitest run packages/client/ui-agentos-inbox/tests packages/client/ui-artifacts/tests packages/client/ui-sidebar-documentpreview/tests/pdf-body.client.spec.tsx packages/client/ui-sidebar-documentpreview/tests/pdf-registration.client.spec.ts packages/schedule/schedule/tests/delivery-history.spec.ts packages/experimental/liveshare/tests/endpoint-classification.client.spec.ts` 通过 72 项。Host 用例覆盖重启、owner 权限、同一时刻的分页和并发标记。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts apps/web/tests/agentos-inbox.e2e.ts` 的两项 Chromium 用例通过，覆盖 PDF 翻页与 Worker 释放、键盘标记已读和新浏览器上下文恢复。

点击**全部已读**可确认工作区当前保留的消息。仅 owner 可调用 `employeeInbox.markAllRead`。Host 捕获产物发布序号和自动化消息标识，一次原子写入保存已读状态。捕获之后到达的通知保持未读，即使时间戳相同。再次确认仍保留首次已读时间，兼容现有逐条已读记录。扩展的 Host 和客户端定向检查通过 49 项，通知插件的定向源码覆盖率为 100%。完整构建及两项 Chromium 通知检查通过，覆盖后到的发布记录和新的浏览器上下文。

消息导航显示当前未读总数。仅 owner 可调用 `employeeInbox.unreadCount`。Host 对同一实例内获授权的产物发布与去重后的自动化消息，使用列表共用的持久已读记录统计总数。新投递、标记已读和重连时刷新计数。窄侧栏在未读超过 99 时显示 99+，无障碍描述仍提供精确数字。Chromium 回放验证打开消息页前显示 2 条，全部已读后角标消失，随后发布新产物时显示 1 条。打包镜像挂载同一数据卷重启后，产物消息保留原已读时间，唯一未读项是停机期间到期的自动化通知。标记后再次重启，两个已读时间、两个会话、封存原件和投递回执均可读取。

Chromium 通知回放在两个独立浏览器上下文均已打开时执行全部已读。两个页面无需刷新即同步已读状态和未读角标。随后发布的产物在两个页面均为未读，在新浏览器上下文中也保留未读状态。`apps/web/tests/agentos-inbox.e2e.ts` 的两项 Chromium 测试通过。

Schedule 确认已有目标会话不存在后，消息页从持久化的任务历史读取对应尝试。通知显示任务名称、触发来源和未投递时间。实例所有者可按任务与尝试标识逐条已读，批量已读仅覆盖该次读取捕获的尝试。「查看运行记录」直接打开对应任务的记录页签，无需激活会话。Schedule 通过宿主方法 `inboxRefusals()` 和 `hasInboxRefusal(id, refusalId)` 提供已保存的尝试。当前 Peer 有任务目录读取权限时，消息页调用 `scheduleNavigation.openRecords(id)`。

`pnpm exec vitest run --maxWorkers=2 packages/client/ui-agentos-inbox/tests packages/client/ui-schedule/tests packages/schedule/schedule/tests/delivery-history.spec.ts` 通过 847 项，消息插件定向源码覆盖率为 100%。`pnpm run build` 通过全部 10 项检查。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-inbox.e2e.ts apps/web/tests/schedule-after.e2e.ts` 通过 16 项，验证未投递记录和通知、已读状态以及键盘打开任务记录。使用构建后的 macOS CLI 运行 Runtime 目录和启动测试，通过 17 项。EMP-10 已记录的 Linux 镜像早于本轮消息改动。

Runtime 冒烟检查通过构建后的员工 CLI 启动一个已到期且目标会话缺失的 v3 任务，校验定时器写入 v4 未投递记录、消息身份与该运行一致，以及逐条和批量确认后保留首次已读时间。`AGENTOS_HARNESS_CLI="$PWD/apps/cli/lib/bin.js" node --test deploy/agentos-runtime/{catalog,live-catalog,smoke}.test.mjs` 通过 17 项。使用更新后的用例检查 EMP-10 记录的 Schedule v4 Linux 镜像，在缺少该通知的断言处按预期失败。构建包含目标缺失通知的 Linux 镜像时，本机可用空间在安装依赖阶段降至 1,800 MiB 以下，构建终止，未生成新镜像。 [Runtime 冒烟命令](../deploy/agentos-runtime/README.zh.md)

已投递的自动化通知提供**查看执行结果**，调用 `employeeInbox.deliveryOutcome(id, signal)`。Host 核验实例所有者、准确的投递消息标识和目标会话权限。Schedule 读取该回执对应的已保存会话轮次，并返回可识别的失败原因。读取失败可重试，消息离开页面时取消请求。查询保留通知已有的已读状态。

使用 `pnpm exec vitest run --maxWorkers=2 --coverage --coverage.include 'packages/client/ui-agentos-inbox/src/**/*.{ts,tsx}' packages/client/ui-agentos-inbox/tests packages/schedule/schedule/tests/delivery-outcome.spec.ts packages/experimental/liveshare/tests/endpoint-classification.client.spec.ts` 验证。67 项定向测试通过，消息插件源码覆盖率为 100%。`pnpm run build` 通过全部 10 项检查。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-inbox.e2e.ts apps/web/tests/schedule-after.e2e.ts` 通过 17 项 Chromium 检查，覆盖已保存的额度失败、键盘焦点和 390px 下无横向溢出。已检查桌面及 390px 浅色、深色的展开结果。构建后的 macOS CLI 通过 Runtime 目录和启动测试 17 项。

消息中的执行结果按钮使用稳定的事件回调发起可取消查询。关闭所在行会取消查询，查询期间保留消息已读状态。

LiveShare 将产物列表、员工通知、自动化记录及结果读取标记为仅实例所有者可用。访客权限检查随 Schedule 和 Inbox 测试执行。

### EMP-05 与 EMP-10 AgentOS Runtime

[员工配置](../deploy/agentos-runtime/README.zh.md)在实例 ID 与 BFF 代理的实例 Web 路径匹配时启用员工壳、产物及通知。实例各自保存会话、附件和已读标记。`pnpm run build` 的 10 项检查通过，该镜像对应版本的 Chromium 合并回放通过 7 个文件中的 21 项。使用构建后的 CLI 运行 Runtime 模型目录与冒烟检查，共 17 项通过，覆盖鉴权 Web、WebSocket、产物、通知及两个内置预设。本地 Linux arm64 镜像从干净的源码归档构建，清单摘要为 `sha256:3588c05fe238c489314259e6859b898c6f360b5d25c3b2e03a7b78cce78da444`。`org.opencontainers.image.revision` 标签记录实际构建提交。该镜像用 `--network none` 通过 17 项检查，包含实际打包的产物搜索、未读计数和批量已读接口。Chromium 另验证了栅格图片预览。同一镜像通过 A 端本地配对验收的 64 项断言。两名隔离测试员工走实际密码登录、会话刷新、工作台 Cookie 和 HTTP、WebSocket 代理。两个独立 Chromium 上下文也使用 A 端现有编译产物提交了员工登录表单，并跳转到各自的 DSH 实例。两人只能读取本人的资料、预算、会话历史、消息和封存产物原件。7 项浏览器断言覆盖双人登录、38/40 元时的 95% 预警、63/60 元时的用尽提醒，以及未读角标和全部已读。A 端代理同时验证一人逐条标记已读后，另一人的未读数维持原值。跨实例访问被拒绝，一人退出后仅该员工的工作台访问失效。OpenSandbox 地址发现和预算网关使用隔离测试夹具。配套部署后仍需两名真实员工账号验收。

预算提示对齐修复从干净的源码归档成功构建为 Linux amd64 镜像。本地镜像索引摘要为 `sha256:a3733eee0e44a0cbadd47e1d6cbed72560cb5fedb8c8dd6d9116219814638187`，镜像的 `org.opencontainers.image.revision` 标签标识源码版本。按[断网 Docker 冒烟命令](../deploy/agentos-runtime/README.zh.md)执行的 17 项检查全部通过。同一镜像使用两名隔离测试员工通过 64 项本地 A 端 BFF 断言和 8 项 Chromium 断言，覆盖实际登录跳转和经 A 端代理访问时 390px 预算提示对齐。断网 Office 检查在覆盖工作区原文件后下载了字节一致的封存 DOCX，并调用镜像内的 Office Kit 转出完整 PDF。

预算操作对应的本地 Linux amd64 镜像从干净的源码归档构建。OCI 提交标签标识实际源码，镜像索引摘要为 `sha256:226d93a1e61760329f8a150e1127d7fa1ebfe53a3d79c7cc01ab34120b3f49d0`。构建固定 Node 基础镜像摘要 `sha256:49f7adaf9f1574bc45c20ea317139b39a59d7e758d0e93745e112fd85cb42623`。通过 7 项镜像构建门禁、gzip 导出流检查和 17 项断网容器检查。覆盖工作区原件后，镜像内的 Office Kit 仍能从封存 DOCX 生成完整的 11,571 字节 PDF。 [构建与冒烟命令](../deploy/agentos-runtime/README.zh.md)

同一镜像使用两名隔离员工通过 64 项本地 A 端断言及 15 项 Chromium 检查。两人通过 A 端已构建的密码登录表单进入各自的 DSH 实例，均可用**查看用量**打开个人中心并在关闭后恢复焦点。A 端代理核验本人资料、预算、会话历史、消息和封存文件的访问。额度用尽场景下，打包后的 Runtime 向回环网关夹具发送一次推理请求。收到 HTTP 429 预算拒绝后，界面显示 `QUOTA`，未自动重试，刷新来源会话后仍可读取失败结果。同一镜像在独立卷通过 9 项断网重启检查，保留来源会话、封存原件、已读时间、调度回执和轮次结果。停机和冻结两种场景均恢复了一次超期投递。生产验收仍需使用配套部署的 A 端、网关和 OpenSandbox。

自动化失败原因对应的 Linux amd64 镜像从干净的源码归档构建。OCI 提交标签标识实际源码，本地镜像索引摘要为 `sha256:aafabd713229154c83472240b683b679c78c35e33914d33d1612f12d5d9cb943`。沿用已固定的 Node 基础镜像，通过 7 项构建检查和 17 项断网 CLI 检查。覆盖工作区原件后，镜像内的 Office Kit 从封存 DOCX 转出完整的 11,571 字节 PDF。 [构建与冒烟命令](../deploy/agentos-runtime/README.zh.md)

同一镜像使用两名隔离员工通过 64 项本地 A 端断言和 19 项 Chromium 检查，覆盖实际登录和实例代理。会话和定时任务各有一轮收到回环预算网关的 HTTP 429。自动化投递记录显示额度耗尽，刷新页面后仍能读取，记录中没有原始网关诊断。网关记录每个轮次只请求一次。10 项断网生命周期检查验证了停机和冻结后恢复超期投递，并在再次重启后读回同一份回执和额度失败结果。生产验收需要配套部署的 A 端、网关和 OpenSandbox。

包含 Schedule v4 的 Linux amd64 镜像通过 7 项构建检查和 17 项断网 Runtime 检查。OCI 提交标签与构建所用源码一致，本地镜像索引摘要为 `sha256:ffca7953363e2c170b45546bcd2121b059f4a880bb4d1e04ac01370a6b31e2ce`。覆盖工作区原件后，Office Kit 从封存原件转出完整的 11,571 字节 PDF。 [构建与冒烟命令](../deploy/agentos-runtime/README.zh.md)

7 项升级及重启检查使用打包后的 v3 和 v4 宿主挂载同一个独立数据卷。新版读取旧回执时保持 v3 文件字节不变。首次写入保存手动未投递记录并标记 v4，定时触发后任务暂停。再次重启保留两次未投递记录、旧回执、封存文件和已读时间。打包后的 v3 读取器拒绝打开 v4 文件，字节保持不变。

同一镜像使用两名隔离员工通过 64 项本地 A 端断言及 21 项 Chromium 检查。员工经实际 A 端登录跳转后能查看自己的目标缺失记录。另一名员工用同一个任务 ID 查询时，接口返回任务不存在。回环网关对每个额度拒绝轮次只收到一次请求。生产验收仍需配套部署的 A 端、网关和 OpenSandbox。

本地 `pnpm run test:docs` 通过 18 项，开发基线的 3 项检查仍失败，涉及两处相对链接、四份文档缺少另一语言版本，以及根指令文件的字数上限。本次修改的两份双语文档和提交检查通过。

最终合并定向覆盖率检查通过 18 个测试文件中的 247 项。V8 测得三项新增插件、共用 PDF 阅读器及两个新增 Schedule 读取模块的语句、分支、函数和行覆盖率均为 100%。用例覆盖访问授权、取消读取、分页及已读状态持久化。

包含产物来源标题的本地 Linux amd64 镜像通过 7 项构建检查和 17 项断网 Runtime 冒烟检查。OCI 索引为 `sha256:6f01afc36ecd6a8368132dfa712e3e020418485426de58ed34877228b8fb2542`。工作区副本覆盖后，Office Kit 从封存 DOCX 转出 PDF。该镜像早于记录导航和 lint 修正。 [构建与冒烟命令](../deploy/agentos-runtime/README.zh.md)

记录导航和 lint 修正通过 12 个文件中的 525 项定向测试。回调修正后复验 85 项执行结果相关用例，通过全部 10 项 `pnpm run build` 检查，`pnpm run lint:contracts-ready` 退出状态为 0。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-inbox.e2e.ts apps/web/tests/schedule-after.e2e.ts apps/web/tests/model-only.e2e.ts -t 'outcome|quota|withdrawn model'` 通过全部 4 项选定的 Chromium 检查。

较早的 Linux 镜像使用两名隔离员工通过 69 项本地 BFF 断言，覆盖来源校验、独立会话目录、封存原件和各自的已读状态。Chromium 在会话目录首次返回前打开来源会报告未知会话。修复后的 macOS Runtime 通过 70 项 BFF 断言和 6 项 Chromium 检查。两名员工在会话目录被延迟时点击来源，目录返回后均进入正确会话。修复版 Linux amd64 镜像的 OCI 索引为 `sha256:21d9f81e1787e9d41d7d51de0df002f75242218dce395bdbffc01708ee855223`。镜像由固定 Node 基础镜像和干净的源码归档构建，OCI 提交标签标识实际源码。通过 7 项构建检查和 17 项断网 Runtime 检查。工作区副本被覆盖后，镜像内 Office Kit 从未变化的封存 DOCX 转出完整的 11,571 字节 PDF。同一 Linux 镜像还通过 70 项本地 A BFF 断言和 6 项 Chromium 检查。两名员工在独立浏览器上下文中等待会话目录时点击来源，目录返回后均进入正确会话，且只看到本人的来源标题和封存原件。部署环境的真实员工验收待完成。 [构建与冒烟命令](../deploy/agentos-runtime/README.zh.md)

同一镜像在独立数据卷通过 7 项 Schedule 升级和重启检查。读取 v3 时保留存储字节，首次写入 v4 时保存手动未投递记录。定时触发保存一条未投递记录，并暂停目标缺失的任务。再次重启后保留两条失败记录、此前的成功投递回执和已读状态。v3 读取器拒绝打开 v4 数据，原字节保留。

Web bundle 声明默认停用的员工壳、产物和通知条目。AgentOS 实例 overlay 在对应 Web 路径启用这三个插件，并为 standard 与 PTC 预设配置文件封存。生成的 Host 和 Client 目录记录对应的 Remote 和 Slot 定义。打包后的 Runtime 冒烟检查验证生产依赖树可以解析插件。

已验收的 OCI 镜像按 Docker 归档格式导出并经 gzip 压缩。归档保留验收镜像索引、提交标签及 Linux amd64 清单，20 个镜像数据块通过 SHA-256 校验。随附校验文件记录归档传输摘要。 [分发和导入 Runtime 镜像](../deploy/agentos-runtime/README.zh.md)

## 联调依赖

A 端工作区的 `docs/employee-client-integration.md` 记录员工工作台入口。员工通过 A 端 `/client/login` 登录后，A 端调用 `POST /agent-instances/{id}/dashboard/session` 打开本人默认实例，再跳转到实例 Web 路径。限定实例路径的工作台 Cookie 可读取 `GET /agent-instances/{id}/web/api/agentos/me`，取得身份、部门和月度预算。

两名隔离员工用各自的工作台 Cookie 读取了本人资料和月度预算。部署验收使用能提供上述现有路由的 A 端版本。

前期联调也确认了暂缓任务的接口条件。A 端现有 `/me/task-runs` 任务账本要求员工 Bearer，两名隔离员工仅附工作台 Cookie 时均收到 HTTP 401。A 端 Runtime 请求模型拒绝 DSH 登记插件使用的 `source: harness`。A 端隔离回归通过 15 项，跳过 1 项数据库后端用例，覆盖员工工作台、任务账本及令牌的本人权限。
