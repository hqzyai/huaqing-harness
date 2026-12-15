# Harness 识别插件

[English](README.md) | 中文

在仓库根目录执行 `node deploy/agentos-runtime/recognition-plugin/pack.mjs /绝对输出目录`，分别打包 `agentos_ocr` 和 `agentos_asr`。两个包可独立安装。

## 安装和配置

在 Harness Web 的 **插件 → 已安装 → 添加插件** 中填写 `file:/绝对路径/安装包.tgz`，安装后启用。路径须能由运行 Harness 的机器或容器读取。

- **AgentOS 托管实例**可以沿用实例的网关地址和虚拟密钥。默认模型组为 `ocr` 或 `asr`，密钥需要有对应权限。
- **独立 Harness** 在插件的组件行点击 **配置**，填写 API 基础地址、模型 ID 和 API Key。OCR 还需要选择图片对话或专用 OCR。API Key 保存在 Harness 的凭据存储中。

把输入文件放到实例工作区，再让 Agent 调用对应工具。

## 自动部署配置

ASR 使用 `DSH_RECOGNITION_ASR_` 前缀，OCR 使用 `DSH_RECOGNITION_OCR_` 前缀。

| 后缀 | 用途 |
| --- | --- |
| `BASE_URL` | API 基础地址，按服务要求包含 `/v1` |
| `MODEL` | 默认模型 ID |
| `API_KEY_ENV` | 保存 API Key 的环境变量名，默认为 `OPENAI_API_KEY` |

显式配置 OCR 地址时，默认使用图片对话接口。兼容 AgentOS `/ocr` 的服务可设置 `DSH_RECOGNITION_OCR_MODE=native`。托管实例默认通过网关的 `/model/info` 识别 OCR 接口类型。
