/** Install reviewed bundles without npm lifecycle scripts or a second Cordis runtime. */
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const appFile = '/opt/dsh/package.json';
const app = JSON.parse(readFileSync(appFile));
const modules = '/opt/dsh/node_modules';
const root = join(import.meta.dirname, '.agentos');
for (const line of ['addons', 'knowledge'].flatMap(file => readFileSync('/recipe/' + file + '.sha256', 'utf8').trim().split('\n'))) {
  const [digest, archive] = line.split('  ');
  const key = /^hqzyai-(dsh-ai-(?:observability|recognition)|dsh-knowledge)-[0-9.]+\.tgz$/.exec(archive)?.[1];
  assert(key, 'unexpected bundle');
  const dist = join('plugins', key);
  const installed = join(root, 'installed', key);
  mkdirSync(join(root, dist));
  copyFileSync(join('/inputs', archive), join(root, dist, archive));
  execFileSync('/usr/bin/python3', [
    '-I',
    '-B',
    join(import.meta.dirname, 'extract.py'),
    join(root, dist, archive),
    installed,
  ]);
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json')));
  assert.equal(manifest.name, '@hqzyai/' + key);
  assert.equal(archive, 'hqzyai-' + key + '-' + manifest.version + '.tgz');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  const inject = manifest.dsh.client?.inject;
  if (inject?.includes('@deepseek-ai/dsh-client-ui-settings')) {
    manifest.dsh.client.inject = inject.map(id => id === '@deepseek-ai/dsh-client-ui-settings' ? '@hqzyai/dsh-client-ui-settings' : id);
    writeFileSync(join(installed, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  }
  const peers = join(installed, 'node_modules');
  mkdirSync(join(peers, '@deepseek-ai'), { recursive: true });
  for (const name of Object.keys({ ...manifest.peerDependencies, ...manifest.dependencies })) {
    assert(name === 'zod' || /^@deepseek-ai\/[a-z0-9-]+$/.test(name));
    const from = name === 'zod' ? join(modules, '.pnpm', 'zod@4.6.6', 'node_modules/zod') : join(modules, name);
    assert.equal(JSON.parse(readFileSync(join(from, 'package.json'))).name, name);
    symlinkSync(from, join(peers, name));
  }
  mkdirSync(join(modules, '@hqzyai'), { recursive: true });
  symlinkSync(installed, join(modules, manifest.name));
  app.dependencies[manifest.name] = manifest.version;
  const resolve = createRequire(appFile).resolve;
  resolve(manifest.name);
  if (key !== 'dsh-knowledge') resolve(manifest.name + '/client');
  appendFileSync(join(root, 'SHA256SUMS'), digest + '  ' + dist + '/' + archive + '\n');
}
writeFileSync(appFile, JSON.stringify(app, null, 2) + '\n');
