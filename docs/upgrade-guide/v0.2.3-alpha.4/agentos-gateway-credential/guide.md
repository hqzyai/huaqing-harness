---
kind: upgrade-guide
description: "AgentOS Runtime uses the instance gateway credential from the launching environment."
---

# AgentOS Runtime uses its launch gateway credential

English | [中文](guide.zh.md)

## Change

AgentOS Runtime inference now uses the `OPENAI_API_KEY` that AgentOS provides when starting the instance. Previously, an `OPENAI_API_KEY` in the local credential file could take precedence for inference. The credential API reports this reference as read-only in an AgentOS Runtime. Its local value, if present, remains on disk. Other references use the default credential file at `$DSH_HOME/.credentials.yaml`.

## Migration

1. Check that the assigned AgentOS gateway key is available to the instance as `OPENAI_API_KEY`. Apply any planned rotation in AgentOS before restarting the instance with the new image.
2. If you used a nondefault credentials document, back it up and copy the other references and records you still need into `$DSH_HOME/.credentials.yaml`. Preserve ownership and private file permissions. The gateway key comes from the launch environment.
3. Open the employee workspace, verify the assigned provider and model list, and send a test message. Check that the gateway attributes that request to the instance’s key. [Runtime verification](../../../../deploy/agentos-runtime/README.md)
