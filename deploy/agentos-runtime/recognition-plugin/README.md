# Harness recognition plugins

English | [中文](README.zh.md)

From the repository root, run `node deploy/agentos-runtime/recognition-plugin/pack.mjs /absolute/output/directory` to build separate packages for `agentos_ocr` and `agentos_asr`. You can install either package independently.

## Installation and configuration

In Harness Web, select **Plugins → Installed → Add plugin**. Enter `file:/absolute/path/package.tgz`, install the package and enable it. The machine or container running Harness needs read access to the file.

- **AgentOS managed instances** can use the instance gateway and virtual key. The key needs access to the appropriate default model group, `ocr` or `asr`.
- **Standalone Harness users** select **Configure** on the plugin component row and enter the API base URL, model ID and API key. For OCR, choose image chat or a dedicated OCR endpoint. Harness saves the API key in its credential store.

Put input files in the instance workspace and ask the agent to call the appropriate tool.

## Automated deployment

Use the `DSH_RECOGNITION_ASR_` prefix for ASR and `DSH_RECOGNITION_OCR_` for OCR.

| Suffix | Purpose |
| --- | --- |
| `BASE_URL` | API base URL, including `/v1` when required by the service |
| `MODEL` | Default model ID |
| `API_KEY_ENV` | Name of the environment variable holding the API key, defaulting to `OPENAI_API_KEY` |

When you specify an OCR endpoint, the plugin uses image chat by default. For services compatible with AgentOS `/ocr`, set `DSH_RECOGNITION_OCR_MODE=native`. Managed instances detect the OCR endpoint type through the gateway's `/model/info` endpoint by default.
