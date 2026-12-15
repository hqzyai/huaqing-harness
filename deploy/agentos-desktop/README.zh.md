# 华清工作台桌面客户端

[English](README.md) | 中文

华清工作台在 Windows 或 macOS 窗口中打开企业部署的 AgentOS 员工 Web。首次打开通用安装包时，填写管理员提供的完整员工入口，例如 `https://agentos.example.com/app/client`。企业使用独立的身份提供方或工作台域名时，在「其他受信任的地址」中逐行填写需要在窗口中打开的来源，例如 `https://sso.example.com`。HTTPS 使用系统信任的证书。员工入口和其他受信任的来源均支持通过 HTTP 访问私有 IPv4 地址（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）、唯一本地 IPv6 地址（`fc00::/7`）及本机回环地址（`localhost`、`127.0.0.1`、`[::1]`）。例如，填写 `http://192.168.1.10/app/client/login` 可直接打开登录页，填写 `http://192.168.1.10/app/client` 可恢复已有会话。其他来源的协议、主机和端口须与跳转目标一致。

AgentOS 网页负责登录、账号绑定、找到员工的默认 Harness 实例和退出登录。持久 Cookie 保存在当前系统用户的应用数据目录，每个员工入口来源使用独立浏览器会话。员工切换账号时，从工作台的员工菜单退出。页面首次显示内容前，加载较慢时会出现进度提示。等待六秒后可点击「重试」重新打开员工入口。可从应用菜单重新打开员工入口，通用安装包还支持重新填写连接设置。需要使用麦克风或其他设备权限的页面功能目前无法在壳内使用。

## 打包与安装

在仓库根目录使用锁文件安装依赖后运行。正式包使用目标平台的[签名和发布环境](../../apps/desktop/packaging/README.zh.md)。macOS 目标为 `mac-arm64` 或 `mac-x64`，Windows 目标为 `win-x64`。双击 Windows 安装程序，或打开 macOS 磁盘映像并将应用拖入 Applications。离开内网时仍可安装和保存连接设置，登录需能访问员工入口。

```sh
node deploy/agentos-desktop/build.cjs mac-arm64
node deploy/agentos-desktop/build.cjs win-x64
```

管理员可加 `--config deployment.json` 生成固定入口的安装包。客户端直接进入预配置入口，重新打包可变更地址。配置只包含网页地址，请勿填写账号、令牌或 Cookie。

```json
{
  "entryUrl": "https://agentos.example.com/app/client",
  "trustedOrigins": ["https://sso.example.com"]
}
```

本机验证可加 `--unsigned`；产物在仓库的 `.artifacts/agentos-desktop/<目标>/<签名模式>`，也可用 `--output` 指定目录。仅需应用目录时加 `--dir`。正式 macOS 包需 Developer ID 签名和公证，正式 Windows 包需配置仓库的 Authenticode 签名凭据。

## 验证

```sh
node --test deploy/agentos-desktop/policy.test.cjs
node --test deploy/agentos-desktop/smoke.test.cjs
```

桌面回归需要图形环境和已安装的 Electron 可执行文件，可以通过 `ELECTRON_EXECUTABLE` 指定。测试使用临时用户目录和本机服务验证登录跳转、带 Cookie 的 WebSocket、子窗口、重启和更换入口。实际部署验收时，使用已分配默认实例的测试员工，在目标设备上完成登录、对话、重启恢复和退出后的重新登录。启用企业单点登录时还需验证该身份提供方允许在嵌入式浏览器中登录。
