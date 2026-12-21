import fs from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
function patch(path, anchor, replacement) {
  const src=fs.readFileSync(path,'utf8');
  if(src.split(anchor).length!==2) throw Error('Incompatible entry point '+path);
  fs.writeFileSync(path,src.replace(anchor,()=>replacement));
}
const modules='/opt/dsh/node_modules';
const yaml=fs.globSync(modules+'/.pnpm/js-yaml@*/node_modules/js-yaml');
if(yaml.length!==1) throw Error('Expected one js-yaml');
fs.mkdirSync('node_modules');
fs.symlinkSync(yaml[0],'node_modules/js-yaml');
const pkg=JSON.parse(fs.readFileSync('package.json'));
const app='/opt/dsh/package.json';
const manifest=JSON.parse(fs.readFileSync(app));
fs.mkdirSync(join(modules,'@agentos'),{recursive:true});
fs.symlinkSync(process.cwd(),join(modules,pkg.name));
manifest.dependencies[pkg.name]=pkg.version;
fs.writeFileSync(app,JSON.stringify(manifest,null,2)+'\n');
createRequire(app).resolve(pkg.name+'/client');
const insert='if (entries.length) rows.push({insert:entries});';
patch('../seed-plugins.mjs',insert,"entries.push({id:'agentos-drop-install',name:'@agentos/dsh-drop-install'});\n  "+insert);
const accept='if (managed && !managed.accept(response)) return response.writeHead(503).end();';
patch('../start.mjs',accept,accept+'\n  if (handleDrop(request,response)) return;');
const proxy='const proxy = http.createServer((request, response) => {';
patch('../start.mjs',proxy,"import { createHandler } from './drop/handler.mjs';\nconst handleDrop=createHandler({workspace,uid,gid,authority});\n"+proxy);
const cli = 'const args = [process.env.AGENTOS_HARNESS_CLI';
patch('../start.mjs',cli,"const args = ['--import','/opt/agentos-harness/seed-plugins.mjs',process.env.AGENTOS_HARNESS_CLI");
