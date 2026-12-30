// Web defaults run as the employee user and never scan legacy plugin folders.
import { appendFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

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

export const directory = path => {
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw Error('Expected a managed directory: ' + path);
  return path;
};

const { resolve: locate } = createRequire('/opt/dsh/package.json');
const resolvePackage = name => import(pathToFileURL(locate(name)).href);
export const boot = await resolvePackage('@deepseek-ai/dsh-app-boot');
if (process.env.AGENTOS_AGENT_INSTANCE_ID && process.env.AGENTOS_HARNESS_PUBLIC_URL) {
  await seedWebProfile();
}

// Publish the complete pnpm settings before the manifest marks the profile as initialized.
function seedWorkspace(dir, bundles) {
  const name = 'pnpm-workspace.yaml';
  const target = join(dir, name);
  const previous = lstatSync(target, { throwIfNoEntry: false });
  if (previous) {
    if (!previous.isFile()) throw Error('Expected a regular Web workspace file');
    return;
  }
  const store = resolve(process.env.DSH_HOME, 'workspace/.local/share/pnpm/store');
  let settings = '\nstoreDir: ' + JSON.stringify(store) + '\n';
  const registry = process.env.AGENTOS_HQZYAI_NPM_REGISTRY;
  if (registry) {
    const url = URL.parse(registry);
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        /[?#\s]/.test(registry) || registry.includes('${')) {
      throw Error('Expected an HTTP(S) registry without credentials, query or fragment');
    }
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    settings += 'registries:\n  "@hqzyai": ' + JSON.stringify(url.href) + '\n';
  }
  // Keep the CLI's linker and peer defaults. Never replace a concurrently supplied file.
  using stage = mkdtempDisposableSync(join(dir, '.pnpm-init-'));
  boot.initProfile(stage.path, bundles);
  const source = join(stage.path, name);
  appendFileSync(source, settings);
  linkSync(source, target);
}

// Apply the image default once per Web profile. A later user opt-out survives restarts.
async function seedWebProfile() {
  const dir = directory(join(directory(join(process.env.DSH_HOME, 'profiles')), 'web'));
  const file = join(dir, 'package.json');
  const marker = join(dir, '.agentos-session-search-v1');
  const bundle = '@deepseek-ai/dsh-experimental-session-search';
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw Error('Expected a regular Web profile manifest');
  const first = !existing || !existsSync(marker);
  if (!existing) {
    const { PROFILE_TEMPLATES } = await resolvePackage('@deepseek-ai/dsh-official-bundles');
    seedWorkspace(dir, PROFILE_TEMPLATES.web.bundles);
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
