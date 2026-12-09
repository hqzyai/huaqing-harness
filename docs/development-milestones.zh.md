# AgentOS 员工 Web 开发里程碑

[English](development-milestones.md) | 中文

## 目标和范围

在 `feat/add-plugin` 交付员工 Web 插件，并通过同一 Runtime 镜像验收员工配置。A 端负责员工登录，专家与技能插件由其他同事交付。本次开发负责接入该插件，以及员工界面、业务任务展示、产物、消息、自动化和 Runtime 装配。

## 插件开发顺序

| 任务 | 负责插件 | 验收项 | 实现状态 | 验收状态 |
| --- | --- | --- | --- | --- |
| EMP-01 | `ui-conversation` | 独立首页在创建 Session 前即可展示插件内容。进入会话时保留输入框。员工入口的提供方就绪后接入对应动作。 | 首页插槽已实现，员工入口待对接 | 77 项定向测试和 Chromium 启动检查通过，待员工联调 |
| EMP-02 | `ui-workspace` | 按日期分组员工会话历史，保留现有会话操作和搜索。 | 日期分组和 Runtime 正文搜索已实现 | 601 项定向测试和 Chromium 历史、搜索检查通过，待员工联调 |
| EMP-03 | `ui-model-selection` 与 `ui-settings-models` | 读取网关的授权模型，落实员工侧展示和选择规则。 | 托管选择器及模型设置入口已实现，办理锁定和服务端权限待接入 | 选择器及配置检查通过，待员工联调 |
| EMP-04 | `ui-schedule` 与 `dsh-schedule` | 根据真实记录展示投递与执行结果，验证重启和休眠后的行为。 | 投递时间、触发来源和原会话跳转已实现，待关联执行结果 | Chromium 回放和 Schedule 测试通过，待员工联调 |
| EMP-05 | `agentos-employee-runtime` | 核验员工权限及资源归属，保留可恢复的办理和交付操作记录。 | 待开发 | 待验收 |
| EMP-06 | `ui-agentos-employee-shell` | 接入 A 端员工及用量数据，挂载员工首页、授权导航和设置。 | 个人中心已实现，员工首页和导航待接入 | Cookie 协议与本地 Chromium 通过，待配套部署 |
| EMP-07 | `ui-agentos-tasks` | 持久化材料和确认状态，验证 OA 草稿可对账和更正。 | 待开发 | 待验收 |
| EMP-08 | `dsh-client-ui-artifacts` | 只列出员工有权访问的跨会话产物，预览已发布的文件版本。 | 文件封存、跨会话分页、文本预览和下载已实现，OA、专家产物待联调 | 权限、Chromium 和 Runtime CLI 检查通过，待配套部署 |
| EMP-09 | `ui-agentos-inbox` | 重连后恢复每位员工的消息及已读状态。 | 待开发 | 待验收 |
| EMP-10 | AgentOS Runtime 装配 | 从同一制品加载各插件，验证 A 端入口和两位员工的数据隔离。 | 待开发 | 待验收 |

## 插件开发记录

每个插件改动后记录实际变更、接口和装配方式、验证命令及结果、待联调项。插件行为记在所属 README。上表分别记录实现与验收状态。

### EMP-01 ui-conversation

首项改动新增 `conversation.hero.headline` 和 `conversation.hero.suggestions`。[插件 README](../packages/client/ui-conversation/README.zh.md#shell-and-standard-props)说明适用的页面位置。员工数据和入口动作依赖员工首页及专家插件。新增测试覆盖无 Session 首页、标题回退、嵌入页隔离及切换会话时保留输入框。

已执行 `pnpm exec vitest run packages/client/ui-conversation/tests/skeleton.client.spec.tsx packages/client/ui-conversation/tests/apply-inject.client.spec.tsx`，77 项通过。`pnpm run verify-client-ui-i18n` 和三份定向双语文档记录检查通过。加入历史分组前的源码和制品构建检查通过。全量 GUI 有三项设置及重连测试失败，原开发分支能复现相同失败。Chromium 启动检查验证了首次连接工作区保留输入框，以及重开会话加载快照时输入框仍可见。浏览器夹具已按开发分支实际使用的 Huaqing 品牌图片验证。


### EMP-02 ui-workspace 与 Runtime 搜索

[工作区插件](../packages/client/ui-workspace/README.zh.md)在**视图选项**增加**按日期**，以浏览器本地日期分组。托管 Runtime 对未保存视图偏好的员工默认使用日期分组。员工仍可在其他视图使用原先的排序和拖动顺序。[Runtime 配置](../deploy/agentos-runtime/README.zh.md)在首次搜正文时打开内存索引。

`pnpm exec vitest run packages/client/ui-workspace/tests` 的 601 项测试通过，覆盖日期边界、保存偏好和手动顺序。工作区插件重建后的 3 项 Chromium 历史用例通过，覆盖无保存偏好时启用默认分组。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 9 项测试通过。本地浏览器已回放未打开会话的正文搜索。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/workspace-recency.e2e.ts apps/web/tests/startup-auto-selection.e2e.ts` 的 4 项 Chromium 检查通过，覆盖切换日期分组及恢复原排序。Runtime 拒绝无效网关和通过 CLI 运行、登记会话的两项 smoke 通过。

### EMP-03 dsh-api-gateway

修复浏览器 Remote 对末尾可省略 JSON 参数的校验。`models.catalog()` 使用默认缓存策略，`models.catalog(true)` 仍可强制刷新。客户端和 Host 继续拒绝缺少必填字段的请求。[Gateway README](../packages/api/gateway/README.zh.md#client-service-clientremote-ctx-key-remote)描述调用规则。

`pnpm exec vitest run packages/api/gateway/tests/gateway.client.spec.ts packages/api/settings-controller/tests/models.host.spec.ts` 的 145 项测试通过。重建 Gateway 后，`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/navigation-panes.e2e.ts -t 'finds an unopened seeded session'` 通过。员工模型展示另按 EMP-03 验收。

### EMP-03 ui-model-selection 与 ui-settings-models

[模型选择插件](../packages/client/ui-model-selection/README.zh.md)通过 [AgentOS Runtime 配置](../deploy/agentos-runtime/README.zh.md)启用 `presentation: model-only`。唯一可用且已选中的模型以只读方式展示；目录有其他模型或需要恢复时，选择器仍可打开。`/model` 可刷新同一模型目录。托管配置停用 `ui-settings-models`，关闭模型设置页和供应商配置引导。办理中的模型锁定和服务端权限需随员工接入验收。

`pnpm exec vitest run packages/client/ui-model-selection/tests` 的 115 项测试通过。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 9 项测试通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/model-only.e2e.ts` 在 Chromium 通过，覆盖目录变化和选择第二个模型。插件源码与制品构建通过。

### EMP-04 ui-schedule

[自动化插件](../packages/client/ui-schedule/README.zh.md)在**投递记录**中分别显示会话收件箱确认的实际投递时间、计划或请求时间，并保留打开目标会话的入口。[Schedule 宿主](../packages/schedule/schedule/README.zh.md#storage-format)将触发来源与新回执一起保存。旧 v1 和 v2 回执保留原有字段，页面显示来源未知。[v3 升级指南](upgrade-guide/v0.2.3-alpha.4/schedule-delivery-triggers/guide.zh.md)说明了备份和回退步骤。每条记录的执行结果仍需关联目标会话的实际记录。

`pnpm exec vitest run packages/client/ui-schedule/tests packages/schedule/schedule/tests` 的 1,614 项测试通过，覆盖重启恢复同一已排队投递、时钟行为和回执分页。重建客户端后执行 `DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/schedule-after.e2e.ts -t 'batches one latest occurrence'`，使用 Runtime 保存的回执及生成的会话完成浏览器回放。

v3 源码在隔离检出通过 1,619 项 Schedule 测试和 97 项 JSON/SQLite 后端测试。实际分支复跑 `storage-evolution.spec.ts` 和 `delivery-history.client.spec.tsx` 的 68 项测试通过，覆盖重启后恢复定时、手动和外部触发来源、只读打开 v2 时文件字节不变，以及首次写入后 v2 读取器明确拒绝 v3 存储。

### EMP-06 ui-agentos-employee-shell

[员工壳插件](../packages/client/ui-agentos-employee-shell/README.zh.md)增加**设置 → 个人中心**，沿用工作台 Cookie 读取员工身份、部门和人民币预算。浏览器请求实例路径下的 `api/agentos/me`。面板关闭或隐藏后取消请求，临时故障可重试，会话过期时提示从 A 端员工入口重新打开。[Runtime 配置](../deploy/agentos-runtime/README.zh.md)仅在对应实例的 Web 路径启用此插件。员工首页、按权限显示的导航、用量趋势和连接状态仍待接入。

`pnpm exec vitest run packages/client/ui-agentos-employee-shell/tests` 的 21 项测试通过。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 10 项测试通过。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-personal-center.e2e.ts` 验证了实际设置页面、带部署前缀的实例路径、预算临时故障和会话过期。A 当前 BFF 工作区的员工工作台协议和任务测试在隔离环境通过，共 14 项。

### EMP-08 tool-present 与 fs-local

[交付工具](../packages/deliverables/tool-present/README.zh.md)可在交付成功时封存文件。可选的 `snapshot` 配置指定允许发布的绝对目录和单次合计字节上限。[本地文件系统](../packages/fs/fs-local/README.zh.md)会在读取前后校验同一打开文件的版本。Session 交付事件将原文件信息与封存版本关联，旧事件继续保留原文件路径。[持久化记录](persistence-changes/2026-12-09-present-snapshots.zh.md)说明读取兼容性。

`pnpm exec vitest run packages/fs/fs-local/tests/filesystem.spec.ts packages/fs/fs-sandbox/tests packages/deliverables/tool-present/tests packages/client/ui-deliverables/tests/present-open.host.spec.ts` 通过 171 项，2 项按平台跳过。构建和持久化兼容检查通过。

### EMP-08 dsh-client-ui-artifacts

[产物插件](../packages/client/ui-artifacts/README.zh.md)从实例各会话持久保存的文件发布记录重建分页索引。仅 owner 可调用 `artifacts.list` 获取文件名、大小、发布时间和来源会话凭据。实例路径下的 `api/artifacts.download` 为下载和受支持的文本预览读取同一封存版本。员工 Runtime 只在已识别的实例 Web 路径启用插件。发布限于实例工作区，单次默认最多封存 16 MiB。专家归属及 OA 草稿记录仍依赖各自的发布服务。

`pnpm exec vitest run packages/client/ui-artifacts/tests packages/client/ui-workspace/tests/config.host.spec.ts` 的 18 项通过，覆盖 owner、访客权限和附件校验。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/agentos-artifacts.e2e.ts` 验证工作区文件改写后，预览和下载仍取得发布时的文件名与内容。使用已构建的 CLI 运行 `node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs deploy/agentos-runtime/smoke.test.mjs`，17 项通过，覆盖员工 Web、WebSocket 及产物列表。

## 联调依赖

A 端 `rbac-dev` 的 `e88adbc2` 及其工作区已暂存改动中的 `docs/employee-client-integration.md` 提供员工工作台接入文档。带工作台 Cookie 的 `GET /agent-instances/{id}/web/api/agentos/me` 返回身份、部门和月度预算，部署时需使用包含该路由的 A 端制品。`GET /me/task-runs` 及详情、事件接口要求员工 Bearer 凭证，任务内产物字段提供元数据。工作台任务办理、材料确认、产物文件下载及消息已读状态的来源需在联调中确认。专家与技能插件交付后进行联调。
