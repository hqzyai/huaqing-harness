# AgentOS 员工 Web 开发里程碑

[English](development-milestones.md) | 中文

## 目标和范围

在 `feat/add-plugin` 交付员工 Web 插件，并通过同一 Runtime 镜像验收员工配置。A 端负责员工登录，专家与技能插件由其他同事交付。本次开发负责接入该插件，以及员工界面、业务任务展示、产物、消息、自动化和 Runtime 装配。

## 插件开发顺序

| 任务 | 负责插件 | 验收项 | 实现状态 | 验收状态 |
| --- | --- | --- | --- | --- |
| EMP-01 | `ui-conversation` | 独立首页在创建 Session 前即可展示插件内容。进入会话时保留输入框。员工入口的提供方就绪后接入对应动作。 | 首页插槽已实现，员工入口待对接 | 77 项定向测试和 Chromium 启动检查通过，待员工联调 |
| EMP-02 | `ui-workspace` | 按日期分组员工会话历史，保留现有会话操作和搜索。 | 日期分组和 Runtime 正文搜索已实现 | 597 项定向测试和 Chromium 历史、搜索检查通过，待员工联调 |
| EMP-03 | `ui-model-selection` 与 `ui-settings-models` | 读取网关的授权模型，落实员工侧展示和选择规则。 | 目录调用已修复，显示规则进行中 | 145 项定向测试与搜索回放通过 |
| EMP-04 | `ui-schedule` 与 `dsh-schedule` | 根据真实记录展示投递与执行结果，验证重启和休眠后的行为。 | 待开发 | 待验收 |
| EMP-05 | `agentos-employee-runtime` | 核验员工权限及资源归属，保留可恢复的办理和交付操作记录。 | 待开发 | 待验收 |
| EMP-06 | `ui-agentos-employee-shell` | 接入 A 端员工及用量数据，挂载员工首页、授权导航和设置。 | 待开发 | 待验收 |
| EMP-07 | `ui-agentos-tasks` | 持久化材料和确认状态，验证 OA 草稿可对账和更正。 | 待开发 | 待验收 |
| EMP-08 | `dsh-client-ui-artifacts` | 只列出员工有权访问的跨会话产物，预览已发布的文件版本。 | 待开发 | 待验收 |
| EMP-09 | `ui-agentos-inbox` | 重连后恢复每位员工的消息及已读状态。 | 待开发 | 待验收 |
| EMP-10 | AgentOS Runtime 装配 | 从同一制品加载各插件，验证 A 端入口和两位员工的数据隔离。 | 待开发 | 待验收 |

## 插件开发记录

每个插件改动后记录实际变更、接口和装配方式、验证命令及结果、待联调项。插件行为记在所属 README。上表分别记录实现与验收状态。

### EMP-01 ui-conversation

首项改动新增 `conversation.hero.headline` 和 `conversation.hero.suggestions`。[插件 README](../packages/client/ui-conversation/README.zh.md#shell-and-standard-props)说明适用的页面位置。员工数据和入口动作依赖员工首页及专家插件。新增测试覆盖无 Session 首页、标题回退、嵌入页隔离及切换会话时保留输入框。

已执行 `pnpm exec vitest run packages/client/ui-conversation/tests/skeleton.client.spec.tsx packages/client/ui-conversation/tests/apply-inject.client.spec.tsx`，77 项通过。`pnpm run verify-client-ui-i18n` 和三份定向双语文档记录检查通过。加入历史分组前的源码和制品构建检查通过。全量 GUI 有三项设置及重连测试失败，原开发分支能复现相同失败。Chromium 启动检查验证了首次连接工作区保留输入框，以及重开会话加载快照时输入框仍可见。浏览器夹具已按开发分支实际使用的 Huaqing 品牌图片验证。


### EMP-02 ui-workspace 与 Runtime 搜索

[工作区插件](../packages/client/ui-workspace/README.zh.md)在**视图选项**增加**按日期**，以浏览器本地日期分组。用户可从菜单开启，其他视图仍可使用原先的排序和拖动顺序。[Runtime 配置](../deploy/agentos-runtime/README.zh.md)在首次搜正文时打开内存索引。

`pnpm exec vitest run packages/client/ui-workspace/tests` 的 597 项测试通过，覆盖日期边界和保留原有手动顺序。`node --test deploy/agentos-runtime/catalog.test.mjs deploy/agentos-runtime/live-catalog.test.mjs` 的 9 项测试通过。本地浏览器已回放未打开会话的正文搜索。`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/workspace-recency.e2e.ts apps/web/tests/startup-auto-selection.e2e.ts` 的 4 项 Chromium 检查通过，覆盖切换日期分组及恢复原排序。Runtime 拒绝无效网关和通过 CLI 运行、登记会话的两项 smoke 通过。

### EMP-03 dsh-api-gateway

修复浏览器 Remote 对末尾可省略 JSON 参数的校验。`models.catalog()` 使用默认缓存策略，`models.catalog(true)` 仍可强制刷新。客户端和 Host 继续拒绝缺少必填字段的请求。[Gateway README](../packages/api/gateway/README.zh.md#client-service-clientremote-ctx-key-remote)描述调用规则。

`pnpm exec vitest run packages/api/gateway/tests/gateway.client.spec.ts packages/api/settings-controller/tests/models.host.spec.ts` 的 145 项测试通过。重建 Gateway 后，`DSH_SNAPSHOT=replay pnpm run test:web:built apps/web/tests/navigation-panes.e2e.ts -t 'finds an unopened seeded session'` 通过。员工模型展示另按 EMP-03 验收。

## 联调依赖

需要当前 A 端员工身份和用量接口、任务办理与材料确认协议、产物读取和消息已读协议。历史 BFF 的事件请求字段与当前 Runtime 不兼容。专家与技能的真实交付也需联调。优先开发不依赖这些接口的会话历史、模型选择和自动化界面。
