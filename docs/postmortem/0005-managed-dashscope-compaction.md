# Post-mortem 0005 · Repeated compaction during long tasks on managed dashscope

English | [中文](0005-managed-dashscope-compaction.zh.md)

## Executive summary

After managed DSH raised the per-request output budget for `dashscope` to 16384 tokens, the compactor still reserved another 65536 tokens. Compaction could start at 36% of a 128000-token window. Short conversations verified the output cap but missed repeated tool calls. The fixed image reserves 16384 extra tokens on this route, raising the trigger to 95232 while keeping automatic compaction and overflow recovery enabled.

## Incident and impact

On 21 December 2026, the fourth turn of a long task on WS01 took 30 steps and recorded 38 compaction attempts. Of the 28 summaries, 12 covered just one history entry each. Repeated requests for summaries consumed model credits and delayed the task.

After the user stopped the task, the last `turn/end` recorded `aborted` with reason `user`. Two subsequent checks returned `running=false`. The trace view retains completed compaction events. To tell whether work continues, check the current turn and any new events while preserving the history.

## Root cause

To give reasoning models room to answer, the previous image raised the fallback output budget from 4096 to 16384 when the gateway supplied no output cap. The [threshold calculation](../../packages/compaction/compaction-basic/src/config.ts) accounts for the context window, the request output budget and extra compaction headroom separately. With the default ratio of 0.8, the trigger is `floor(min(window × 0.8, window − output budget − headroomTokens))`.

| Configuration | Window | Output budget | Extra headroom | Trigger |
|---|---:|---:|---:|---:|
| Original fallback | 128000 | 4096 | 65536 | 58368 |
| During repeated compaction | 128000 | 16384 | 65536 | 46080 |
| Fixed image | 128000 | 16384 | 16384 | 95232 |

As tools returned results, individual requests repeatedly reached about 50000 input tokens. The compactor kept recent messages intact, sometimes leaving just one older summary eligible for compaction. The default policy allows one additional attempt if the result still exceeds the threshold. This explains how 30 steps could trigger 38 attempts.

When a proposed summary including message framing cost an estimated 1993 tokens and the original content cost 1968, the [size check](../../packages/compaction/compaction-basic/src/region.ts) rejected the replacement with `summary is not smaller than the shadowed content`. Keeping this check prevents a summary from consuming more space than it frees.

## Image fix and registration

The fixed image `hqzyai/agentos-runtime-harness:ws01-f72e61d-13541437-compact-a4047806` derives from `hqzyai/agentos-runtime-harness:ws01-f72e61d-dc79470-13541437`. The build added the following configuration to each `compaction-basic` entry in `standard.patch.yml`, `ptc.patch.yml`, `minimal.patch.yml` and `cordis.patch.yml` in the [Web presets directory](../../packages/bundle/web-app/presets).

```yaml
config:
  modelPolicies:
    - provider: agentos
      model: dashscope
      headroomTokens: 16384
```

The policy matches only `agentos/dashscope`. With no explicit summary `maxTokens`, the summary cap follows headroom down to 16384. The main conversation still uses the gateway cap or fallback, subject to the remaining context space. The derived image carries this configuration. Check all four presets when rebuilding from a different base image.

After the initial build on WS01, the AgentOS runtime image picker still showed only previous versions. The operator backed up the configuration, appended the new tag to `AI_AGENT_HARNESS_RUNTIME_IMAGE` and the sandbox allowlist `images.harness`, then recreated the `agentos-server` container with its existing image to reload the settings. Once healthy, the service returned the new tag exactly once in `runtime_image_options()` and the allowlist. Registration preserved the default image and all seven running instances. Refresh the page and reopen the runtime settings to identify the fixed image by its `compact-a4047806` suffix.

## Verification and regression checks

The following comparisons ran Harness Web in disposable containers with networking disabled, a simulated gateway and identical synthetic inputs. They are separate from the production incident counts.

| Scenario | Previous image | Fixed image |
|---|---|---|
| Four warm-up turns followed by 30 steps with 29 `glob` calls and simulated input usage of 51500 tokens per request | 30 attempts, 3 summaries | 30 steps completed without compaction |
| 14 consecutive turns of about 32000 characters each | First compaction on turn 6, 5 total | First compaction on turn 12, 1 total |

Recalculate the trigger for the active route whenever the output cap or context window changes. Count `compaction/start` events for attempts and `compaction/summary` events for applied summaries. Exercise both repeated tool calls at moderate usage and long conversations approaching the window limit. Confirm the latter can still compact and continue.
