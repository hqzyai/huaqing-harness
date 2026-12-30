/** Run as the Web user in a network-disabled image with disposable storage. */
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { join } = require('node:path');

const root = fs.mkdtempSync('/tmp/managed-web-');
const registry = 'https://packages.invalid/npm';
const seed = ['--import', '/opt/agentos-harness/seed-profile.mjs', '-e', 'void 0'];
function environment(dir, url) {
  return {
    ...process.env, DSH_HOME: dir, HOME: join(dir, 'workspace'),
    AGENTOS_AGENT_INSTANCE_ID: 'fixture', AGENTOS_HARNESS_PUBLIC_URL: 'http://localhost/',
    AGENTOS_HQZYAI_NPM_REGISTRY: url,
  };
}
function init(dir, url) {
  fs.mkdirSync(join(dir, 'workspace'), { recursive: true });
  execFileSync(process.execPath, seed, { env: environment(dir, url) });
}
function pnpm(dir, ...args) {
  return execFileSync('pnpm', args, {
    cwd: join(dir, 'profiles/web'), encoding: 'utf8',
    env: { ...process.env, HOME: join(root, 'different-home') },
  }).trim();
}

try {
  const home = join(root, 'fresh');
  init(home, registry);
  assert.equal(pnpm(home, 'config', 'get', '@hqzyai:registry'), registry + '/');
  assert.equal(pnpm(home, 'config', 'get', 'registry'), 'https://registry.npmjs.org/');
  assert.equal(pnpm(home, 'store', 'path'), join(home, 'workspace/.local/share/pnpm/store/v11'));
  const workspace = 'profiles/web/pnpm-workspace.yaml';
  const file = join(home, workspace);
  const before = fs.readFileSync(file, 'utf8');
  assert.match(before, /nodeLinker: hoisted/);
  assert.match(before, /autoInstallPeers: false/);
  fs.appendFileSync(file, 'overrides: {}\n');
  init(home, 'https://changed.invalid/');
  assert.equal(fs.readFileSync(file, 'utf8'), before + 'overrides: {}\n');

  const plain = join(root, 'plain');
  init(plain, '');
  assert.doesNotMatch(fs.readFileSync(join(plain, workspace), 'utf8'), /registries:/);
  const partial = join(root, 'partial');
  fs.mkdirSync(join(partial, 'profiles/web'), { recursive: true });
  fs.writeFileSync(join(partial, workspace), before);
  init(partial, '');
  assert.equal(fs.readFileSync(join(partial, workspace), 'utf8'), before);

  const invalid = join(root, 'invalid');
  fs.mkdirSync(invalid);
  for (const url of ['file:///tmp', 'https://user@packages.invalid', registry + '?query', registry + '#fragment']) {
    const result = spawnSync(process.execPath, seed, { env: environment(invalid, url), encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected an HTTP\(S\) registry/);
    assert(!fs.existsSync(join(invalid, 'profiles/web/package.json')));
  }
  const imageRegistry = process.env.AGENTOS_HQZYAI_NPM_REGISTRY || '';
  init(invalid, imageRegistry);
  if (imageRegistry) {
    const expected = new URL(imageRegistry);
    if (!expected.pathname.endsWith('/')) expected.pathname += '/';
    assert.equal(pnpm(invalid, 'config', 'get', '@hqzyai:registry'), expected.href);
  }
  console.log('PASS managed Web registry scope, shared store, restart, partial profile and invalid configuration');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
