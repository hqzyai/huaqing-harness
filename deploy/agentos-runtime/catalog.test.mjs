import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelCatalog, discoverModels } from './catalog.mjs';
import { gatewayProfile } from './profile.mjs';

test('logical models use the smallest known deployment limit and exclude unscoped models', () => {
  const models = modelCatalog({ data: [{ id: 'dashscope', max_input_tokens: 128000 }] }, { data: [
    { model_name: 'dashscope', model_info: { max_output_tokens: 32768, max_input_tokens: 128000 } },
    { model_name: 'dashscope', model_info: { max_output_tokens: 16384, max_input_tokens: 64000 } },
    { model_name: 'private', model_info: { max_output_tokens: 100 } },
  ] });
  assert.deepEqual(models, [{ id: 'dashscope', name: 'dashscope', maxTokens: 16384, contextWindow: 64000 }]);
});

test('listing limits are honored and unknown outputs use a bounded fallback', () => {
  assert.deepEqual(modelCatalog({ data: [null, { id: 'known', max_output_tokens: 32768 },
    { id: 'unknown' }, { id: 'unknown' }] }, undefined), [
    { id: 'known', name: 'known', maxTokens: 32768 },
    { id: 'unknown', name: 'unknown', maxTokens: 4096 },
  ]);
  assert.equal(modelCatalog({ data: [{ id: 'x' }] }, undefined, 2048)[0].maxTokens, 2048);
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
      return url.endsWith('/models') ? { ok: true, json: async () => ({ data: [{ id: 'scoped' }] }) }
        : { ok: false, status: 403 };
    });
    assert.deepEqual(calls, ['http://gateway/v1/models', 'http://gateway/model/info']);
    const profile = gatewayProfile(models, 'http://gateway/v1');
    assert.doesNotMatch(JSON.stringify(profile), /fixture-key/);
    assert.deepEqual(profile.find(row => row.id === 'ui-settings-models').config, { credentialOnboarding: false });
    assert.equal(profile.find(row => row.id === 'llm-pi-ai').config.providers.agentos.models[0].maxTokens, 4096);
  } finally { console.warn = original; }
});

 test('AgentOS hides DeepSeek account and upload settings while keeping default plugin offers', () => {
  const profile = gatewayProfile([{ id: 'model', maxTokens: 4096 }], 'http://gateway/v1');
  for (const id of ['ui-settings-account', 'ui-account-notifications', 'ui-settings-session-log', 'session-log-deepseek']) {
    assert.equal(profile.find(row => row.id === id).disabled, true);
  }
  assert.equal(profile.some(row => row.id === 'plugin-manager'), false);
 });
