import fs from 'node:fs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const [anchor,...extra]=fs.globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+dsh-sandbox-local@*/node_modules/@deepseek-ai/dsh-sandbox-local/package.json');
assert(anchor && !extra.length);
const req=createRequire(anchor);
const lib=req('@deepseek-ai/node-addon-system/landlock-run');
const bin=lib.launcherPath();
assert(bin.endsWith('/node-addon-system-linux-x64/bin/landlock-run'));
if(process.argv[2]==='path'){console.log(bin);process.exit(0)}
assert.equal(process.getuid(),1000);
const probe=lib.probe(bin);
assert.equal(probe,'full');
const {LocalSandboxProvider}=req('@deepseek-ai/dsh-sandbox-local');
const {Context}=req('@deepseek-ai/cordis');
const ctx=new Context();
const provider=new LocalSandboxProvider(ctx,{runnerCommand:[],runnerFailureSignatures:[],probeTimeoutMs:5000});
const parent=fs.mkdtempSync('/opt/data/harness/.check-');
const workspaceRoot='/opt/data/harness/workspace';
const work=fs.mkdtempSync(workspaceRoot+'/.check-');
try {
 const policy={mode:'workspace-write',workspaceRoot};
 const test=async (target,command)=>{
  const confined=await provider.confine(['/bin/bash','-c',command,'bash',target],policy);
  assert.equal(confined.argv[0],bin);
  const result=spawnSync(confined.argv[0],confined.argv.slice(1),{cwd:work,encoding:'utf8',timeout:6000});
  return result;
 };
 const list=await test(work,'ls -d "$1" && printf ok > "$1/probe"');
 assert.equal(list.status,0,list.stderr);
 assert.equal(fs.readFileSync(work+'/probe','utf8'),'ok');
 fs.writeFileSync(parent+'/probe','original');
 const deny=await test(parent,'printf blocked > "$1/probe"');
 assert.match(deny.stderr,/Permission denied/);
 assert.equal(fs.readFileSync(parent+'/probe','utf8'),'original');
 console.log(JSON.stringify({probe,ls:list.status,workspaceWrite:true,outsideDenied:true,uid:process.getuid()}));
} finally {
 fs.rmSync(work,{recursive:true});fs.rmSync(parent,{recursive:true});
}
