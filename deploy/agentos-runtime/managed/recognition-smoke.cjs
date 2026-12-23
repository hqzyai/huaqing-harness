/** Exercise the installed recognition plugin and the image's authenticated relay, offline. */
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');

(async () => {
  const root = '/opt/agentos-harness/';
  const { manage } = await import(root + 'managed.mjs');
  const { applyRecognition } = await import(root + '.agentos/installed/dsh-ai-recognition/src/host/host.mjs');
  const bytes = Buffer.from([0, 255, 13, 10, 98, 128]);
  const received = [];
  const server = http.createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture');
    res.setHeader('content-type', 'application/json');
    if (req.url === '/model/info') {
      return res.end(JSON.stringify({ data: [{ model_name: 'ocr', model_info: { mode: 'ocr' } }] }));
    }
    assert.equal(req.method, 'POST');
    const form = await new Response(req, { headers: req.headers }).formData();
    const file = form.get('file');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
    received.push([req.url, form.get('model'), file.type]);
    if (form.get('model') === 'limited') return res.writeHead(429).end();
    res.end(JSON.stringify(req.url === '/v1/ocr' ? { pages: [{ markdown: 'page' }] } : { text: '语音验收' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const env = {
    AGENTOS_AGENT_INSTANCE_ID: 'fixture',
    OPENAI_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1',
    OPENAI_API_KEY: 'fixture',
  };
  const relay = await manage(env, assert.fail, '/tmp/recognition/control.sock');
  try {
    Object.assign(process.env, env);
    const tools = new Map();
    const ctx = {
      effect: fn => fn(),
      inject() {}, // No OCR slash command in this tool-only fixture.
      tools: { register: tool => tools.set(tool.name, tool) },
      fs: {
        resolve: async path => path,
        stat: async () => ({ type: 'file' }),
        readBytes: async path => require('node:fs/promises').readFile(path),
      },
    };
    const unset = { get: () => '' };
    for (const kind of ['asr', 'ocr']) applyRecognition(kind, ctx, { baseUrl: unset, model: unset });
    const exec = { signal: AbortSignal.timeout(10000) };
    const wav = { file_path: 'fixture.wav' };
    for (const file of [wav.file_path, 'fixture.png']) require('node:fs').writeFileSync(file, bytes, { flag: 'wx' });
    const asr = tools.get('agentos_asr');
    assert.equal(await asr.execute(wav, exec), '语音验收');
    assert.equal(await tools.get('agentos_ocr').execute({ file_path: 'fixture.png' }, exec), 'page');
    await assert.rejects(asr.execute({ ...wav, model: 'limited' }, exec), /HTTP 429/);
    const post = (path, headers) => fetch(env.OPENAI_BASE_URL + path, { method: 'POST', headers });
    const auth = { authorization: 'Bearer ' + env.OPENAI_API_KEY };
    assert.equal((await post('/audio/transcriptions', {})).status, 401);
    assert.equal((await post('/audio/transcriptions', auth)).status, 415);
    assert.equal((await post('/audio/transcriptions', { ...auth, 'content-type': 'multipart/form-data' })).status, 415);
    assert.equal((await post('/audio/transcriptions?extra=1', auth)).status, 404);
    assert.equal((await post('/audio/speech', auth)).status, 404);
    assert.deepEqual(received, [
      ['/v1/audio/transcriptions', 'asr', 'audio/wav'],
      ['/v1/ocr', 'ocr', 'image/png'],
      ['/v1/audio/transcriptions', 'limited', 'audio/wav'],
    ]);
    console.log('PASS installed ASR and native OCR via managed relay, multipart bytes, text, 429 and route guards');
  } finally {
    relay.close();
    server.close();
    server.closeAllConnections();
  }
})();
