/** Install the matching browser and Host transports in the pinned Harness runtime. */
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const name = 'dsh-client-file-upload';
const target = '@deepseek-ai/' + name;
const dirs = globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+' + name + '@*/node_modules/' + target + '/lib');
if (dirs.length !== 1) throw Error('Expected one Host installation of ' + name);
for (const entry of ['client', 'index']) {
  const path = join(dirs[0], entry + '.js');
  const source = readFileSync(new URL('./upload-' + entry + '.js', import.meta.url), 'utf8');
  const bundle = source.replaceAll('@hqzyai/' + name, target).replace(/\n\/\/# sourceMappingURL=client\.js\.map\s*$/, '\n');
  if (!readFileSync(path, 'utf8').includes('uploadFileBinary') ||
      !bundle.includes('/api/session/uploadFileChunks') || !bundle.includes('/api/session/uploadFileBinary') ||
      (entry === 'client' && !bundle.includes(target))) {
    throw Error('Missing upload routes or wrong package in ' + path);
  }
  writeFileSync(path, bundle);
  execFileSync(process.execPath, ['--check', path]);
}
await import(pathToFileURL(join(dirs[0], 'index.js')));
