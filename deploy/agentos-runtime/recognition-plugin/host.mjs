import { credentialName } from './settings.mjs';
import { registerRecognition } from './recognition.mjs';

/**
 * Register recognition tools using the recognition endpoint configured for this Host.
 * @param {'ocr' | 'asr'} only - Recognition tool provided by this bundle.
 * @param {object} ctx - Host context with tool, filesystem, and working-directory services.
 */
export function applyRecognition(only, ctx, config) {
  registerRecognition(ctx, { only, resolveOptions: () => resolveOptions(only, ctx, config) });
}

async function resolveOptions(only, ctx, config) {
  const prefix = 'DSH_RECOGNITION_' + only.toUpperCase();
  const savedBase = config.baseUrl.get()?.trim();
  const savedModel = config.model.get()?.trim();
  if (savedBase) {
    const base = serviceBase(savedBase);
    const key = (await ctx.credentials.resolve(await credentialName('agentos_' + only, base)))?.value;
    if (!key || !savedModel) throw new Error('Set the model and API key on the recognition plugin page');
    return { base, key, defaultModel: savedModel, ocrMode: config.ocrMode?.get() };
  }
  const configuredBase = process.env[prefix + '_BASE_URL']?.trim();
  const base = (configuredBase || process.env.OPENAI_BASE_URL?.trim())?.replace(/\/+$/, '');
  const keyEnv = process.env[prefix + '_API_KEY_ENV']?.trim() || 'OPENAI_API_KEY';
  const key = process.env[keyEnv]?.trim();
  if (!base || !key) {
    throw new Error('Recognition requires a service URL and a Host API key for ' + only);
  }

  const model = process.env[prefix + '_MODEL']?.trim()
    || process.env['AGENTOS_HARNESS_' + only.toUpperCase() + '_MODEL']?.trim()
    || only;
  const ocrMode = process.env.DSH_RECOGNITION_OCR_MODE?.trim() || (configuredBase ? 'chat' : 'gateway');
  if (only === 'ocr' && !['chat', 'native', 'gateway'].includes(ocrMode)) {
    throw new Error('DSH_RECOGNITION_OCR_MODE must be chat, native, or gateway');
  }

  return { base: serviceBase(base), key, defaultModel: model, ocrMode };
}

function serviceBase(base) {
  const endpoint = new URL(base);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Recognition requires an HTTP(S) service URL without credentials, query, or fragment');
  }

  return base.replace(/\/+$/, '');
}
