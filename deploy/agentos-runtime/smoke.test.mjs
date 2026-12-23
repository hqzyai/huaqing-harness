import { employeeProfileRows, gatewayProfile, sessionRegistrationRows } from './profile.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chown, mkdtemp, readFile, realpath, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

function answerInference(body, res, conversationPrompts) {
  // The separate title request has its own language instruction and no tools.
  if (body.tools?.length) {
    const system = body.messages.filter(message => message.role === 'system');
    conversationPrompts.push(JSON.stringify(system.map(message => message.content)));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const chunk of [
    { choices: [{ index: 0, delta: { role: 'assistant', content: 'HARNESS_OK' }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } },
  ]) res.write(`data: ${JSON.stringify({ id: 'chatcmpl-smoke', object: 'chat.completion.chunk', created: 1, model: body.model, ...chunk })}\n\n`);
  res.end('data: [DONE]\n\n');
}

function assertLanguage(conversationPrompts) {
  assert.ok(conversationPrompts.length >= 1, 'Missing conversation request');
  for (const prompt of conversationPrompts) {
    assert.equal(prompt.split(
      '默认使用简体中文与用户交流，包括进度说明、解释和最终回复。即使系统提示、工具结果、历史回复或用户消息包含英文，也遵循这一默认规则。用户明确指定其他语言或要求翻译时，按要求输出。保留代码、命令、路径、标识符和专有名词的原文。',
    ).length, 2, 'Each conversation request must include the managed language rule once');
  }
}

const start = fileURLToPath(new URL('./start.mjs', import.meta.url));
const cli = process.env.AGENTOS_HARNESS_CLI;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('gateway catalog rejection stops before a runtime can become ready', async () => {
  const server = http.createServer((req, res) => res.writeHead(401).end());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const child = spawn(process.execPath, [start], {
      env: { ...process.env, OPENAI_API_KEY: 'smoke-key', OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1` },
    });
    let output = '';
    child.stderr.on('data', data => { output += data; });
    const [code] = await once(child, 'exit');
    assert.notEqual(code, 0);
    assert.match(output, /model discovery failed \(401\)/);
    assert.doesNotMatch(output, /smoke-key/);
  } finally { server.close(); }
});

test('only an employee Runtime passes its workspace and publication cap to the child process', async t => {
  const gateway = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: req.url === '/v1/models'
      ? [{ id: 'agentos-smoke-model' }]
      : [{ model_name: 'agentos-smoke-model', model_info: { mode: 'chat' } }] }));
  });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  t.after(() => gateway.close());
  for (const employee of [false, true]) {
    await t.test(employee ? 'employee' : 'standalone', async t => {
      const home = await mkdtemp(path.join(tmpdir(), 'agentos-harness-present-'));
      t.after(() => rm(home, { recursive: true, force: true }));
      const statePath = path.join(home, 'child.json');
      const fakeCli = path.join(home, 'cli.mjs');
      await writeFile(fakeCli, `
        import { readFile, writeFile } from 'node:fs/promises';
        const patch = process.argv[process.argv.indexOf('--patch') + 1];
        await writeFile(${JSON.stringify(statePath)}, JSON.stringify({
          rows: JSON.parse(await readFile(patch, 'utf8')),
          cwd: process.cwd(),
          snapshot: process.env.AGENTOS_HARNESS_PRESENT_SNAPSHOT,
        }));
      `);
      const child = spawn(process.execPath, [start], { stdio: 'ignore', env: {
        ...process.env,
        DSH_HOME: home, AGENTOS_HARNESS_CLI: fakeCli,
        OPENAI_API_KEY: 'smoke-key', OPENAI_BASE_URL: `http://127.0.0.1:${gateway.address().port}/v1`,
        AGENTOS_AGENT_INSTANCE_ID: employee ? 'smoke-instance' : '',
        AGENTOS_HARNESS_PUBLIC_URL: employee ? 'http://127.0.0.1:9119/api/agent-instances/smoke-instance/web/' : '',
        AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES: '2048',
        AGENTOS_HARNESS_PRESENT_SNAPSHOT: '{"directory":"/untrusted","maxTotalBytes":42}',
      } });
      await once(child, 'exit');
      const childState = JSON.parse(await readFile(statePath, 'utf8'));
      assert.equal(childState.rows.find(row => row.id === 'ui-artifacts')?.disabled, employee ? false : undefined);
      assert.equal(childState.rows.find(row => row.id === 'ui-agentos-inbox')?.disabled, employee ? false : undefined);
      assert.equal(childState.rows.some(row => row.insert?.some(plugin => plugin.id === 'agentos-reply-language')), employee);
      const workspace = await realpath(path.join(home, 'workspace'));
      assert.equal(await realpath(childState.cwd), workspace);
      if (employee) {
        const snapshot = JSON.parse(childState.snapshot);
        assert.equal(await realpath(snapshot.directory), workspace);
        assert.equal(snapshot.maxTotalBytes, 2048);
      } else {
        assert.equal(childState.snapshot, '');
      }
    });
  }
});

test('production employee CLI exposes authenticated Web, sealed artifacts and retained notices', { skip: !cli, timeout: 60000 }, async t => {
  const home = await mkdtemp(path.join(tmpdir(), 'agentos-harness-smoke-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const taskId = 'runtime-smoke-missing-target';
  const taskTitle = 'Inspect the retired conversation';
  const targetSessionId = 'runtime-smoke-retired-conversation';
  const schedulePath = path.join(home, 'storages', 'schedule.json');
  const scheduledAt = new Date(Date.now() - 60000).toISOString();
  await mkdir(path.dirname(schedulePath), { mode: 0o700 });
  await writeFile(schedulePath, JSON.stringify({
    unit: { name: 'schedule', version: 3 }, global: null, tables: { tasks: {
      [taskId]: {
        record: { id: taskId, kind: 'after', title: taskTitle, prompt: taskTitle, afterSeconds: 1, scheduledAt },
        status: 'active', target: { kind: 'session', sessionId: targetSessionId },
        involvedSessionIds: [targetSessionId],
        deliveryHistory: { records: [], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
      },
    } },
  }), { flag: 'wx', mode: 0o600 });
  if (process.getuid() === 0) {
    await chown(path.dirname(schedulePath), 1000, 1000);
    await chown(schedulePath, 1000, 1000);
  }
  const credentialsPath = path.join(home, '.credentials.yaml');
  await writeFile(credentialsPath, 'version: 1\nrefs:\n  OPENAI_API_KEY: prior-local-value\n', { mode: 0o600 });
  if (process.getuid() === 0) await chown(credentialsPath, 1000, 1000);
  let offered = ['agentos-smoke-model'];
  let unavailable = false;
  let overBudget = false;
  let listingQueries = 0;
  const conversationPrompts = [];
  const gateway = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') listingQueries++;
    if (overBudget) {
      req.resume();
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { type: 'budget_exceeded', code: '429',
        message: 'Budget has been exceeded! Key=smoke-key Current cost: 40, Max budget: 40' } }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      const parts = [];
      for await (const part of req) parts.push(part);
      answerInference(JSON.parse(Buffer.concat(parts).toString()), res, conversationPrompts);
      return;
    }
    assert.ok(['/v1/models', '/model/info'].includes(req.url));
    assert.equal(req.headers.authorization, 'Bearer smoke-key');
    if (req.url === '/v1/models' && unavailable) {
      res.writeHead(503).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: req.url === '/v1/models' ? offered.map(id => ({ id, max_output_tokens: 32768 }))
      : [
        { model_name: 'agentos-smoke-model', model_info: { mode: 'chat' } },
        { model_name: 'draw', model_info: { mode: 'image_generation' } },
        { model_name: 'clip', model_info: { mode: 'video_generation' } },
        { model_name: 'listen', model_info: { mode: 'audio_transcription' } },
        { model_name: 'ocr', model_info: { mode: 'chat', supports_vision: true } },
      ] }));
  });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const child = spawn(process.execPath, [start], { env: {
    ...process.env, AGENTOS_HARNESS_CLI: cli, DSH_HOME: home, AGENTOS_HARNESS_MODEL_CACHE_MS: '60000',
    AGENTOS_AGENT_INSTANCE_ID: 'smoke-instance',
    AGENTOS_HARNESS_PUBLIC_URL: 'http://127.0.0.1:9119/api/agent-instances/smoke-instance/web/',
    OPENAI_API_KEY: 'smoke-key', OPENAI_BASE_URL: `http://127.0.0.1:${gateway.address().port}/v1`,
  } });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 200; attempt++) {
      if (child.exitCode !== null) throw new Error(`Runtime exited: ${output}`);
      try {
        const response = await fetch('http://127.0.0.1:8642/health');
        if (response.ok && (await response.json()).runtime === 'harness') { ready = true; break; }
      } catch (error) { if (error.name !== 'TypeError') throw error; }
      await delay(100);
    }
    assert.ok(ready, `Runtime did not become ready: ${output}`);
    const page = await fetch('http://127.0.0.1:9119/');
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('set-cookie'), null);
    const html = await page.text();
    assert.match(html, /Huaqing Harness/);
    assert.doesNotMatch(html, /smoke-key|[?&]token=/);
    const socket = new WebSocket('ws://127.0.0.1:9119/api/remote.mux');
    try {
      await Promise.race([once(socket, 'open'), delay(5000).then(() => { throw new Error('WebSocket did not open'); })]);
    } finally { socket.close(); }
    const profile = await readFile(path.join(home, 'profiles/web/package.json'), 'utf8');
    assert.match(profile, /web/);
    async function rpc(method, args) {
      const result = await fetch('http://127.0.0.1:9119/api/' + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: method, method, payload: { args } }),
      });
      assert.equal(result.status, 200);
      const envelope = await result.json();
      if (!envelope.result.ok) throw new Error(JSON.stringify(envelope.result));
      return envelope.result.value;
    }
    async function listedModels(force = false) {
      const value = await rpc('models/catalog', force ? { force } : {});
      return value.groups.find(group => group.id === 'agentos')?.models.map(model => model.id) ?? [];
    }
    const credentials = await rpc('credentials/describe', { refs: ['OPENAI_API_KEY'] });
    assert.deepEqual(credentials, { OPENAI_API_KEY: { configured: true, source: 'env', writable: false } });
    await assert.rejects(rpc('credentials/set', { ref: 'OPENAI_API_KEY', value: 'different-local-value' }), /credential\/rejected/);
    await assert.rejects(rpc('credentials/unset', { ref: 'OPENAI_API_KEY' }), /credential\/rejected/);
    assert.match(await readFile(credentialsPath, 'utf8'), /OPENAI_API_KEY: prior-local-value/);
    assert.deepEqual(await rpc('artifacts/list', { request: {} }), { items: [] });
    assert.deepEqual(await rpc('artifacts/list', { request: { query: 'contract-smoke' } }), { items: [] });
    const request = { limit: 20 };
    let items = [];
    for (let attempt = 0; attempt < 100 && items.length === 0; attempt++) {
      ({ items } = await rpc('employeeInbox/list', { request }));
      if (items.length === 0) await delay(100);
    }
    assert.equal(items.length, 1, 'the employee inbox must retain the timer’s refusal');
    const [notice] = items;
    const history = await rpc('schedule/runHistory', { request: { id: taskId, limit: 20 } });
    assert.equal(history.records.length, 1);
    const [run] = history.records;
    assert.equal(run.kind, 'target-missing');
    assert.equal(run.trigger, 'scheduled');
    assert.deepEqual(notice, {
      kind: 'schedule-refusal', id: { kind: 'schedule-refusal', taskId, refusalId: run.id },
      title: taskTitle, occurredAt: Date.parse(run.attemptedAt), trigger: 'scheduled',
    });
    assert.equal(JSON.parse(await readFile(schedulePath, 'utf8')).unit.version, 4);
    assert.equal(await rpc('employeeInbox/unreadCount', {}), 1);
    const { readAt } = await rpc('employeeInbox/markRead', { id: notice.id });
    assert.ok(Number.isSafeInteger(readAt));
    assert.equal(await rpc('employeeInbox/unreadCount', {}), 0);
    const bulkRead = await rpc('employeeInbox/markAllRead', {});
    assert.ok(Number.isSafeInteger(bulkRead.readAt));
    assert.deepEqual(await rpc('employeeInbox/list', { request }), { items: [{ ...notice, readAt }] });
    const { presets } = await rpc('agentPresets/list', {});
    for (const agentPreset of ['standard', 'ptc']) {
      const preset = presets.find(item => item.id === agentPreset);
      assert.ok(preset, `Missing employee preset ${agentPreset}`);
      assert.equal(preset.broken, undefined);
      const { content } = await rpc('agentPresets/read', { agentPreset });
      assert.match(content, /snapshot: !!js .*AGENTOS_HARNESS_PRESENT_SNAPSHOT/);
    }
    assert.deepEqual(await listedModels(), ['agentos-smoke-model']);
    const { sessionId } = await rpc('session/create', { request: {} });
    const assigned = { provider: 'agentos', model: 'agentos-smoke-model' };
    await assert.rejects(rpc('session/selectModel', { request: { sessionId, provider: 'agentos', model: 'unassigned' } }),
      /session\/model-unavailable/);
    assert.deepEqual(await rpc('session/selectModel', { request: { sessionId, ...assigned } }), { selected: assigned });
    async function prompt(text) {
      await rpc('session/prompt', { request: {
        requestId: crypto.randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text }],
      } });
      const { reason } = await rpc('session/wait', { request: { sessionId, timeoutMs: 10000 } });
      assert.equal(reason, 'idle');
      const { records } = await rpc('session/events', { request: { address: { kind: 'session', sessionId } } });
      return records.findLast(row => row.event.type === 'turn/end').event.data.reason;
    }
    assert.equal((await prompt('解释一下 HTTP 缓存。')).kind, 'completed');
    assertLanguage(conversationPrompts);
    offered = ['agentos-smoke-model', 'ocr'];
    assert.deepEqual(await listedModels(), ['agentos-smoke-model']);
    assert.equal(listingQueries, 1);
    assert.deepEqual(await listedModels(true), ['agentos-smoke-model', 'ocr']);
    assert.equal(listingQueries, 2);
    overBudget = true;
    const failure = await prompt('再举一个例子。');
    assert.equal(failure.kind, 'error');
    assert.equal(failure.error.code, 'QUOTA');
    assert.deepEqual(await listedModels(true), ['agentos-smoke-model', 'ocr']);
    assert.deepEqual(await rpc('session/selectModel', { request: { sessionId, ...assigned } }), { selected: assigned });
    overBudget = false;
    offered = ['agentos-smoke-model'];
    assert.deepEqual(await listedModels(), ['agentos-smoke-model']);
    assert.equal(listingQueries, 4);
    assert.equal((await prompt('现在继续。')).kind, 'completed');
    unavailable = true;
    await assert.rejects(listedModels(true), /catalog-refresh/);
    assert.deepEqual(await listedModels(), ['agentos-smoke-model']);
    unavailable = false;
    offered = [];
    assert.deepEqual(await listedModels(true), []);
    await assert.rejects(rpc('session/selectModel', { request: { sessionId, ...assigned } }), /session\/model-unavailable/);
    offered = ['ocr', 'draw', 'clip', 'listen', 'unclassified'];
    assert.deepEqual(await listedModels(true), ['ocr']);
    assert.doesNotMatch(output, /[?&]token=|smoke-key/);
    const direct = await fetch('http://127.0.0.1:3080/');
    assert.equal(direct.status, 401);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), delay(5000).then(() => child.kill('SIGKILL'))]);
    gateway.close();
  }
});

test('production profile sends inference and registers its session with AgentOS', { skip: !cli, timeout: 60000 }, async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'agentos-harness-inference-'));
  const workspace = path.join(home, 'workspace');
  await mkdir(workspace);
  await writeFile(path.join(home, '.credentials.yaml'), 'version: 1\nrefs:\n  OPENAI_API_KEY: prior-local-value\n', { mode: 0o600 });
  const conversationPrompts = [];
  const sessionEvents = [];
  const gateway = http.createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts).toString());
    if (req.url === '/internal/runtime/events') {
      assert.equal(req.headers['x-agentos-internal-token'], 'smoke-instance-token');
      sessionEvents.push(body);
      res.writeHead(sessionEvents.length === 1 ? 503 : 204).end();
      return;
    }
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer smoke-key');
    assert.equal(body.model, 'agentos-smoke-model');
    assert.ok(body.max_tokens > 0 && body.max_tokens <= 32768, `Output budget exceeded: ${body.max_tokens}`);
    answerInference(body, res, conversationPrompts);
  });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const base = `http://127.0.0.1:${gateway.address().port}/v1`;
  const patch = path.join(home, 'profile.json');
  const env = {
    ...process.env, DSH_HOME: home, HOME: workspace, OPENAI_API_KEY: 'smoke-key',
    DSH_OBSERVE_RUNTIME_EVENT_URL: new URL('/internal/runtime/events', base).href,
    DSH_OBSERVE_RUNTIME_EVENT_HEADERS: JSON.stringify({ 'X-AgentOS-Internal-Token': 'smoke-instance-token' }),
  };
  const rows = gatewayProfile([{ id: 'agentos-smoke-model', name: 'agentos-smoke-model', maxTokens: 32768 }], base)
    .filter(row => !['ui-settings-models', 'ui-model-selection', 'ui-workspace'].includes(row.id));
  const managed = employeeProfileRows({
    AGENTOS_AGENT_INSTANCE_ID: 'smoke',
    AGENTOS_HARNESS_PUBLIC_URL: 'http://127.0.0.1:9119/api/agent-instances/smoke/web/',
  });
  rows.push(...managed.filter(row => row.insert), ...sessionRegistrationRows(env));
  await writeFile(patch, JSON.stringify(rows));
  const child = spawn(process.execPath, [cli, '--profile', 'headless', '--patch', patch, '--approval-policy', 'never', 'Reply HARNESS_OK. Do not call tools.'], {
    cwd: workspace, env,
  });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  try {
    const [code] = await once(child, 'exit');
    assert.equal(code, 0, output);
    assertLanguage(conversationPrompts);
    assert.match(output, /HARNESS_OK/);
    assert.doesNotMatch(output, /smoke-key|smoke-instance-token/);
    assert.ok(sessionEvents.length >= 2, output);
    const firstEvent = sessionEvents[0];
    assert.equal(firstEvent.source, 'harness');
    assert.match(firstEvent.session_id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u);
    assert.ok(sessionEvents.slice(1).some(event => JSON.stringify(event) === JSON.stringify(firstEvent)));
    const title = sessionEvents.find(event => event.event_type === 'session_title');
    assert.ok(title?.session_title && Number.isSafeInteger(title.title_revision));
  } finally {
    child.kill('SIGTERM');
    gateway.close();
    await rm(home, { recursive: true, force: true });
  }
});
