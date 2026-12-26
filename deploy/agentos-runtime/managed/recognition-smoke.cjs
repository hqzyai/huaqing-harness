/** Exercise the bundled or test-supplied recognition plugin and the image's authenticated relay, offline. */
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');

(async () => {
  const root = '/opt/agentos-harness/';
  const { manage } = await import(root + 'managed.mjs');
  const clean = process.argv[2] === 'clean';
  if (clean) {
    assert(!require('node:fs').existsSync(root + '.agentos'));
    require('node:child_process').execFileSync('tar', ['xzf', '/recognition.tgz', '-C', '/tmp']);
  }
  const plugin = clean ? '/tmp/package/' : root + '.agentos/installed/dsh-ai-recognition/';
  const { applyRecognition } = await import(plugin + 'src/host/host.mjs');
  const bytes = Buffer.from([0, 255, 13, 10, 98, 128]);
  const received = [];
  const chat = JSON.stringify({ model: 'fixture', stream: true, messages: [{ role: 'user', content: '你好' }] });
  const finish = Promise.withResolvers();
  const server = http.createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture');
    res.setHeader('content-type', 'application/json');
    if (req.url === '/model/info') {
      return res.end(JSON.stringify({ data: [{ model_name: 'ocr', model_info: { mode: 'ocr' } }] }));
    }
    assert.equal(req.method, 'POST');
    const body = Buffer.from(await new Response(req).arrayBuffer());
    if (req.url === '/v1/chat/completions') {
      assert.equal(req.headers['content-type'], 'application/json');
      assert.equal(body.toString(), chat);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-request-id': 'stream-test' });
      res.write('data: first\n\n');
      await finish.promise;
      return res.end('data: [DONE]\n\n');
    }
    const boundary = /^multipart\/form-data;\s*boundary="?([^"]+)"?$/i.exec(req.headers['content-type'])?.[1];
    assert(boundary && body.toString('latin1').startsWith('--' + boundary + '\r\n'));
    assert(body.toString('latin1').trimEnd().endsWith('--' + boundary + '--'));
    const form = await new Response(body, { headers: req.headers }).formData();
    const file = form.get('file');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
    received.push([req.url, form.get('model'), file.type, file.name]);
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
    for (const file of [wav.file_path, 'fixture.png', 'fixture.pdf']) require('node:fs').writeFileSync(file, bytes, { flag: 'wx' });
    const asr = tools.get('agentos_asr');
    assert.equal(await asr.execute(wav, exec), '语音验收');
    assert.equal(await tools.get('agentos_ocr').execute({ file_path: 'fixture.png' }, exec), 'page');
    assert.equal(await tools.get('agentos_ocr').execute({ file_path: 'fixture.pdf' }, exec), 'page');
    await assert.rejects(asr.execute({ ...wav, model: 'limited' }, exec), /HTTP 429/);
    const post = (path, headers) => fetch(env.OPENAI_BASE_URL + path, { method: 'POST', headers });
    const auth = { authorization: 'Bearer ' + env.OPENAI_API_KEY };
    assert.notEqual(env.OPENAI_API_KEY, 'fixture');
    const response = await fetch(env.OPENAI_BASE_URL + '/chat/completions', {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: chat,
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-request-id'), 'stream-test');
    const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let output = '';
    while (!output.includes('\n\n')) {
      const chunk = await stream.read();
      assert(!chunk.done);
      output += chunk.value;
    }
    assert.equal(output, 'data: first\n\n');
    finish.resolve();
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      output += chunk.value;
    }
    assert.equal(output, 'data: first\n\ndata: [DONE]\n\n');
    console.log('PASS authenticated chat request bytes and live SSE before upstream EOF');
    assert.equal((await post('/audio/transcriptions', {})).status, 401);
    assert.equal((await post('/audio/transcriptions', auth)).status, 415);
    assert.equal((await post('/audio/transcriptions', { ...auth, 'content-type': 'multipart/form-data' })).status, 415);
    assert.equal((await post('/audio/transcriptions?extra=1', auth)).status, 404);
    assert.equal((await post('/audio/speech', auth)).status, 404);
    assert.deepEqual(received, [
      ['/v1/audio/transcriptions', 'asr', 'audio/wav', 'input.wav'],
      ['/v1/ocr', 'ocr', 'image/png', 'input.png'],
      ['/v1/ocr', 'ocr', 'application/pdf', 'input.pdf'],
      ['/v1/audio/transcriptions', 'limited', 'audio/wav', 'input.wav'],
    ]);
    console.log('PASS', clean ? 'fixture' : 'installed', 'ASR and PNG/PDF OCR via managed relay, multipart boundary, names, bytes, text, 429 and route guards');
  } finally {
    finish.resolve();
    relay.close();
    server.close();
    server.closeAllConnections();
  }
})();
