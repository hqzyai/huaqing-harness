import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from './live-catalog.mjs';

test('catalog opens share discovery, reuse recent results, and can force a refresh', async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'fixture-key';
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });
  let refresh;
  let visible;
  const ctx = {
    on: (event, listener) => {
      if (event === 'models/catalog-refresh') refresh = listener;
    },
    effect: () => {},
    piAiProviders: {
      register: (provider, profile) => {
        assert.equal(provider, 'agentos');
        visible = profile.models.map(model => model.id);
        const dispose = () => { visible = []; };
        dispose.replace = (next) => { visible = next.models.map(model => model.id); };
        return dispose;
      },
    },
  };
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  let calls = 0;
  let response = Promise.resolve({ data: [{ id: 'ocr', mode: 'chat' }] });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fixture-key');
    if (url.endsWith('/models')) {
      calls++;
      const data = await response;
      return { ok: true, json: async () => data };
    }
    return { ok: true, json: async () => ({ data: [] }) };
  });
  apply(ctx, {
    models: [{ id: 'deepseek', maxTokens: 4096 }],
    base: 'https://gateway.test/v1', cacheMs: 60000, fallbackMaxTokens: 4096,
  });
  assert.deepEqual(visible, ['deepseek']);
  await refresh(false);
  assert.equal(calls, 0);
  const forced = refresh(true);
  assert.equal(refresh(true), forced);
  assert.equal(refresh(false), forced);
  await forced;
  assert.equal(calls, 1);
  assert.deepEqual(visible, ['ocr']);
  await refresh(false);
  assert.equal(calls, 1);
  response = Promise.resolve({ data: [] });
  now += 60000;
  await refresh(false);
  assert.deepEqual(visible, []);
  assert.equal(calls, 2);
  response = Promise.resolve({ data: [{ id: 'deepseek', mode: 'chat' }] });
  await refresh(true);
  assert.deepEqual(visible, ['deepseek']);
});
