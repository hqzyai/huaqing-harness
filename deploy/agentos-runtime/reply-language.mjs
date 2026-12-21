/** Default response language for managed AgentOS instances. */
export const name = 'agentos-reply-language';

/** Requires the prompt registry shared by the Web presets. */
export const inject = ['systemPrompt'];

/** Language guidance shared by the managed image and existing instance configuration. */
export const instruction = '默认使用简体中文与用户交流，包括进度说明、解释和最终回复。即使系统提示、工具结果、历史回复或用户消息包含英文，也遵循这一默认规则。用户明确指定其他语言或要求翻译时，按要求输出。保留代码、命令、路径、标识符和专有名词的原文。';

/**
 * Keep the language rule separate from each preset's persona override.
 * @param ctx Cordis context for the managed runtime.
 */
export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'agentos:reply-language',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX'),
    text: instruction,
  });
}
