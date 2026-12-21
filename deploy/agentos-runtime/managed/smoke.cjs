/** Run via stdin in a disposable, network-disabled, tmpfs-backed runtime. */
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const extra = process.argv[2] === 'current';
const home = '/opt/data/harness',
  root = home + '/workspace/.agentos';
const url = 'http://127.0.0.1:9119/api/';
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      data:
        req.url === '/v1/models'
          ? [{ id: 'smoke', max_output_tokens: 8192 }]
          : [{ model_name: 'smoke', model_info: { mode: 'chat' } }],
    }),
  );
});
async function rpc(method, args = {}) {
  const res = await fetch(url + method, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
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
    signal: AbortSignal.timeout(10000),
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
async function launch(second) {
  const env = {
    ...process.env,
    OPENAI_API_KEY: 'local-fixture',
    OPENAI_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1',
    AGENTOS_AGENT_INSTANCE_ID: 'smoke',
    AGENTOS_HARNESS_PUBLIC_URL: 'http://127.0.0.1:9119/api/agent-instances/smoke/web/',
  };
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
    assert(active('agentos-drop-install') && active('agentos-reply-language'));
    for (const id of ['hqzyai-ai-observability', 'agentos_ocr', 'agentos_asr']) assert.equal(active(id), extra, id);
    for (const name of ['agentos-inbox', 'agentos-employee-shell', 'artifacts'])
      assert(inv.some((p) => p.moduleName === '@hqzyai/dsh-client-ui-' + name && p.fiberPhase === 'active'));
    assert.equal(fs.readdirSync(root + '/plugins').length, (extra ? 6 : 4) + Number(second));
    assert(fs.readFileSync(home + '/AGENTS.md', 'utf8').includes('默认使用简体中文'));
    cp.execFileSync('sha256sum', ['-c', '/opt/agentos-harness/.agentos/SHA256SUMS'], {
      cwd: root,
      uid: 1000,
      gid: 1000,
    });
    const { sessionId } = await rpc('session/create', { request: { agentPreset: 'standard' } });
    const has = async (name) =>
      (await rpc('skills/list', { request: { sessionId } })).skills.some((s) => s.name === name);
    assert(await has('dsh-pdf-reader'));
    if (!second) {
      cp.execFileSync(process.execPath, ['/opt/agentos-harness/drop/sandbox.mjs'], {
        uid: 1000,
        gid: 1000,
        stdio: 'inherit',
      });
      assert.equal((await send('preview', 'SKILL.md', 'invalid')).error, 'INVALID');
      await install('SKILL.md', '---\nname: sample-check\ndescription: Example\n---\nExample.\n');
      await install('sample.mjs', 'export function apply() {}\n');
    } else assert(active('managed-sample'));
    await waitFor(() => has('sample-check'));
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
