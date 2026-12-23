import { CatalogQuotaError, discoverModels } from './catalog.mjs';
import { gatewayProvider } from './profile.mjs';

export const name = 'agentos-live-catalog';
export const inject = ['piAiProviders'];

/** Refresh the instance's live provider before the host serves its model catalog. */
export function apply(ctx, { models, base, fallbackMaxTokens, cacheMs, visionModels }) {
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

  publish(models);
  ctx.on('llm/catalog-refresh', (force) => {
    if (pending !== undefined) return pending;
    if (!force && performance.now() - loadedAt < cacheMs) return;
    pending = discoverModels(base, key, fallbackMaxTokens, fetch, lifetime.signal, visionModels)
      .then(next => {
        if (!lifetime.signal.aborted) publish(next);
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
  });
  ctx.effect(() => () => { lifetime.abort(); }, 'agentos-live-catalog: stop discovery');
}
