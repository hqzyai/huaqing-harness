import { globSync, readFileSync, writeFileSync, readdirSync, realpathSync, unlinkSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';

// Runtime plugins declare shared packages as peers. A standalone deployment
// supplies the production graph's required workspace peers at the CLI root.
const root = resolve(import.meta.dirname, '../..');
const manifestPath = resolve(root, 'apps/cli/package.json');
const original = readFileSync(manifestPath, 'utf8');
const workspacePath = resolve(root, 'pnpm-workspace.yaml');
const originalWorkspace = readFileSync(workspacePath, 'utf8');
const cli = JSON.parse(original);
const manifests = new Map(globSync([
  'apps/*/package.json', 'packages/*/*/package.json', 'vendor/*/package.json',
  'vendor/im/*/package.json', 'native/system/packages/*/package.json',
], { cwd: root }).map(file => {
  const manifest = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  return [manifest.name, manifest];
}));
const queue = [cli.name];
const seen = new Set();
while (queue.length) {
  const name = queue.pop();
  if (seen.has(name) || !manifests.has(name)) continue;
  seen.add(name);
  const manifest = manifests.get(name);
  for (const dependency of Object.keys(manifest.dependencies || {})) queue.push(dependency);
  for (const [peer, range] of Object.entries(manifest.peerDependencies || {})) {
    if (!manifests.has(peer) || manifest.peerDependenciesMeta?.[peer]?.optional) continue;
    queue.push(peer);
    if (peer !== cli.name) cli.dependencies[peer] ??= range;
  }
}
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node deploy/agentos-runtime/package.mjs <new-output-directory>');
try {
  writeFileSync(manifestPath, JSON.stringify(cli, null, 2) + '\n');
  // Repository-only link overrides must become copied packages in the output.
  writeFileSync(workspacePath, originalWorkspace.replace(/'link:vendor\//g, "'file:vendor/"));
  const result = spawnSync('pnpm', ['--filter', cli.name, 'deploy', '--prod', '--legacy', resolve(destination)], {
    cwd: root, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Runtime production deployment failed (${result.status})`);
  // Legacy deploy leaves unused workspace/platform aliases pointing at the
  // build tree. Remove them so local tests cannot accidentally use that tree.
  const output = realpathSync(destination);
  const directories = [output];
  while (directories.length) {
    const directory = directories.pop();
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = resolve(directory, entry.name);
      if (entry.isDirectory()) directories.push(file);
      if (!entry.isSymbolicLink()) continue;
      let target;
      try { target = realpathSync(file); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        unlinkSync(file);
        continue;
      }
      const path = relative(output, target);
      if (path === '..' || path.startsWith('../') || isAbsolute(path)) unlinkSync(file);
    }
  }
} finally {
  writeFileSync(manifestPath, original);
  writeFileSync(workspacePath, originalWorkspace);
}
