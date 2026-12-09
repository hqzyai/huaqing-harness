import z from '@deepseek-ai/schemastery';
import { applyRecognition } from './host.mjs';

export const name = 'agentos_asr';
export const inject = ['tools', 'fs', 'workingDirectory', 'credentials'];

export const Config = z.object({
  baseUrl: z.string().default('').volatile(),
  model: z.string().default('').volatile(),
});

/**
 * Register the ASR tool in the Harness Host.
 * @param {object} config - Editable service settings.
 * @param {object} ctx - Host context with tool, filesystem, and working-directory services.
 */
export function apply(ctx, config) {
  applyRecognition('asr', ctx, config);
}
