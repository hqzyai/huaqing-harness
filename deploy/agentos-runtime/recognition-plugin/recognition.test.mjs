import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { registerRecognition } from './recognition.mjs';

test('OCR routes matching model modes and rejects workspace escapes before a request', async t => {
  const root = await mkdtemp(join(tmpdir(), 'agentos-ocr-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'sample.png'), 'test bytes');
  await symlink(tmpdir(), join(root, 'outside'));
  const tools = new Map();
  const requested = [];
  registerRecognition({
    effect: register => register(),
    tools: { register: tool => tools.set(tool.name, tool) },
    fs: {
      resolve: async path => path,
      stat: async () => ({ type: 'file' }),
      readBytes: async () => Buffer.from('test bytes'),
    },
  }, {
    only: 'ocr', workspace: root,
    resolveOptions: async () => ({
      base: 'https://gateway.example/v1', key: 'fixture-key', defaultModel: 'ocr', ocrMode: 'gateway',
    }),
    request: async (url, options) => {
      requested.push(new URL(url).pathname);
      assert.equal(options.headers.Authorization, 'Bearer fixture-key');
      assert.equal(options.redirect, 'error');
      if (url.endsWith('/model/info')) return Response.json({ data: [
        { model_name: 'ocr', model_info: { mode: 'chat' } },
        { model_name: 'native', model_info: { mode: 'ocr' } },
      ] });
      if (url.endsWith('/ocr')) {
        assert.equal(options.body.get('model'), 'native');
        assert.equal(await options.body.get('file').text(), 'test bytes');
        return Response.json({ pages: [{ markdown: 'Dedicated OCR' }] });
      }
      const body = JSON.parse(options.body);
      assert.match(body.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
      return Response.json({ choices: [{ message: { content: 'Chat OCR' } }] });
    },
  });
  const exec = { signal: new AbortController().signal };
  const tool = tools.get('agentos_ocr');
  await assert.rejects(tool.execute({ file_path: '../outside.png' }, exec), /workspace/);
  await assert.rejects(tool.execute({ file_path: 'outside' }, exec), /workspace/);
  assert.deepEqual(requested, []);
  assert.equal(await tool.execute({ file_path: 'sample.png' }, exec), 'Chat OCR');
  assert.equal(await tool.execute({ file_path: 'sample.png', model: 'native' }, exec), 'Dedicated OCR');
  assert.deepEqual(requested, ['/model/info', '/v1/chat/completions', '/model/info', '/v1/ocr']);
});
