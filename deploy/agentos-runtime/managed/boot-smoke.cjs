/** Run only inside the managed image with an empty tmpfs at /opt/data and --network none. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { createServer } = require('node:http');
const { createHash } = require('node:crypto');
const root = 'http://127.0.0.1:9119/';
const sha = value => createHash('sha256').update(value).digest('hex');
const home = '/opt/data/harness';
const skill = 'central-test';
const asset = execFileSync('python3', ['-IBc', `
import sys, zipfile, io
b = io.BytesIO()
with zipfile.ZipFile(b,'w') as z:
    z.writestr('SKILL.md', '---\\nname: central-test\\ndescription: Synthetic central skill\\n---\\n\\nFixture.\\n')
sys.stdout.buffer.write(b.getvalue())
`]);
function snapshot(base) {
  const entry = {enabled:true, key:skill, kind:'skill', sha256:sha(asset), size:asset.length};
  const data = {entries:[entry], instance_id:'test', profile_id:'test-profile', runtime:'dsh'};
  return JSON.stringify({...data, generation:sha(JSON.stringify(data)), downloads:{[sha(asset)]:base+'/asset'}});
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
const server = createServer((req,res) => {
  const json = (data,status=200) => res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if (req.url === '/asset') return res.end(asset);
  if (req.headers.authorization !== 'Bearer synthetic') return json({},401);
  if (req.url === '/v1/chat/completions') calls++;
  if (denied) return json({error:{type:'budget_exceeded'}},429);
  if (req.url === '/v1/models') return json({data:[{id:'chat-test',mode:'chat'}]});
  if (req.url === '/model/info') return json({data:[]});
  if (req.url !== '/v1/chat/completions') return json({},404);
  req.resume();
  res.writeHead(200,{'content-type':'text/event-stream'});
  const chunk = (delta,finish_reason) => res.write('data: '+JSON.stringify({
    id:'chatcmpl-test', model:'chat-test', object:'chat.completion.chunk', created:1,
    choices:[{index:0,delta,finish_reason}],
  })+'\n\n');
  chunk({role:'assistant',content:'recovered'},null);
  chunk({},'stop');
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
  const local = home + '/workspace/.agentos/skills/local-test';
  fs.mkdirSync(local,{recursive:true});
  fs.writeFileSync(local+'/SKILL.md','---\nname: local-test\ndescription: Synthetic local skill\n---\n\nFixture.\n');
  for (const dir of [home,home+'/workspace',home+'/workspace/.agentos',home+'/workspace/.agentos/skills',local]) {
    fs.chownSync(dir,1000,1000);
  }
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const child=spawn(process.execPath,['/opt/agentos-harness/start.mjs'],{env:{
    ...process.env, OPENAI_API_KEY:'synthetic', OPENAI_BASE_URL:base+'/v1',
    AGENTOS_AGENT_INSTANCE_ID:'test', AGENT_PROFILE_ID:'test-profile', AGENTOS_ASSET_SNAPSHOT:snapshot(base),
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
    const names=(await rpc('skills/list',{request:{sessionId}})).skills.map(s=>s.name);
    for (const name of [skill,'local-test','dsh-pdf-reader']) assert(names.includes(name), name);
    assert(fs.existsSync('/run/agentos-assets/receipt.json'));
    console.log('PASS central, local and bundled skills');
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
  } finally {
    if(child.exitCode===null)child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),5000);
    try {await exit} finally {clearTimeout(timer)}
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.closeAllConnections();server.close()});
