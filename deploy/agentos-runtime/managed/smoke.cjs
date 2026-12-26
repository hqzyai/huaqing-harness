/** Run via stdin in a disposable, network-disabled, tmpfs-backed runtime. */
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const legacy = process.argv[3];
const search = '@deepseek-ai/dsh-experimental-session-search';
const optedOut = process.argv[4] === 'opt-out';
const existing = optedOut || process.argv[4] === 'upgrade';
const artifactPath = 'plugins/dsh-client-ui-artifacts/hqzyai-dsh-client-ui-artifacts-0.2.3-alpha.4.tgz';
const legacyHash = '57b662bb284a338dc537739f1540bed252ae0aa34f80393259c349dc84e53ca0';
const clean = process.argv[2] === 'clean';
const knowledge = process.argv[2] === 'knowledge';
const extra = knowledge || process.argv[2] === 'current';
const home = '/opt/data/harness',
  root = home + '/workspace/.agentos';
const url = 'http://127.0.0.1:9119/api/';
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
let searchAdvertised = false;
let receivedImage = false;
let advertisedLimit;
const budgets = new Map();
function checkBudget(model, expected) {
  const actual = budgets.get(model);
  assert(actual, 'no chat request received for ' + model);
  assert.deepEqual(actual, expected === undefined ? {} : { max_tokens: expected }, model);
  budgets.delete(model);
  console.log('PASS gateway request', model, actual);
}
const knowledgeEnabled = knowledge && !optedOut;
let knowledgeAdvertised;
const fallbackRoute = 'renamed-chat-group';
const server = http.createServer(async (req, res) => {
  if (req.url === '/v1/chat/completions') {
    const parts = [];
    for await (const part of req) parts.push(part);
    const request = JSON.parse(Buffer.concat(parts).toString());
    if (request.tools?.some(tool => tool.function.name === 'session_search')) searchAdvertised = true;
    if (request.tools?.length) {
      budgets.set(request.model, Object.fromEntries(Object.entries(request).filter(([key]) =>
        ['max_tokens', 'max_completion_tokens', 'max_output_tokens'].includes(key))));
    }
    if (request.model === fallbackRoute && request.tools?.length) {
      knowledgeAdvertised = request.tools.some(tool => tool.function.name.endsWith('_list_knowledge_bases'));
    }
    if (request.model === 'dashscope' && request.messages.some(message => message.role === 'user'
      && Array.isArray(message.content) && message.content.some(part => part.type === 'image_url'
        && part.image_url.url === 'data:image/png;base64,' + image))) receivedImage = true;
    const truncated = request.model === fallbackRoute && request.tools?.length && advertisedLimit === 16384;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({
      id: 'smoke', model: request.model, object: 'chat.completion.chunk', created: 1,
      choices: [{ index: 0, delta: truncated ? { role: 'assistant', reasoning_content: 'Thinking' }
        : { role: 'assistant', content: 'OK' }, finish_reason: truncated ? 'length' : 'stop' }],
      usage: truncated ? { prompt_tokens: 115328, completion_tokens: 16384, total_tokens: 131712,
        completion_tokens_details: { reasoning_tokens: 16384 } } : undefined,
    }) + '\n\n');
    res.end('data: [DONE]\n\n');
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      data:
        req.url === '/v1/models'
          ? [{ id: 'dashscope', max_output_tokens: 8192 }, { id: fallbackRoute, mode: 'chat',
            max_input_tokens: 1000000, max_output_tokens: advertisedLimit }]
          : [{ model_name: 'dashscope', model_info: { mode: 'chat', supports_vision: null } }],
    }),
  );
});
async function rpc(method, args = {}) {
  const res = await fetch(url + method, {
    method: 'POST',
    signal: AbortSignal.timeout(clean ? 90000 : 10000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method, payload: { args } }),
  });
  const v = await res.json();
  assert(v.result?.ok, method);
  return v.result.value;
}
async function send(action, filename, body, ticket) {
  const headers = {
    'content-type': 'application/octet-stream',
    'x-agentos-install': '1',
    'x-agentos-filename': encodeURIComponent(filename),
  };
  if (ticket) headers['x-agentos-ticket'] = ticket;
  const res = await fetch(url + 'agentos-drop/' + action, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(clean ? 90000 : 10000),
  });
  return res.json();
}
async function install(name, body) {
  const preview = await send('preview', name, body);
  assert(preview.ticket, JSON.stringify(preview));
  const file = root + '/' + preview.kind + '/' + preview.key + '/' + (name === 'SKILL.md' ? 'SKILL.md' : 'index.mjs');
  assert(!fs.existsSync(file));
  assert((await send('install', name, null, preview.ticket)).installed);
  assert.equal(fs.readFileSync(file, 'utf8'), body);
  assert.equal((await send('install', name, null, preview.ticket)).error, 'EXPIRED');
  assert.equal((await send('preview', name, body)).error, 'EXISTS');
}
async function waitFor(fn) {
  for (let i = 0; i < 160; i++) {
    if (await fn()) return;
    await delay(250);
  }
  throw Error('readiness timeout');
}
// Load the image's browser upload service and impose a 25 MiB limit on each HTTP request.
async function checkUpload(sessionId) {
  const [bundle] = fs.globSync('/opt/dsh/node_modules/.pnpm/*+dsh-client-file-upload@*/node_modules/@hqzyai/dsh-client-file-upload/lib/client.js');
  let client;
  const loader = { load({ id, factory }) {
    assert.equal(id, '@hqzyai/dsh-client-file-upload');
    const plugin = factory(requireName => {
      assert.equal(requireName, '@deepseek-ai/cordis');
      return { Service: class {} };
    });
    plugin.apply({ plugin(Runtime) { client = new Runtime({}); } });
  } };
  require('node:vm').runInNewContext(fs.readFileSync(bundle, 'utf8'), {
    window: { __ModuleLoader__: loader }, URLSearchParams, Blob, crypto, AbortController, AbortSignal, Uint8Array,
  });
  const parts = [];
  client.post = async ({ path, body, headers, signal }) => {
    const endpoint = new URL(path, 'http://127.0.0.1:9119/');
    assert.equal(endpoint.origin, 'http://127.0.0.1:9119');
    if (body.size > 25 * 1024 ** 2) {
      console.log('Rejected oversized request', endpoint.pathname, body.size);
      return { status: 413, body: '' };
    }
    assert.equal(endpoint.pathname, '/api/session/uploadFileChunks');
    const result = await fetch(endpoint, { method: 'POST', headers, body, signal });
    const op = endpoint.searchParams.get('op');
    if (op === 'part') parts.push(body.size);
    console.log('upload', op, body.size, result.status);
    return { status: result.status, body: await result.text() };
  };
  const bytes = Buffer.alloc(25 * 1024 ** 2 + 1, 65);
  bytes.write('%PDF-1.7');
  const sha = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const name = '分片测试.pdf';
  const result = await client.upload(sessionId, new Blob([bytes]), name);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert(result.value.receiptId);
  assert.equal(result.value.file.attachmentId, 'sha256:' + sha);
  assert.equal(result.value.file.bytes, bytes.length);
  assert.equal(result.value.file.name, name);
  assert.deepEqual(parts.sort((a,b) => a-b), [1048577, 8388608, 8388608, 8388608]);
  console.log('PASS 25 MiB + 1 byte, 4 parts, receipt and SHA-256');
}

async function launch(second) {
  const env = {
    ...process.env,
    OPENAI_API_KEY: 'local-fixture',
    OPENAI_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1',
    AGENTOS_AGENT_INSTANCE_ID: 'smoke',
    AGENTOS_HARNESS_PUBLIC_URL: 'http://127.0.0.1:9119/api/agent-instances/smoke/web/',
  };
  if (knowledgeEnabled || clean) {
    env.KNOWLEDGE_API_KEY = 'local-knowledge';
    env.KNOWLEDGE_BASE_URL = 'http://127.0.0.1:' + server.address().port;
  }
  if (clean && second) env.AGENTOS_HARNESS_MAX_OUTPUT_TOKENS = '24576';
  const child = cp.spawn(process.execPath, ['/opt/agentos-harness/start.mjs'], {
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const exit = once(child, 'exit');
  try {
    await waitFor(async () => {
      assert.equal(child.exitCode, null);
      return fetch('http://127.0.0.1:8642/health', { signal: AbortSignal.timeout(2000) }).then(
        (r) => r.ok,
        () => false,
      );
    });
    const inv = await rpc('pluginManager/listPlugins');
    const matches = inv.filter(
      (p) =>
        p.entryId?.includes('agentos') ||
        p.moduleName?.startsWith('@hqzyai/') ||
        p.fiberPhase === 'failed' ||
        p.entryId?.includes('sample'),
    );
    console.log(matches.map((p) => [p.entryId, p.fiberPhase]));
    const active = (id) => inv.some((p) => p.entryId === 'include:' + id && p.fiberPhase === 'active');
    assert(!inv.some((p) => p.fiberPhase === 'failed'));
    const searchEnabled = !optedOut && !(existing && second);
    const selected = (await rpc('pluginManager/listBundles')).find(bundle => bundle.name === search);
    assert.equal(selected.enabled, searchEnabled);
    assert.equal(active('optional-session-query-sqlite'), searchEnabled);
    assert.equal(active('optional-tool-session-query'), searchEnabled);
    const profileManifest = JSON.parse(fs.readFileSync(home + '/profiles/web/package.json','utf8'));
    const list = profileManifest.dsh.profile.bundles;
    assert.equal(list.filter(item => item === search).length, Number(searchEnabled));
    assert.equal(list.filter(item => item === '@hqzyai/dsh-web-app').length, 1);
    assert(!list.includes('@deepseek-ai/dsh-web-app'));
    if (existing) {
      assert.equal(profileManifest.description, 'preserved');
      assert(list.includes('@deepseek-ai/dsh-client-ui-connectors'));
    }
    console.log('PASS Session Search', existing ? 'upgrade' : 'fresh', second ? 'restart' : 'boot', searchEnabled);
    if (knowledge) {
      assert(active('dsh-knowledge'));
      const requestId = crypto.randomUUID();
      const outcome = await rpc('pluginManager/installBundle', { spec: '', options: { requestId } });
      assert.equal(outcome.application, 'failed');
      assert.deepEqual(await rpc('pluginManager/waitForInstall', { requestId }), outcome);
      console.log('PASS settled install recovery');
    }
    assert.equal(active('agentos-drop-install'), !clean);
    assert(active('agentos-reply-language'));
    for (const id of ['hqzyai-ai-observability', 'agentos_ocr', 'agentos_asr']) assert.equal(active(id), extra, id);
    for (const name of ['agentos-inbox', 'agentos-employee-shell', 'artifacts'])
      assert.equal(inv.filter((p) => p.moduleName === '@hqzyai/dsh-client-ui-' + name && p.fiberPhase === 'active').length, 1, name);
    assert(fs.readFileSync(home + '/AGENTS.md', 'utf8').includes('默认使用简体中文'));
    if (clean) {
      assert.equal((await fetch('http://127.0.0.1:9119/')).status, 200);
      assert(Array.isArray((await rpc('artifacts/list', { request: { limit: 1 } })).items));
      await require('/npm-smoke.cjs')({ rpc, active, home, list, second, checkUpload, async prompt(sessionId) {
        let selectedModel;
        async function sendChat(model, text, expected, reason = 'completed') {
          await rpc('models/catalog', { force: true });
          if (model !== selectedModel) {
            await rpc('session/selectModel', { request: { sessionId, provider: 'agentos', model } });
            selectedModel = model;
          }
          await rpc('session/prompt', { request: {
            requestId: crypto.randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text }],
          } });
          assert.equal((await rpc('session/wait', { request: { sessionId, timeoutMs: 30000 } })).reason, 'idle');
          checkBudget(model, expected);
          const { records } = await rpc('session/events', { request: { address: { kind: 'session', sessionId } } });
          assert.equal(records.findLast(r => r.event.type === 'turn/end').event.data.reason.kind, reason);
          const response = records.findLast(r => r.event.type === 'assistant/message').event.data;
          if (reason === 'completed') {
            assert(response.message.content.some(block => block.type === 'text' && block.text === 'OK'));
          } else {
            assert.equal(response.usage.outputTokens, 16384);
            assert.equal(response.usage.reasoningTokens, 16384);
            assert.deepEqual(response.message.content.map(block => block.type), ['reasoning']);
          }
        }
        await sendChat(fallbackRoute, 'Reply OK.', second ? 24576 : undefined);
        assert.equal(knowledgeAdvertised, second);
        assert(searchAdvertised);
        if (!second) {
          advertisedLimit = 16384;
          await sendChat(fallbackRoute, 'Review the test document.', 16384, 'max-tokens');
          advertisedLimit = undefined;
          await sendChat(fallbackRoute, '继续', undefined);
          console.log('PASS reasoning exhaustion and same-session continuation with gateway defaults');
        }
        await sendChat('dashscope', 'Reply OK.', 8192);
        console.log('PASS Web, artifacts, chat and knowledge tools', knowledgeAdvertised);
      } });
      return;
    }
    assert.equal(fs.readdirSync(root + '/plugins').length, (extra ? 6 : 4) + Number(knowledge) + Number(second));
    const manifest = fs.readFileSync('/opt/agentos-harness/.agentos/SHA256SUMS', 'utf8');
    const expected = legacy ? manifest.replace(/^\w{64}  (.+)$/gm, (line, path) =>
      path === artifactPath ? legacyHash + '  ' + path : line) : manifest;
    if (legacy) {
      assert(expected.includes(legacyHash + '  ' + artifactPath));
      assert(Array.isArray((await rpc('artifacts/list', { request: { limit: 1 } })).items));
      assert(active('ui-artifacts'));
      console.log('PASS legacy artifact archive retained and managed preview active');
    }
    cp.execFileSync('sha256sum', ['-c', '-'], {
      input: expected,
      cwd: root,
      uid: 1000,
      gid: 1000,
    });
    const { sessionId } = await rpc('session/create', { request: { agentPreset: 'standard' } });
    if (extra && !second) await checkUpload(sessionId);
    const has = async (name) =>
      (await rpc('skills/list', { request: { sessionId } })).skills.some((s) => s.name === name);
    assert(await has('dsh-pdf-reader'));
    if (extra && !second) {
      await rpc('models/catalog', { force: true });
      await rpc('session/prompt', { request: {
        requestId: crypto.randomUUID(), sessionId, mode: 'queue',
        content: [{ type: 'image', mediaType: 'image/png', data: image }, { type: 'text', text: 'Describe the color.' }],
      } });
      await waitFor(() => receivedImage);
      console.log('PASS dashscope received the PNG after catalog refresh');
      const { sessionId: fresh } = await rpc('session/create', { request: { agentPreset: 'standard' } });
      await rpc('session/selectModel', { request: { sessionId: fresh, provider: 'agentos', model: fallbackRoute } });
      await rpc('session/prompt', { request: {
        requestId: crypto.randomUUID(), sessionId: fresh, mode: 'queue',
        content: [{ type: 'text', text: 'Reply OK.' }],
      } });
      const result = await rpc('session/wait', { request: { sessionId: fresh, timeoutMs: 30000 } });
      assert.equal(result.reason, 'idle');
      assert.equal(searchAdvertised, searchEnabled);
      checkBudget('dashscope', 8192);
      checkBudget(fallbackRoute, undefined);
      if (knowledge) {
        assert.equal(knowledgeAdvertised, knowledgeEnabled);
        console.log('PASS knowledge tools', existing ? 'upgrade' : 'fresh', knowledgeAdvertised);
      }
    }
    if (!second) {
      assert.equal((await send('preview', 'SKILL.md', 'invalid')).error, 'INVALID');
      await install('SKILL.md', '---\nname: sample-check\ndescription: Example\n---\nExample.\n');
      await install('sample.mjs', 'export function apply() {}\n');
    } else assert(active('managed-sample'));
    await waitFor(() => has('sample-check'));
    if (knowledge && !existing) await require('/npm-smoke.cjs').verifyManaged(rpc, active, second);
    if (existing && !optedOut && !second) {
      const change = await rpc('pluginManager/setBundleEnabled', {name:search, enabled:false});
      assert.notEqual(change.application, 'failed');
    }
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {
      await exit;
    } finally {
      clearTimeout(timer);
    }
  }
}
(async () => {
  assert(!fs.existsSync(home + '/workspace'), 'refusing an existing workspace');
  if (existing) {
    const dir = home + '/profiles/web';
    fs.mkdirSync(dir, {recursive:true});
    const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-client-ui-connectors'];
    fs.writeFileSync(dir+'/package.json', JSON.stringify({private:true, description:'preserved', dsh:{profile:{bundles}}}), {flag:'wx'});
    if (optedOut) fs.writeFileSync(dir+'/.agentos-session-search-v1',search+'\n');
    cp.execFileSync('chown', ['-R','1000:1000',home]);
  }
  if (legacy) {
    const data = fs.readFileSync(legacy);
    assert.equal(require('node:crypto').createHash('sha256').update(data).digest('hex'), legacyHash);
    const dest = root + '/' + artifactPath;
    fs.mkdirSync(require('node:path').dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data, { flag: 'wx' });
    cp.execFileSync('chown', ['-R', '1000:1000', home]);
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await launch(false);
    await launch(true);
    console.log('PASS', process.argv[2]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
})();
