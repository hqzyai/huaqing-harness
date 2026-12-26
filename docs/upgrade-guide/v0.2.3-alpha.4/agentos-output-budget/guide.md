---
kind: upgrade-guide
description: "Managed AgentOS chat requests now defer to the gateway when no output limit is configured."
---

# Managed AgentOS chat output limits

English | [中文](guide.zh.md)

## Change

Managed images previously supplied a fallback output limit when the gateway declared none. Managed chat requests now omit both `max_tokens` and `max_completion_tokens` by default. The gateway or model chooses its own limit, which may change response length, latency and cost. Explicit gateway output limits still take precedence. The context window and compaction summary limit remain separate.

## Migration

1. Remove `AGENTOS_HARNESS_DASHSCOPE_FALLBACK_TOKENS` from the instance configuration. Leave `AGENTOS_HARNESS_MAX_OUTPUT_TOKENS` unset to use gateway defaults. To keep a fixed fallback for all chat aliases, set it to a positive integer such as `16384`.
2. Recreate the instance with the updated image and its existing data volume. Refresh the model catalog. On a route without an output limit, verify that the next chat request omits both fields or sends the configured fallback as `max_tokens`. For a route with an explicit cap, verify that the request respects that cap.
