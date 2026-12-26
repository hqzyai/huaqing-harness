import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialModels, CatalogQuotaError, modelCatalog, discoverModels } from './catalog.mjs';
import { employeeProfileRows, gatewayProfile, presentSnapshotByteLimit } from './profile.mjs';

test('logical models use the smallest known deployment limit and exclude unscoped models', () => {
  const models = modelCatalog({ data: [{ id: 'dashscope', max_input_tokens: 128000 }] }, { data: [
    { model_name: 'dashscope', model_info: { mode: 'chat', max_output_tokens: 32768, max_input_tokens: 128000 } },
    { model_name: 'dashscope', model_info: { mode: 'chat', max_output_tokens: 16384, max_input_tokens: 64000 } },
    { model_name: 'private', model_info: { mode: 'chat', max_output_tokens: 100 } },
  ] });
  assert.deepEqual(models, [{ id: 'dashscope', name: 'dashscope', maxTokens: 16384, contextWindow: 64000 }]);
});

test('model display names preserve the request alias and fall back when blank', () => {
  const models = modelCatalog({ data: [
    { id: 'listed', mode: 'chat', display_name: ' Listed model ' },
    { id: 'projected', mode: 'chat' },
    { id: 'fallback', mode: 'chat', display_name: ' ' },
  ] }, { data: [
    { model_name: 'projected', model_info: { agentos_model_group_display_name: 'Projected model' } },
  ] });
  assert.deepEqual(models.map(({ id, name }) => [id, name]), [
    ['listed', 'Listed model'], ['projected', 'Projected model'], ['fallback', 'fallback'],
  ]);
});

test('listing limits are honored and unknown outputs use a bounded fallback', () => {
  assert.deepEqual(modelCatalog({ data: [null, { id: 'known', mode: 'chat', max_output_tokens: 32768 },
    { id: 'unknown', mode: 'chat' }, { id: 'unknown', mode: 'chat' }] }, undefined), [
    { id: 'known', name: 'known', maxTokens: 32768 },
    { id: 'unknown', name: 'unknown', maxTokens: 4096 },
  ]);
  assert.equal(modelCatalog({ data: [{ id: 'x', mode: 'chat' }] }, undefined, 2048)[0].maxTokens, 2048);
  assert.throws(() => modelCatalog({ data: [] }, undefined, 0), /positive integer/);
});

test('metadata access denial preserves scoped models and never includes a key in the profile', async () => {
  const original = console.warn;
  console.warn = () => {};
  try {
    const calls = [];
    const models = await discoverModels('http://gateway/v1', 'fixture-key', 4096, async (url, options) => {
      calls.push(url);
      assert.equal(options.headers.Authorization, 'Bearer fixture-key');
      return url.endsWith('/models') ? { ok: true, json: async () => ({ data: [{ id: 'scoped', mode: 'chat' }] }) }
        : { ok: false, status: 403 };
    });
    assert.deepEqual(calls, ['http://gateway/v1/models', 'http://gateway/model/info']);
    const profile = gatewayProfile(models, 'http://gateway/v1');
    assert.doesNotMatch(JSON.stringify(profile), /fixture-key/);
    assert.deepEqual(profile.find(row => row.id === 'ui-model-selection').config, { presentation: 'model-only' });
    assert.equal(profile.find(row => row.id === 'ui-settings-models').disabled, true);
    assert.deepEqual(models, [{ id: 'scoped', name: 'scoped', maxTokens: 4096 }]);
  } finally { console.warn = original; }
});

 test('denied model metadata fails discovery when the listing cannot classify models', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await assert.rejects(discoverModels('http://gateway/v1', 'fixture-key', 4096, async url =>
    url.endsWith('/models') ? { ok: true, json: async () => ({ data: [{ id: 'unclassified' }] }) }
      : { ok: false, status: 403 }), /model modes unavailable/);
});

test('only an identified AgentOS instance Web mount enables employee features', () => {
  assert.deepEqual(employeeProfileRows({}), []);
  assert.deepEqual(employeeProfileRows({ AGENTOS_HARNESS_PUBLIC_URL: 'https://agentos.example/web/' }), []);
  const environment = {
    AGENTOS_AGENT_INSTANCE_ID: 'instance-123',
    AGENTOS_HARNESS_PUBLIC_URL: 'https://agentos.example/api/agent-instances/instance-123/web/',
  };
  assert.deepEqual(employeeProfileRows(environment), [
    { insert: [{ id: 'agentos-reply-language', name: new URL('./reply-language.mjs', import.meta.url).href }] },
    { id: 'ui-agentos-employee-shell', disabled: false },
    { id: 'ui-artifacts', disabled: false },
    { id: 'ui-agentos-inbox', disabled: false },
  ]);
  assert.throws(() => employeeProfileRows({ ...environment, AGENTOS_AGENT_INSTANCE_ID: 'other-instance' }), /configured instance Web mount/);
});

test('the employee publication limit defaults to 16 MiB and caps decimal overrides at 64 MiB', () => {
  assert.equal(presentSnapshotByteLimit(), 16 * 1024 * 1024);
  assert.equal(presentSnapshotByteLimit('1'), 1);
  assert.equal(presentSnapshotByteLimit('67108864'), 64 * 1024 * 1024);
  for (const invalid of ['', '0', '-1', '1.5', '1e6', '0x10', ' 10', '67108865', '9999999999999999999']) {
    assert.throws(() => presentSnapshotByteLimit(invalid), /AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES/);
  }
});

test('AgentOS enables session content search with a lazy in-memory index', () => {
  const profile = gatewayProfile([{ id: 'model', maxTokens: 4096 }], 'http://gateway/v1');
  assert.deepEqual(profile.find(row => row.id === 'session-query-sqlite')?.config, {
    path: ':memory:',
    openAt: 'first-search',
  });
  assert.deepEqual(profile.find(row => row.id === 'ui-workspace')?.config, { defaultGroupBy: 'date' });
  assert.deepEqual(profile.find(row => row.id === 'credentials')?.config, { readOnlyEnvironmentRefs: ['OPENAI_API_KEY'] });
});

test('AgentOS hides DeepSeek account and upload settings while keeping default plugin offers', () => {
  const profile = gatewayProfile([{ id: 'model', maxTokens: 4096 }], 'http://gateway/v1');
  for (const id of ['ui-settings-account', 'ui-account-notifications', 'ui-settings-session-log', 'session-log-deepseek']) {
    assert.equal(profile.find(row => row.id === id).disabled, true);
  }
  assert.equal(profile.some(row => row.id === 'plugin-manager'), false);
 });

test('chat catalog excludes explicitly non-chat deployments and accepts an empty scoped list', async () => {
  const models = await discoverModels('http://gateway/v1', 'fixture-key', 4096, async url => ({
    ok: true,
    json: async () => url.endsWith('/models') ? { data: [{ id: 'ocr' }, { id: 'asr' }, { id: 'unclassified' }, { id: 'mixed' }] } : { data: [
      { model_name: 'ocr', model_info: { mode: 'chat' } },
      { model_name: 'asr', model_info: { mode: 'audio_transcription' } },
      { model_name: 'mixed', model_info: { mode: 'chat' } },
      { model_name: 'mixed', model_info: { mode: 'embedding' } },
    ] },
  }));
  assert.deepEqual(models.map(model => model.id), ['ocr']);
  const profile = gatewayProfile(models, 'http://gateway/v1', undefined, { cacheMs: 10000, fallbackMaxTokens: 4096 });
  assert.deepEqual(profile.find(row => row.id === 'llm-pi-ai').config.providers, {});
  assert.equal(profile.find(row => row.insert).insert[0].id, 'agentos-live-catalog');
});

test('retains explicit image input support for scoped chat models', () => {
  const listing = { data: [{ id: 'vision' }, { id: 'mixed' }, { id: 'ocr', mode: 'chat' }] };
  const details = { data: [
    { model_name: 'vision', model_info: { mode: 'chat', supports_vision: true } },
    { model_name: 'mixed', model_info: { mode: 'chat', supports_vision: true } },
    { model_name: 'mixed', model_info: { mode: 'chat', supports_vision: false } },
  ] };
  const models = modelCatalog(listing, details, 4096, ['ocr', 'unscoped']);
  assert.deepEqual(models.map(({ id, input }) => [id, input]), [
    ['vision', ['text', 'image']],
    ['mixed', undefined],
    ['ocr', ['text', 'image']],
  ]);
});

test('a configured chat group fills missing vision metadata but cannot override a refusal', () => {
  const listing = { data: [{ id: 'dashscope' }, { id: 'vllm-local', mode: 'chat' }] };
  const routes = [null, undefined].map(supports_vision => ({
    model_name: 'dashscope', model_info: { mode: 'chat', supports_vision },
  }));
  const inputs = () => modelCatalog(listing, { data: routes }, 4096, ['dashscope']).map(model => model.input);
  assert.deepEqual(inputs(), [['text', 'image'], undefined]);
  listing.data[0].supports_vision = false;
  assert.deepEqual(inputs(), [undefined, undefined]);
  listing.data[0].supports_vision = true;
  routes[0].model_info.supports_vision = false;
  assert.deepEqual(inputs(), [undefined, undefined]);
  routes[0].model_info.mode = 'image_generation';
  assert.deepEqual(inputs(), [undefined]);
});

test('all aliases share the fallback only when no output cap is known', () => {
  const listing = { data: ['dashscope', 'renamed', 'another-group'].map(id =>
    ({ id, mode: 'chat', max_input_tokens: 1000000 })) };
  const routes = { data: [
    { model_name: 'renamed', model_info: { max_output_tokens: 32768 } },
    { model_name: 'another-group', model_info: { max_tokens: 2048 } },
  ] };
  for (const fallback of [16384, 8192]) {
    const caps = details => modelCatalog(listing, details, fallback).map(row => row.maxTokens);
    assert.deepEqual(caps(undefined), [fallback, fallback, fallback]);
    assert.deepEqual(caps(routes), [fallback, 32768, 2048]);
  }
});

test('managed gateway policy keeps context separate and honors explicit caps', () => {
  const listing = { data: [{ id: 'group', mode: 'chat', max_input_tokens: 1000000 }] };
  const [uncapped] = modelCatalog(listing, undefined, null);
  assert.deepEqual(uncapped, { id: 'group', name: 'group', contextWindow: 1000000 });
  const routes = { data: [32768, 8192].map(max_output_tokens =>
    ({ model_name: 'group', model_info: { max_output_tokens } })) };
  assert.equal(modelCatalog(listing, routes, null)[0].maxTokens, 8192);
  assert.equal(modelCatalog(listing, routes, 16384)[0].maxTokens, 8192);
  assert.equal(modelCatalog(listing, undefined, 16384)[0].maxTokens, 16384);
  assert.throws(() => modelCatalog(listing, undefined, NaN), /positive integer/);
});

test('cold discovery never invents models or exposes a rejected key on quota exhaustion', async () => {
  for (const status of [402, 429]) {
    await assert.rejects(discoverModels('http://gateway/v1', 'fixture-key', 4096, async () =>
      Response.json({ error: { type: 'budget_exceeded', message: 'Key=fixture-key' } }, { status })), error => {
      assert.ok(error instanceof CatalogQuotaError);
      assert.match(error.message, /quota exhausted/);
      assert.doesNotMatch(error.message, /fixture-key/);
      return true;
    });
  }
});

test('explicit chat modes still work when only optional model limits are over budget', async t => {
  t.mock.method(console, 'warn', () => {});
  const models = await discoverModels('http://gateway/v1', 'fixture-key', 4096, async url =>
    url.endsWith('/models') ? Response.json({ data: [{ id: 'chat', mode: 'chat', max_output_tokens: 1024 }] })
      : Response.json({ error: { type: 'budget_exceeded' } }, { status: 429 }));
  assert.deepEqual(models, [{ id: 'chat', name: 'chat', maxTokens: 1024 }]);
});

test('boot admits quota denial but rejects invalid keys, throttling and missing chat access', async () => {
  const boot = response => initialModels('https://gateway.test/v1', 'test', 16384, async () => response);
  for (const status of [402, 429]) {
    const result = await boot(Response.json({error:{type:'budget_exceeded'}}, {status}));
    assert.deepEqual(result, []);
    const overlay = gatewayProfile(result, 'https://gateway.test/v1', 'preferred', {cacheMs: 1000});
    assert.equal(overlay.find(row => row.id === 'agent-default-model').disabled, true);
    assert.equal(overlay.find(row => row.insert).insert[0].config.preferred, 'preferred');
  }
  for (const status of [401, 403, 429, 503]) {
    await assert.rejects(boot(Response.json({error:{type:'rate_limit_exceeded'}}, {status})), /discovery failed/);
  }
  await assert.rejects(boot(Response.json({data:[]})), /No conversation models/);
  const models = await initialModels('https://gateway.test/v1', 'test', 16384, async url =>
    url.endsWith('/models') ? Response.json({data:[{id:'hidden'}]})
      : Response.json({error:{code:'insufficient_quota'}}, {status:429}));
  assert.deepEqual(models, []);
});
