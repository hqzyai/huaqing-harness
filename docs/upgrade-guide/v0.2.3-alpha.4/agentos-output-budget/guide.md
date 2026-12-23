---
kind: upgrade-guide
description: "Managed AgentOS images replace the dashscope-only output fallback with AGENTOS_HARNESS_MAX_OUTPUT_TOKENS for all chat aliases."
---

# Managed AgentOS images share one output fallback

English | [中文](guide.zh.md)

## Change

Managed images previously defaulted to 16384 output tokens for `dashscope` and 4096 for other chat aliases when the gateway omitted output limits. All chat aliases now default to 16384 in managed images. The runtime ignores `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS`. Explicit gateway output limits still take precedence. Longer responses can cost more.

## Migration

1. Remove `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS` from your instance configuration. To change the fallback, set `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` to a positive integer. Set per-route output limits in the gateway.
2. Recreate the instance with the updated image and its existing data volume. For a chat route without an output limit, check that the next main request uses the configured `max_tokens` after a catalog refresh.
