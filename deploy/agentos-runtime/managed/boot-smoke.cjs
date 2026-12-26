/** Run only inside the managed image with an empty tmpfs at /opt/data and --network none. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync, spawnSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { createServer } = require('node:http');
const { createHash } = require('node:crypto');
const root = 'http://127.0.0.1:9119/';
const sha = value => createHash('sha256').update(value).digest('hex');
const home = '/opt/data/harness';
const skill = 'central-test';
const { archive, target } = JSON.parse(process.env.ROLLOUT_FIXTURE);
delete process.env.ROLLOUT_FIXTURE;
const asset = Buffer.from(archive, 'base64');
const identity = { org_id:'org', instance_id:'test', profile_id:'test-profile', volume:'test-volume', runtime:'dsh' };
const assetRoot = '/opt/data/.agents';
assert.equal(target.sha256, sha(asset));

async function command(action, options = {}) {
  const request = { action, identity, key: skill, expires_at: Date.now()/1000 + 90, ...options };
  const sealed = execFileSync('openssl', ['cms','-encrypt','-binary','-outform','DER','-aes-128-cbc',
    '/run/agentos-config/skill-request.pem'], {input: JSON.stringify(request)});
  const { stdout } = await require('node:util').promisify(require('node:child_process').execFile)(
    'python3', ['-IB', '/opt/agentos-harness/skill_install.py', 'command', sealed.toString('base64')]);
  return JSON.parse(stdout);
}

async function prepare() {
  const current = await command('inspect');
  return command('prepare', {
    operation_id: crypto.randomUUID().replaceAll('-', ''), deadline: Date.now()/1000 + 90,
    expected: current.evidence, active: current.active, target, confirm_delete: current.state !== 'missing',
  });
}

const workspace = home + '/workspace/.agentos';
const pluginDir = workspace + '/plugins/fixture-kit';
const model = { started: Promise.withResolvers(), release: Promise.withResolvers() };
const tool = { started: Promise.withResolvers(), release: Promise.withResolvers() };

async function verifySkills(sessionId) {
  const { skills } = await rpc('skills/list', { request: { sessionId } });
  const dir = assetRoot + '/skills/' + skill;
  for (const [name, location] of [
    [skill, dir], ['local-test', workspace + '/skills/local-test'],
    ['plugin-test', pluginDir + '/skills/plugin-test'], ['dsh-pdf-reader', workspace + '/skills/dsh-pdf-reader'],
  ]) {
    assert.deepEqual(skills.filter(s => s.name === name).map(s => s.path), [location + '/SKILL.md'], name);
  }
  assert.equal(skills.find(s => s.name === skill).description, 'Synthetic central skill');
  const proof = await command('receipt');
  assert.equal(proof.active, true);
  assert.equal(proof.version, target.version);
  assert.equal(proof.path, dir + '/SKILL.md');
  const read = file => execFileSync('cat', [dir + '/' + file], {uid:1000, gid:1000});
  assert.match(read('SKILL.md').toString(), /Rollout fixture\./);
  assert.equal(read('references/guide.txt').toString(), '分发附件\n');
  assert.deepEqual(read('assets/icon.bin'), Buffer.from(Array.from({length:256}, (_, i) => i)));
  for (const path of ['/opt/data/.agent', home+'/.agentos/releases','/run/agentos-assets/current']) {
    assert(!fs.existsSync(path), path);
  }
  console.log('PASS BFF single Skill 1.2.3, body, attachments, receipt, default, employee and plugin skills', dir);
}

function control(path) {
  return new Promise((resolve, reject) => {
    const request = require('node:http').request({
      socketPath: '/run/agentos-config/harness.sock', method: 'POST', path, signal: AbortSignal.timeout(5000),
    }, async response => {
      const body = await new Response(response).json();
      assert.equal(response.statusCode, 200);
      resolve(body.ok);
    });
    request.on('error', reject);
    request.end();
  });
}

async function drains(sessionId, url) {
  const [modulePath] = fs.globSync('/opt/dsh/node_modules/.pnpm/ws@*/node_modules/ws');
  const WebSocket = require(modulePath);
  const pages = ['', '?client=web'].map(query => new WebSocket('ws://127.0.0.1:9119/api/remote.mux' + query));
  async function ping() {
    for (const page of pages) {
      const reply = once(page, 'pong', {signal: AbortSignal.timeout(5000)});
      page.ping('alive');
      assert.equal((await reply)[0].toString(), 'alive');
    }
  }
  const drain = () => spawnSync('python3', ['-I', '/opt/agentos-assets.py', 'drain'], {timeout: 6000}).status;
  async function resume() {
    assert.equal((await fetch(root)).status, 503);
    execFileSync('python3', ['-I', '/opt/agentos-assets.py', 'resume']);
    await ping();
  }
  try {
    await Promise.all(pages.map(page => once(page, 'open', {signal: AbortSignal.timeout(5000)})));
    await ping();
    assert.equal(await control('/drain'), false);
    for (let i = 0; i < 3; i++) {
      assert.equal(drain(), 0);
      await resume();
    }
    const cancelled = await prepare();
    assert(cancelled.ticket);
    assert((await command('release', {ticket:cancelled.ticket})).released);
    await ping();
    console.log('PASS ordinary drain protected, 2 idle pages x 3 asset drains, 503 and resume with pong');
    await rpc('session/prompt', {request: {requestId:crypto.randomUUID(), sessionId, mode:'queue',
      content: [{type:'text', text:'rollout-busy-probe'}]}});
    for (const [name, gate] of [['model', model], ['knowledge tool', tool]]) {
      const timeout = AbortSignal.timeout(20000);
      await Promise.race([gate.started.promise, once(timeout, 'abort').then(() => assert.fail('No ' + name))]);
      assert.equal(drain(), 3);
      assert.equal((await prepare()).wait_reason, 'dsh_busy');
      await ping();
      gate.release.resolve();
      console.log('PASS busy', name, 'rejected asset drain and preserved both connections');
    }
    assert.equal((await rpc('session/wait', {request: {sessionId, timeoutMs:30000}})).reason, 'idle');
    const {records} = await rpc('session/events', {request:{address:{kind:'session',sessionId}}});
    assert.match(JSON.stringify(records.findLast(r => r.event.type === 'assistant/message')), /knowledge-confirmed/);
    for (let i = 0; ; i++) {
      const status = drain();
      if (status === 0) break;
      assert.equal(status, 3);
      assert(i < 40, 'Still busy after turn/end');
      await wait(100);
    }
    await resume();
    assert.equal(await control('/drain'), false);
    const {ticket} = await prepare();
    assert(ticket);
    const applied = await command('apply-asset', {ticket, target, url});
    assert.deepEqual(applied.receipt.ticket, ticket);
    await ping();
    await verifySkills(sessionId);
    console.log('PASS drain retry after turn/end without closing either page');
  } finally {
    model.release.resolve();
    tool.release.resolve();
    for (const page of pages) page.terminate();
  }
}

async function locks() {
  const [file] = fs.globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+dsh-atomic-write@*/node_modules/@deepseek-ai/dsh-atomic-write/lib/index.js');
  const { withFileLock } = await import(file);
  process.env.DSH_HOME = home;
  const path = home + '/.credentials.yaml';
  const lock = path + '.lock';
  const blocked = () => assert.rejects(withFileLock(path, async () => assert.fail(), {waitMs:0}), {code:'FILE_LOCK_TIMEOUT'});
  const pid = process.pid + '\n';
  const acquire = () => withFileLock(path, async () => {
    assert.match(fs.readFileSync(lock,'utf8'), /^\d+ [\da-f-]{36} \d+\n$/);
    await blocked();
  });
  fs.writeFileSync(lock, pid);
  await blocked();
  assert.equal(fs.readFileSync(lock,'utf8'), pid);
  fs.utimesSync(lock, 1, 1);
  await acquire();
  fs.writeFileSync(lock, process.pid + ' 00000000-0000-0000-0000-000000000000 1\n');
  await acquire();
  fs.writeFileSync(lock, 'invalid');
  await blocked();
  fs.unlinkSync(lock);
  const tid = fs.readdirSync('/proc/self/task').find(id => Number(id) !== process.pid);
  assert(tid);
  fs.writeFileSync(lock, tid + '\n');
  await acquire();
  assert(!fs.existsSync(lock));
  await withFileLock(home + '/other', async () => assert.equal(fs.readFileSync(home+'/other.lock','utf8'), pid));
  console.log('PASS credential lock reuse, live owners, contention and unrelated locks');
}

let denied = true;
let calls = 0;
let asked = false;
const server = createServer(async (req,res) => {
  const json = (data,status=200) => res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if (req.url === '/asset') return res.end(asset);
  const url = new URL(req.url, root);
  if (url.pathname === '/api/v1/knowledge-bases') {
    assert.equal(req.method, 'GET');
    assert.equal(url.searchParams.get('resource_urls'), 'public');
    assert.equal(req.headers['x-api-key'], 'test-kb');
    tool.started.resolve();
    await tool.release.promise;
    return json({success:true, data:[{id:'kb1', name:'knowledge-marker'}]});
  }
  if (req.headers.authorization !== 'Bearer synthetic') return json({},401);
  if (req.url === '/v1/chat/completions') calls++;
  if (denied) return json({error:{type:'budget_exceeded'}},429);
  if (req.url === '/v1/models') return json({data:[{id:'chat-test',mode:'chat'}]});
  if (req.url === '/model/info') return json({data:[]});
  if (req.url !== '/v1/chat/completions') return json({},404);
  const request = await new Response(req).json();
  const messages = JSON.stringify(request.messages);
  const probe = messages.includes('rollout-busy-probe') && request.tools?.length;
  const call = probe && !asked;
  if (call) {
    asked = true;
    model.started.resolve();
    await model.release.promise;
  }
  res.writeHead(200,{'content-type':'text/event-stream'});
  const chunk = (delta,finish_reason) => res.write('data: '+JSON.stringify({
    id:'chatcmpl-test', model:'chat-test', object:'chat.completion.chunk', created:1,
    choices:[{index:0,delta,finish_reason}],
  })+'\n\n');
  if (call) {
    const name = request.tools.find(t => t.function.name.endsWith('_list_knowledge_bases'))?.function.name;
    assert(name);
    chunk({role:'assistant',tool_calls:[{index:0,id:'kb_probe',type:'function',function:{name,arguments:'{}'}}]},null);
    chunk({},'tool_calls');
  } else {
    chunk({role:'assistant',content:messages.includes('knowledge-marker') ? 'knowledge-confirmed' : 'recovered'},null);
    chunk({},'stop');
  }
  res.end('data: [DONE]\n\n');
});
async function rpc(method,args={}) {
  const r=await fetch(root+'api/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method,payload:{args}}),signal:AbortSignal.timeout(45000)});
  const v=await r.json();
  if(!v.result?.ok) throw Error(method+' '+v.result?.error?.code+' '+v.result?.error?.message);
  return v.result.value;
}
async function run() {
  assert(!fs.existsSync(home));
  fs.mkdirSync(home);
  await locks();
  const local = workspace + '/skills/local-test';
  fs.mkdirSync(pluginDir + '/skills/plugin-test', {recursive:true});
  fs.writeFileSync(pluginDir + '/plugin.json', '{}');
  fs.writeFileSync(pluginDir + '/skills/plugin-test/SKILL.md', '---\nname: plugin-test\ndescription: Plugin skill\n---\n\nPlugin.\n');
  fs.mkdirSync(local,{recursive:true});
  fs.writeFileSync(local+'/SKILL.md','---\nname: local-test\ndescription: Synthetic local skill\n---\n\nFixture.\n');
  for (const dir of [home,home+'/workspace',home+'/workspace/.agentos',workspace+'/skills',local,workspace+'/plugins']) {
    fs.chownSync(dir,1000,1000);
  }
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const child=spawn(process.execPath,['/opt/agentos-harness/start.mjs'],{env:{
    ...process.env, OPENAI_API_KEY:'synthetic', OPENAI_BASE_URL:base+'/v1',
    AGENTOS_AGENT_INSTANCE_ID:'test', AGENT_PROFILE_ID:'test-profile', AGENTOS_SKILL_IDENTITY:JSON.stringify(identity),
    KNOWLEDGE_BASE_URL:base, KNOWLEDGE_API_KEY:'test-kb',
    AGENTOS_HARNESS_PUBLIC_URL:root+'api/agent-instances/test/web/',
  },stdio:['ignore','inherit','inherit']});
  const exit=once(child,'exit');
  try{
    for(let i=0;i<240;i++){
      assert.equal(child.exitCode,null);
      if(await fetch('http://127.0.0.1:8642/health').then(r=>r.ok,()=>false))break;
      await wait(250);
    }
    const page=await fetch(root);assert.equal(page.status,200);assert.match(await page.text(),/Huaqing Harness/);
    assert.equal(page.headers.get('set-cookie'), null);
    const unauth = await fetch('http://127.0.0.1:3080/api/session/list', {
      method:'POST', headers:{'content-type':'application/json'}, body:'{}', redirect:'manual',
    });
    assert([401,403].includes(unauth.status), 'missing internal auth rejection: '+unauth.status);
    console.log('PASS loopback cookie exchange, direct unauthorized request rejected');
    const plugins=await rpc('pluginManager/listPlugins');
    assert(plugins.some(p=>p.entryId==='include:dsh-knowledge'&&p.fiberPhase==='active'));
    assert(!plugins.some(p=>p.fiberPhase==='failed'));
    console.log('PASS Web HTTP 200 and knowledge plugin active');
    const {sessionId}=await rpc('session/create',{request:{agentPreset:'standard'}});
    async function prompt(text) {
      await rpc('session/prompt',{request:{requestId:crypto.randomUUID(),sessionId,mode:'queue',content:[{type:'text',text}]}});
      const result=await rpc('session/wait',{request:{sessionId,timeoutMs:30000}});
      assert.equal(result.reason,'idle');
      const {records}=await rpc('session/events',{request:{address:{kind:'session',sessionId}}});
      return {end:records.findLast(r=>r.event.type==='turn/end').event.data.reason,answer:JSON.stringify(records.findLast(r=>r.event.type==='assistant/message')?.event.data)};
    }
    const blocked=await rpc('models/catalog',{force:true});
    assert.deepEqual(blocked.groups,[]);
    assert.match(blocked.failures[0].message,/额度/);
    assert.equal((await prompt('blocked')).end.error.code,'QUOTA');
    assert.equal(calls,0);
    denied=false;
    const restored=await rpc('models/catalog',{force:true});
    assert.equal(restored.default.model,'chat-test');
    assert.equal(restored.groups[0].models[0].id,'chat-test');
    assert.match((await prompt('retry')).answer,/recovered/);
    console.log('PASS quota boot, blocked inference and same-session recovery');
    await drains(sessionId, base+'/asset');
  } finally {
    if(child.exitCode===null)child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),5000);
    try {await exit} finally {clearTimeout(timer)}
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.closeAllConnections();server.close()});
