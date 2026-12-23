// Executed by the unprivileged Web child after its private data volume is mounted.
import { createHash } from 'node:crypto';
import { copyFileSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

// A new account has no user preferences yet. Never overwrite its instructions.
if (process.env.DSH_HOME) {
  const rule = [
    '# 默认回复语言',
    '默认使用简体中文回复。英文提问、代码或英文上下文本身不代表用户要求英文输出。',
    'Respond in Simplified Chinese (zh-CN) for every reply, including progress and final answers, even if the question is written in English. Only change the output language on explicit request or for a translation. Preserve technical names, paths and code.',
    '',
  ].join('\n');
  try { writeFileSync(join(process.env.DSH_HOME, 'AGENTS.md'), rule, { flag: 'wx', mode: 0o600 }); }
  catch (err) { if (err.code !== 'EEXIST') throw err; }
}


const image = join(import.meta.dirname, '.agentos');
// Use the image's right-pane preview for the original managed archive without rewriting the volume.
function matchesBundle(item, filename, path) {
  const data = readFileSync(path);
  if (data.equals(readFileSync(join(image, 'plugins', item, filename)))) return true;
  return item === 'dsh-client-ui-artifacts' &&
    filename === 'hqzyai-dsh-client-ui-artifacts-0.2.3-alpha.4.tgz' &&
    createHash('sha256').update(data).digest('hex') ===
      '57b662bb284a338dc537739f1540bed252ae0aa34f80393259c349dc84e53ca0';
}
const directory = path => {
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw Error('Expected a managed directory: ' + path);
  return path;
};
const names = path => readdirSync(path).filter(name => !name.startsWith('.') && name !== 'node_modules').sort();
function initialize(source, dest) {
  for (const file of names(source)) {
    const from = join(source, file), to = join(dest, file);
    if (lstatSync(from).isDirectory()) {
      if (dest === plugins && existsSync(to) && names(directory(to)).length) continue;
      initialize(from, directory(to));
    }
    else {
      try { copyFileSync(from, to, constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
  }
}
const managed = directory(join(process.cwd(), '.agentos'));
const plugins = directory(join(managed, 'plugins'));
const skills = directory(join(managed, 'skills'));
initialize(join(image, 'skills'), skills);
initialize(join(image, 'plugins'), plugins);
if (process.env.AGENTOS_AGENT_INSTANCE_ID && process.env.AGENTOS_HARNESS_PUBLIC_URL) await load();

// Apply the image default once per Web profile. A later user opt-out survives restarts.
async function seedSessionSearch(boot, resolvePackage) {
  const dir = directory(join(directory(join(process.env.DSH_HOME, 'profiles')), 'web'));
  const file = join(dir, 'package.json');
  const marker = join(dir, '.agentos-session-search-v1');
  const bundle = '@deepseek-ai/dsh-experimental-session-search';
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw Error('Expected a regular Web profile manifest');
  const first = !existing || !existsSync(marker);
  if (!existing) {
    const { PROFILE_TEMPLATES } = await resolvePackage('@deepseek-ai/dsh-official-bundles');
    boot.initProfile(dir, PROFILE_TEMPLATES.web.bundles);
  }
  const manifest = boot.readProfileManifest('dsh', dir);
  const bundles = manifest.dsh?.profile?.bundles;
  if (!Array.isArray(bundles)) throw Error('Expected Web profile bundles');
  const { writeFileAtomic } = await resolvePackage('@deepseek-ai/dsh-atomic-write');
  // Older managed volumes may already have the search marker and a user opt-out.
  const legacy = bundles.indexOf('@deepseek-ai/dsh-web-app');
  const web = '@hqzyai/dsh-web-app';
  if (legacy !== -1) {
    if (bundles.includes(web)) bundles.splice(legacy, 1);
    else bundles[legacy] = web;
  }
  const enableSearch = first && !bundles.includes(bundle);
  if (enableSearch) bundles.push(bundle);
  if (legacy !== -1 || enableSearch) {
    await writeFileAtomic(file, JSON.stringify(manifest, null, 2) + '\n', { mode: existing ? existing.mode & 0o777 : 0o600 });
  }
  if (first) await writeFileAtomic(marker, bundle + '\n', { mode: 0o600 });
}

async function load() {
  const { resolve: locate } = createRequire('/opt/dsh/package.json');
  const resolvePackage = name => import(pathToFileURL(locate(name)).href);
  const boot = await resolvePackage('@deepseek-ai/dsh-app-boot');
  const { assertBundlePlatform, evaluatePluginCompatibility, bundlePatchPaths } = boot;
  await seedSessionSearch(boot, resolvePackage);
  const patchIndex = process.argv.indexOf('--patch');
  if (patchIndex < 0) throw Error('Missing Web profile patch');
  const temp = dirname(process.argv[patchIndex+1]);
  const profile = JSON.parse(readFileSync(process.argv[patchIndex+1], 'utf8'));
  const skillDirs = new Set();
  for (const row of profile) {
    if (row.id !== 'skill-filesystem' || row.config?.providerName !== 'agentos-managed') continue;
    for (const dir of row.config.customSkillDirs) skillDirs.add(dir);
  }
  skillDirs.add(skills);
  const entries = [], rows = [], patches = [], seen = new Set();
  const json = file => JSON.parse(readFileSync(file, 'utf8'));
  const register = (key, name, config) => {
    if (seen.has(key)) throw Error('Duplicate managed plugin: ' + key);
    seen.add(key);
    entries.push({ id: 'managed-' + key, name, config });
  };
  function local(root, relative) {
    const file = realpathSync(resolve(root, relative));
    if (!file.startsWith(root + sep)) throw Error('Plugin entry outside installation: ' + root);
    return file;
  }
  const mcp = (name, server) => {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw Error('Invalid MCP server name');
    if (JSON.stringify(server).includes('<your-')) throw Error('MCP credentials not configured: ' + name);
    const config = server.url ? { transport:'streamable-http', url:server.url, headers:server.headers ?? {} }
      : { transport:'stdio', command:server.command, args:server.args ?? [], env:server.env ?? {} };
    register('mcp-' + name, '@deepseek-ai/dsh-mcp-client', { ...config, serverName:name, failOnStartupError:true });
  };
  function install(root, key, builtin=false) {
    const file = join(root, 'package.json');
    const pkg = existsSync(file) ? json(file) : {};
    if (evaluatePluginCompatibility(pkg, {}) !== undefined) throw Error('Incompatible DSH plugin: ' + key);
    const bundle = pkg.dsh?.bundle;
    const skillDir = join(root, 'skills');
    if (bundle) {
      if (builtin && key === 'dsh-knowledge') {
        const profile = join(process.env.DSH_HOME, 'profiles/web/package.json');
        const selected = existsSync(profile) ? json(profile).dsh?.profile?.bundles ?? [] : [];
        if (selected.includes(pkg.name)) return;
        if (selected.includes('@wxg-prc-cpg/dsh-weknora')) {
          if (!process.env.KNOWLEDGE_API_KEY && !process.env.WEKNORA_API_KEY) return;
          rows.push({ id: 'weknora', disabled: true });
        }
      }
      assertBundlePlatform(bundle.platforms, process.platform);
      for (const path of bundlePatchPaths(root,bundle)) patches.push(local(root,path));
      return;
    }
    if (existsSync(skillDir)) skillDirs.add(local(root, 'skills'));
    if (existsSync(join(root,'cordis.patch.yml'))) {
      patches.push(local(root,'cordis.patch.yml'));
      return;
    }
    if (pkg.dsh?.client) {
      if (!/^(@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name)) throw Error('Invalid UI package name');
      if (!builtin) {
        let parent=process.env.DSH_HOME;
        for (const folder of ['profiles','web','node_modules',...pkg.name.split('/').slice(0,-1)]) parent=directory(join(parent,folder));
        const link=join(parent,pkg.name.split('/').at(-1));
        const existing=lstatSync(link,{throwIfNoEntry:false});
        if (!existing) symlinkSync(root,link);
        else if (existing.isSymbolicLink() && /^\/tmp\/agentos-harness-[a-zA-Z0-9]+\/unpacked-[a-zA-Z0-9_.-]+$/.test(readlinkSync(link))) {
          const next=link+'.'+crypto.randomUUID();
          symlinkSync(root,next);
          renameSync(next,link);
        }
        if (realpathSync(link)!==root) throw Error('Conflicting profile dependency: '+pkg.name);
      }
      register(key, pkg.name);
      return;
    }
    const manifest = join(root,'plugin.json');
    if (existsSync(manifest)) {
      const info=json(manifest);
      const ext=info.extensions?.['com.hqzyai.agentos'] ?? info;
      for (const [name,server] of Object.entries(ext.mcpServers ?? {})) mcp(name,server);
      if (ext.mcpServers || existsSync(skillDir)) return;
    }
    const exported = pkg.exports?.['.'] ?? pkg.exports;
    const entry = pkg.main ?? (typeof exported==='string'?exported:exported?.import ?? exported?.default) ?? ['index.mjs','index.js'].find(name=>existsSync(join(root,name)));
    if (entry) register(key,pathToFileURL(local(root,entry)).href);
    else if (!existsSync(skillDir)) throw Error('Missing plugin entry: ' + key);
  }
  function archive(file,key) {
    const dest = join(temp,'unpacked-' + key);
    execFileSync('/usr/bin/python3',['-I','-B',join(import.meta.dirname,'extract.py'),file,dest],{stdio:['ignore','ignore','inherit']});
    install(dest,key);
  }
  for (const item of names(plugins)) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(item)) throw Error('Invalid plugin folder name');
    const dir=join(plugins,item);
    const type=lstatSync(dir);
    if (type.isSymbolicLink()) throw Error('Unexpected plugin symlink: '+item);
    if (type.isFile()) {
      if (item.endsWith('.mjs') || item.endsWith('.js')) register(item,pathToFileURL(dir).href);
      else if (/\.(tgz|zip)$/.test(item)) archive(dir,item);
      continue;
    }
    if (!type.isDirectory()) continue;
    const bundled = join(image,'installed',item);
    const files=names(dir).filter(file=>!/^README(?:\.md)?$|^LICENSE(?:\.txt)?$/i.test(file));
    if (files.some(file=>['package.json','cordis.patch.yml','plugin.json','index.mjs','index.js'].includes(file))) {
      install(dir,item);
    } else if (files.length===1 && existsSync(join(image,"plugins",item,files[0])) && matchesBundle(item, files[0], local(dir,files[0]))) {
      // Keep the distribution archives on disk but load these UIs once from the compiled Web profile.
      if (!['dsh-client-ui-agentos-employee-shell', 'dsh-client-ui-agentos-inbox', 'dsh-client-ui-artifacts'].includes(item)) {
        install(bundled,item,true);
      }
    } else {
      const archives=files.filter(file=>/\.(tgz|zip)$/.test(file));
      if (archives.length===1) archive(local(dir,archives[0]),item);
      else if (archives.length>1) throw Error('Multiple versions of ' + item);
      else if (files.length) install(dir,item);
    }
  }
  rows.push({id:'skill-filesystem',disabled:false,config:{providerName:'agentos-managed',includeDefaultRoots:false,customSkillDirs:[...skillDirs],watch:true}});
  entries.push({id:'agentos-drop-install',name:'@agentos/dsh-drop-install'});
  rows.push({insert:entries});
  const file = join(temp,'managed-assets.json');
  writeFileSync(file,JSON.stringify(rows),{mode:0o600,flag:'wx'});
  process.argv.splice(patchIndex+2,0,...[file,...patches].flatMap(path=>['--patch',path]));
}
