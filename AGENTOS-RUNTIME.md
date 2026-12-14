# Harness 品牌化维护参考

`dev` 用于 AgentOS runtime 开发，`feature/shixun` 保留实训基地交付线。本文记录 `dev` 的华清品牌差异，供同步官方源码、处理冲突和验收镜像时查阅。

## 品牌化改动清单

| 位置 | 改动点 |
| --- | --- |
| [品牌插件 `ui-brand-official`](packages/client/ui-brand-official/src/client/index.ts) | 通过 `sidebar.brand.mark`、`sidebar.brand.name` 和 `conversation.hero.brand.mark` 插槽提供华清标志及侧栏品牌名。标志组件在 [Brand.tsx](packages/client/ui-brand-official/src/client/Brand.tsx)。 |
| [通用语言包 `locale`](packages/client/locale/src/locales) | 更新八种界面语言的产品名称和相关品牌文案。 |
| [会话插件 `ui-conversation`](packages/client/ui-conversation) | 新对话标题改为 Huaqing Harness，删除标题旁「预览版」的渲染、样式和翻译键。渲染入口是 [EmptyHero.tsx](packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx)。 |
| [模型设置 `ui-settings-models`](packages/client/ui-settings-models/src/client/index.ts) | 移除首次启动的「预览版说明」注册。模型凭据引导保留独立配置。 |
| [预设插件 `ui-agent-preset`](packages/client/ui-agent-preset/src/client) | 调整模式说明与插件制作指南中的 DSH 产品文案。 |
| [主题插件 `ui-theme`](packages/client/ui-theme) | 引入 [华清主题](packages/client/ui-theme/src/styles/huaqing-brand.css)和[字体样式](packages/client/ui-theme/src/styles/huaqing-font.css)，随构建分发 Geist、Geist Mono、Noto Sans SC 和各自许可证。 |
| [Web 入口](apps/web/index.html)及[构建配置](apps/web/vite.config.ts) | 更新浏览器标题、favicon、[Web App Manifest](apps/web/public/manifest.webmanifest)和[品牌图标](apps/web/public/hqzyai-logomark.svg)。Vite 输出字体许可证，正式构建标题由 [client-build-environment.ts](scripts/client-build-environment.ts) 配置。 |
| [界面测试与快照](snapshots/web) | 更新侧栏、空白会话及相关 Web 测试的预期文案。侧栏生产代码通过品牌插槽接收显示内容。 |

## AgentOS 专用设置

[profile.mjs](deploy/agentos-runtime/profile.mjs) 停用 DeepSeek 账号、通知、凭据引导、会话日志上传和专用模型适配，改由 AgentOS 网关提供模型。默认实验性插件继续展示。这个配置只应用于 AgentOS runtime。技术包名、协议、模型名、第三方供应商名和上游许可证保留原样。

[Runtime Dockerfile](deploy/agentos-runtime/Dockerfile) 比对最终镜像里的会话 `client.js` 和本次编译产物，并拒绝仍含预览标记的产物。启动和推理测试通过后，仍需验收实际镜像提供的 Web 页面。[构建和测试说明](deploy/agentos-runtime/README.md)
