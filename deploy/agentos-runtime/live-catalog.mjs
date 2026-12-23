import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CatalogQuotaError, discoverModels } from './catalog.mjs';
import { gatewayProvider } from './profile.mjs';

export const name = 'agentos-live-catalog';
export const inject = ['piAiProviders', 'llm'];

// Only a confirmed budget denial can start the Web profile without a catalog.
// Never advertise guessed routes or send a completion until discovery succeeds.
async function blockedProvider(ctx) {
  const resolve = createRequire('/opt/dsh/package.json').resolve;
  const scope = existsSync('/opt/dsh/node_modules/@hqzyai/dsh-llm') ? '@hqzyai' : '@deepseek-ai';
  const { LlmAdapter, LlmError } = await import(resolve(scope + '/dsh-llm'));
  class QuotaAdapter extends LlmAdapter {
    async listModels() { throw new LlmError('当前请求的额度已用尽，请恢复额度后刷新模型列表。', 'QUOTA'); }
    async prepareCall() { throw new LlmError('AgentOS gateway budget exhausted', 'QUOTA'); }
  }
  return ctx.llm.registerAdapter(['agentos'], new QuotaAdapter());
}

/** Refresh the instance's live provider before the host serves its model catalog. */
export function apply(ctx, { models, base, fallbackMaxTokens, cacheMs, visionModels, preferred }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('AgentOS model catalog needs the instance virtual key');
  const lifetime = new AbortController();
  let loadedAt;
  let lastModels;
  let pending;
  let registration;
  function publish(next) {
    if (registration && next.length === 0) {
      registration();
      registration = undefined;
    } else if (next.length > 0 && registration === undefined) {
      registration = ctx.piAiProviders.register('agentos', gatewayProvider(next, base));
    } else if (registration && JSON.stringify(next) !== JSON.stringify(lastModels)) {
      registration.replace(gatewayProvider(next, base));
    }
    lastModels = next;
    loadedAt = performance.now();
  }

  let blocked;
  let selection;
  const cold = models.length === 0;
  if (cold) {
    ctx.provide('agentDefaultModel', {
      currentSelection: () => selection ?? { provider: 'agentos', model: 'quota-exhausted' },
      async saveSelection(next) { selection = { ...next }; },
    });
    blocked = blockedProvider(ctx);
    lastModels = [];
    loadedAt = -Infinity;
  } else publish(models);
  function refresh(force) {
    if (pending !== undefined) return pending;
    if (!force && performance.now() - loadedAt < cacheMs) return;
    pending = discoverModels(base, key, fallbackMaxTokens, fetch, lifetime.signal, visionModels)
      .then(async next => {
        if (lifetime.signal.aborted) return;
        if (blocked && next.length) {
          const release = await blocked;
          if (lifetime.signal.aborted) return;
          release();
          blocked = undefined;
        }
        publish(next);
        if (cold && next.length && !selection) {
          const model = next.find(item => item.id === preferred) ?? next[0];
          selection = { provider: 'agentos', model: model.id };
        }
      }, error => {
        if (lifetime.signal.aborted) return;
        if (!(error instanceof CatalogQuotaError)) throw new Error('Could not refresh AgentOS models');
        if (error.visible) publish(lastModels.filter(model => error.visible.has(model.id)));
        // A forced read can fail inside the previous success window. Retry on the next open.
        loadedAt = -Infinity;
        console.warn('AgentOS catalog quota exhausted. Retaining previously confirmed models until the next refresh.');
      })
      .finally(() => { pending = undefined; });
    return pending;
  }
  ctx.on('llm/catalog-refresh', refresh);
  ctx.effect(() => () => { lifetime.abort(); }, 'agentos-live-catalog: stop discovery');
  if (blocked) return blocked.then(() => undefined);
}
