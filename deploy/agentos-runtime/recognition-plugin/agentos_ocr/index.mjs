import z from '@deepseek-ai/schemastery';
import { applyRecognition } from './host.mjs';

export const name = 'agentos_ocr';
export const inject = ['tools', 'fs', 'workingDirectory', 'credentials'];

export const Config = z.object({
  baseUrl: z.string().default('').volatile(),
  model: z.string().default('').volatile(),
  ocrMode: z.union(['chat', 'native']).default('chat').volatile(),
});

/**
 * Register the OCR tool in the Harness Host.
 * @param {object} config - Editable service settings.
 * @param {object} ctx - Host context with tool, filesystem, and working-directory services.
 */
export function apply(ctx, config) {
  applyRecognition('ocr', ctx, config);
}
