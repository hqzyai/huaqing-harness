import { discoverModels } from './catalog.mjs';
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
    const serialized = JSON.stringify(next);
    if (registration && next.length === 0) {
      registration();
      registration = undefined;
    } else if (next.length > 0 && registration === undefined) {
      registration = ctx.piAiProviders.register('agentos', gatewayProvider(next, base));
    } else if (serialized !== lastModels && registration) {
      registration.replace(gatewayProvider(next, base));
    }
    lastModels = serialized;
    loadedAt = performance.now();
  }

  publish(models);
  ctx.on('models/catalog-refresh', (force) => {
    if (pending !== undefined) return pending;
    if (!force && performance.now() - loadedAt < cacheMs) return;
    pending = discoverModels(base, key, fallbackMaxTokens, fetch, lifetime.signal, visionModels)
      .then(publish, () => {
        if (!lifetime.signal.aborted) throw new Error('Could not refresh AgentOS models');
      })
      .finally(() => { pending = undefined; });
    return pending;
  });
  ctx.effect(() => () => { lifetime.abort(); }, 'agentos-live-catalog: stop discovery');
}
