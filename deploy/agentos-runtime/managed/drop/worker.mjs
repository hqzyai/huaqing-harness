/** Parse bytes as data under the employee uid. Commit only on a confirmed preview. */
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {load,JSON_SCHEMA} from 'js-yaml';
const [action,name]=process.argv.slice(2);
const invalid=()=>{throw new TypeError('invalid package')};
const isDir=path=>fs.lstatSync(path,{throwIfNoEntry:false})?.isDirectory();
const file=path=>fs.lstatSync(path,{throwIfNoEntry:false})?.isFile();
const text=path=>{
 if(!file(path)||fs.statSync(path).size>2**20)invalid();
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(path));
};
function skill(path){
 const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text(path));
 if(!front)invalid();
 const data=load(front[1],{schema:JSON_SCHEMA});
 if(typeof data?.name!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.name)||
   typeof data.description!=='string'||!data.description.trim())invalid();
 for(const key of ['disableModelInvocation','modelInvocable','userInvocable'])if(key in data)invalid();
 for(const key of ['disable-model-invocation','user-invocable'])if(key in data&&typeof data[key]!=='boolean')invalid();
 return data.name;
}
function plugin(root,defaultName){
 const pkgPath=join(root,'package.json');
 const manifest=join(root,'plugin.json');
 const pkg=file(pkgPath)?JSON.parse(text(pkgPath)):{};
 if(file(pkgPath)){
  const boot=createRequire('/opt/dsh/package.json')('@deepseek-ai/dsh-app-boot');
  if(boot.evaluatePluginCompatibility(pkg,{})!==undefined)invalid();
 }
 const info=file(manifest)?JSON.parse(text(manifest)):{};
 const ext=info.extensions?.['com.hqzyai.agentos']??info;
 const exported=pkg.exports?.['.']??pkg.exports;
 const entry=pkg.main??(typeof exported==='string'?exported:exported?.import??exported?.default)??['index.mjs','index.js'].find(n=>file(join(root,n)));
 if(pkg.dsh?.client||pkg.dsh?.bundle||file(join(root,'cordis.patch.yml'))){
  const ref=pkg.dsh?.client;
  if(ref&&(!/^(@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name)||!entry))invalid();
  if(pkg.dsh?.bundle){
   const boot=createRequire('/opt/dsh/package.json')('@deepseek-ai/dsh-app-boot');
   boot.assertBundlePlatform(pkg.dsh.bundle.platforms,process.platform);
   for(const path of boot.bundlePatchPaths(root,pkg.dsh.bundle)) if(!resolve(root,path).startsWith(root+'/')||!file(resolve(root,path)))invalid();
  }
  if(file(join(root,'cordis.patch.yml'))&&!text(join(root,'cordis.patch.yml')).trim())invalid();
 }else if(ext.mcpServers){
  if(!Object.keys(ext.mcpServers).length||Object.keys(ext.mcpServers).some(k=>!/^[-\w]+$/.test(k)))invalid();
  for(const v of Object.values(ext.mcpServers))if(!(v.url||v.command)||JSON.stringify(v).includes('<your-'))invalid();
 }else if(!entry&&!isDir(join(root,'skills')))invalid();
 if(entry){
  const main=resolve(root,entry);
  if(!main.startsWith(root+'/')||!file(main)||!/[.]m?js$/.test(main))invalid();
  if(!fs.statSync(main).size)invalid();
  if(spawnSync(process.execPath,['--check',main],{timeout:4000,stdio:'ignore'}).status!==0)invalid();
 }
 if(isDir(join(root,'skills'))){
  const paths=fs.globSync(['skills/*/SKILL.md','skills/*.md'],{cwd:root});
  if(!paths.length&&!entry&&!ext.mcpServers)invalid();
  for(const path of paths)skill(join(root,path));
 }
 const key=pkg.name??info.name??info.id??defaultName;
 if(typeof key!=='string')invalid();
 return key.replace(/^@([a-zA-Z0-9_.-]+)\//,'$1-');
}
import {createRequire} from 'node:module';
function run(...args){
 return spawnSync('/usr/bin/python3',['-I','-B',join(import.meta.dirname,'safe.py'),...args],{timeout:11000,stdio:'ignore'}).status;
}
function install(tmp){
 const data=fs.readFileSync(0);
 if(!data.length||data.length>32*1024*1024)invalid();
 let root=join(tmp,'content');
 fs.mkdirSync(root);
 const base=name.replace(/\.(?:zip|tgz|tar\.gz|m?js)$/i,'');
 if(/^skill\.md$/i.test(name)) fs.writeFileSync(join(root,'SKILL.md'),data);
 else if(/\.m?js$/i.test(name))fs.writeFileSync(join(root,'index.mjs'),data);
 else if(/\.(zip|tgz|tar\.gz)$/i.test(name)){
  const archive=join(tmp,/\.zip$/i.test(name)?'input.zip':'input.tgz');
  fs.writeFileSync(archive,data);
  if(run('extract',archive,root)!==0)invalid();
  const files=fs.readdirSync(root).filter(n=>!['__MACOSX','.DS_Store'].includes(n));
  if(files.length===1&&isDir(join(root,files[0]))&&files[0]!=='skills')root=join(root,files[0]);
 }else invalid();
 const asSkill=file(join(root,'SKILL.md'));
 const kind=asSkill?'skills':'plugins';
 const key=asSkill?skill(join(root,'SKILL.md')):plugin(root,base);
 if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,126}$/.test(key)||key==='node_modules')invalid();
 const dest=join('.agentos',kind);
 if(!isDir('.agentos')||!isDir(dest))invalid();
 if(fs.readdirSync(dest).some(n=>n.toLowerCase()===key.toLowerCase()||n.replace(/\.(md|tgz|zip|m?js)$/i,'').toLowerCase()===key.toLowerCase()))return {error:'EXISTS'};
 if(action==='install'){
  const status=run('commit',root,kind,key);
  if(status!==0)return {error:status===17?'EXISTS':'WRITE'};
 }else if(action!=='preview')invalid();
 return {kind,key,installed:action==='install'};
}
process.umask(0o077);
if(!isDir('.agentos')||fs.realpathSync('.agentos')!==resolve('.agentos'))invalid();
if(!process.getuid())throw Error('unprivileged worker required');
const tmp=fs.mkdtempSync(resolve('.agentos/.install-'));
try{console.log(JSON.stringify(install(tmp)))}catch(error){console.log(JSON.stringify({error:error.code==='ENOSPC'?'WRITE':'INVALID'}))}
finally{fs.rmSync(tmp,{force:true,recursive:true})}
