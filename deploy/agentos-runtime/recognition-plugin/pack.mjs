import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { clientFactory } from './client-factory.mjs';
import { credentialName } from './settings.mjs';

const output = resolve(process.argv[2] ?? process.cwd());
await mkdir(output, { recursive: true });
const staging = await mkdtemp(join(tmpdir(), 'agentos-recognition-pack-'));
try {
  for (const name of ['agentos_ocr', 'agentos_asr']) {
    const packageDir = join(staging, name);
    await cp(new URL(name + '/', import.meta.url), packageDir, { recursive: true });
    for (const file of ['host.mjs', 'recognition.mjs', 'settings.mjs']) {
      await cp(new URL(file, import.meta.url), join(packageDir, file));
    }
    const intro = await readFile(new URL(name + '/README.md', import.meta.url), 'utf8');
    const common = await readFile(new URL('README.md', import.meta.url), 'utf8');
    await writeFile(join(packageDir, 'README.md'), intro + '\n' + common.slice(common.indexOf('## 安装和配置')));
    const css = await readFile(new URL('recognition-form.css', import.meta.url), 'utf8');
    await writeFile(join(packageDir, 'client.js'),
      'window.__ModuleLoader__.load({ id: ' + JSON.stringify(name)
      + ', factory: require => (' + clientFactory.toString() + ')(require, '
      + JSON.stringify(name) + ', ' + credentialName.toString() + '), '
      + 'meta: () => ({ stylesheets: { "recognition-form.css": { text: () => ' + JSON.stringify(css) + ' } } }) });\n');
    execFileSync('npm', ['pack', packageDir, '--pack-destination', output], {
      env: { ...process.env, npm_config_cache: join(staging, 'npm-cache') },
      stdio: 'inherit',
    });
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
