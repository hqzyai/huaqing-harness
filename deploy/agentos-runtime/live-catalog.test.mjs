import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from './live-catalog.mjs';

function fixture(t) {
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
      if (event === 'llm/catalog-refresh') refresh = listener;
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
  apply(ctx, {
    models: [{ id: 'deepseek', maxTokens: 4096 }],
    base: 'https://gateway.test/v1', cacheMs: 60000, fallbackMaxTokens: 4096,
  });
  return { refresh, get visible() { return visible; } };
}

test('catalog opens share discovery, reuse recent results, and can force a refresh', async (t) => {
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
  const host = fixture(t);
  const { refresh } = host;
  assert.deepEqual(host.visible, ['deepseek']);
  await refresh(false);
  assert.equal(calls, 0);
  const forced = refresh(true);
  assert.equal(refresh(true), forced);
  assert.equal(refresh(false), forced);
  await forced;
  assert.equal(calls, 1);
  assert.deepEqual(host.visible, ['ocr']);
  await refresh(false);
  assert.equal(calls, 1);
  response = Promise.resolve({ data: [] });
  now += 60000;
  await refresh(false);
  assert.deepEqual(host.visible, []);
  assert.equal(calls, 2);
  response = Promise.resolve({ data: [{ id: 'deepseek', mode: 'chat' }] });
  await refresh(true);
  assert.deepEqual(host.visible, ['deepseek']);
});

test('quota keeps confirmed models, shares the request and retries without extending freshness', async t => {
  const warnings = [];
  t.mock.method(console, 'warn', text => warnings.push(text));
  const host = fixture(t);
  let denied = true;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.endsWith('/models')) return Response.json({ data: [] });
    calls++;
    if (denied) return Response.json({ error: { type: 'budget_exceeded', message: 'secret key or cost' } }, { status: 429 });
    return Response.json({ data: [{ id: 'new', mode: 'chat' }] });
  });
  const pending = host.refresh(true);
  assert.equal(host.refresh(false), pending);
  await pending;
  assert.equal(calls, 1);
  assert.deepEqual(host.visible, ['deepseek']);
  assert.match(warnings[0], /quota exhausted/);
  assert.doesNotMatch(warnings.join(' '), /secret|fixture-key/);
  await host.refresh(false);
  assert.equal(calls, 2);
  denied = false;
  await host.refresh(false);
  assert.deepEqual(host.visible, ['new']);
  await host.refresh(false);
  assert.equal(calls, 3);
});

test('metadata quota respects scope changes and never restores withdrawn routes', async t => {
  t.mock.method(console, 'warn', () => {});
  const host = fixture(t);
  let listing = [{ id: 'deepseek' }, { id: 'unknown' }];
  let denied = true;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/models')) return Response.json({ data: listing });
    if (denied) return Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
    return Response.json({ data: [{ model_name: 'unknown', model_info: { mode: 'chat' } }] });
  });
  await host.refresh(true);
  assert.deepEqual(host.visible, ['deepseek']);
  listing = [{ id: 'deepseek', mode: 'embedding' }, { id: 'unknown' }];
  await host.refresh(false);
  assert.deepEqual(host.visible, []);
  listing = [{ id: 'deepseek' }, { id: 'unknown' }];
  await host.refresh(false);
  assert.deepEqual(host.visible, []);
  denied = false;
  await host.refresh(false);
  assert.deepEqual(host.visible, ['unknown']);
});

test('authentication, throttling, malformed errors and outages still fail refresh', async t => {
  const host = fixture(t);
  const replies = [
    Response.json({ error: { type: 'budget_exceeded' } }, { status: 401 }),
    Response.json({ error: { type: 'rate_limit_exceeded', message: 'budget_exceeded' } }, { status: 429 }),
    new Response('not JSON', { status: 429 }),
    new Response(null, { status: 503 }),
    Response.json({}),
  ];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  while (replies.length) {
    await assert.rejects(host.refresh(true), /Could not refresh AgentOS models/);
    assert.deepEqual(host.visible, ['deepseek']);
  }
});
