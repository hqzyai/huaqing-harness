// Adapt the distribution packages to the dependency names shipped by this runtime.
import { readFileSync, realpathSync, readdirSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';

const modules='/opt/dsh/node_modules';
const installed='/opt/agentos-harness/.agentos/installed';
const appFile='/opt/dsh/package.json';
const app=JSON.parse(readFileSync(appFile,'utf8'));
for(const dir of readdirSync(installed)) {
  const pkg=join(installed,dir);
  const file=join(pkg,'package.json');
  if(!dir.startsWith('dsh-client-ui-')) continue;
  const manifest=JSON.parse(readFileSync(file,'utf8'));
  const {name}=manifest;
  if(name!=='@hqzyai/'+dir) throw Error('Unexpected UI package name');
  const peers=readdirSync(join(modules,'.pnpm')).filter(entry=>entry.startsWith('@deepseek-ai+'+dir+'@'));
  if(peers.length!==1) throw Error('Ambiguous host dependency: '+dir+' '+peers.length);
  const peer=realpathSync(join(modules,'.pnpm',peers[0],'node_modules','@deepseek-ai',dir));
  const old=JSON.parse(readFileSync(join(peer,'package.json'),'utf8'));
  if(old.version!==manifest.version) throw Error('Unexpected UI host version');
  const peerModules=dirname(dirname(peer));
  symlinkSync(peerModules,join(pkg,'node_modules'));
  const resolveDependency = dep => dep.startsWith('@hqzyai/') && !dep.startsWith(name)
    ? dep.replace('@hqzyai/','@deepseek-ai/') : dep;
  manifest.dsh.client.inject=manifest.dsh.client.inject.map(resolveDependency);
  manifest.agentos={replaces:dir.replace('dsh-client-','')};
  writeFileSync(file,JSON.stringify(manifest,null,2)+'\n');
  const client=join(pkg,'lib/client.js');
  writeFileSync(client,readFileSync(client,'utf8').replace(/@hqzyai\/[a-z-]+/g,resolveDependency));
  mkdirSync(dirname(join(modules,name)),{recursive:true});
  symlinkSync(pkg,join(modules,name));
  app.dependencies[name]=manifest.version;
}
writeFileSync(appFile,JSON.stringify(app,null,2)+'\n');
