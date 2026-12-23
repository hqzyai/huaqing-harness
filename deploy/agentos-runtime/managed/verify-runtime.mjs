/** Compare every shipped workspace JS file to the build tree and exercise the deployed OCR filter. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const source = '/src';
const root = '/opt/dsh';
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const workspaces = new Map();
for (const path of globSync(['packages/*/*', 'apps/cli'], { cwd: source })) {
  const dir = join(source, path);
  if (!globSync('package.json', { cwd: dir }).length) continue;
  const { name } = JSON.parse(readFileSync(join(dir, 'package.json')));
  workspaces.set(name, dir);
}

const required = new Set([
  '@deepseek-ai/dsh', '@deepseek-ai/dsh-client-ui-chat', '@deepseek-ai/dsh-plugin-manager',
  '@hqzyai/dsh-web-app', '@hqzyai/dsh-client-ui-conversation', '@hqzyai/dsh-client-ui-attachment',
  '@hqzyai/dsh-client-ui-artifacts', '@hqzyai/dsh-client-file-upload', '@hqzyai/dsh-llm',
]);
const dirs = new Set([root]);
for (const file of globSync(root + '/node_modules/.pnpm/*/node_modules/@*/dsh*/package.json')) {
  dirs.add(realpathSync(join(file, '..')));
}
let checked = 0;
for (const dir of dirs) {
  const { name } = JSON.parse(readFileSync(join(dir, 'package.json')));
  const built = workspaces.get(name);
  if (!built) continue;
  const shipped = globSync('lib/**/*.{js,cjs,mjs}', { cwd: dir });
  for (const file of shipped) {
    let expected = digest(join(built, file));
    if (name === '@deepseek-ai/dsh-atomic-write' && file === 'lib/index.js') {
      // install-startup verifies the unmodified input before applying the Linux lock protocol.
      assert.equal(expected, '2c8c540cafa3ba1b19c05d88aee18b334658608cbafb2bb4a502e9d4d47349a3');
      expected = '81853c8c6af459f3f767f35454e98ba1fbe0f0aa039f9d18de7385e637642583';
    }
    assert.equal(digest(join(dir, file)), expected, name + '/' + file);
    checked++;
  }
  if (shipped.length) required.delete(name);
  if (name !== '@deepseek-ai/dsh-client-ui-chat') continue;
  const chat = readFileSync(join(dir, 'lib/client.js'), 'utf8');
  const filter = chat.match(/function isVisibleChatNode\(node\)\{.{1,1500}?\}(?=const NO_TURNS=)/)?.[0];
  assert(filter, 'Cannot locate the compiled Chat filter');
  const visible = runInNewContext('(' + filter + ')', {}, { timeout: 1000 });
  for (const [outcome, expected] of [
    [{ kind: 'success' }, false], [{ kind: 'error', text: 'Upload failed' }, true],
    [{ kind: 'success', text: 'Recognized text' }, true],
  ]) {
    assert.equal(visible({ kind: 'command', visibility: 'visible', data: { name: 'ocr', outcome } }), expected);
  }
  console.log('PASS OCR receipts', digest(join(dir, 'lib/client.js')));
}
assert.deepEqual([...required], []);
console.log('PASS runtime JavaScript files', checked);
