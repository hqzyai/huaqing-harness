/** Install the two Web bundles under the pinned host's original package names. */
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';

for (const [ui, marker] of [
  ['attachment', 'box-shadow:0 0 0 1px var(--dsw-alias-label-primary-inverted)'],
  ['conversation', '点击图片右上角的 ×'],
]) {
  const name = 'dsh-client-ui-' + ui;
  const files = globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+' + name + '@*/node_modules/@deepseek-ai/' + name + '/lib/client.js');
  if (files.length !== 1) throw Error('Expected one host client for ' + name);
  const original = '@deepseek-ai/' + name;
  const source = '@hqzyai/' + name;
  const bundle = readFileSync(new URL('./' + ui + '.js', import.meta.url), 'utf8');
  if (!bundle.includes(source) || !bundle.includes(marker) || !readFileSync(files[0], 'utf8').includes(original)) {
    throw Error('Rebuild the client artifacts for ' + name);
  }
  writeFileSync(files[0], bundle.replaceAll(source, original).replace(/\n\/\/# sourceMappingURL=client\.js\.map\s*$/, '\n'));
  execFileSync(process.execPath, ['--check', files[0]]);
}
