/** Apply the managed compaction defaults to the four Web presets in the pinned Harness image. */
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const roots = globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+dsh-web-app@*/node_modules/@deepseek-ai/dsh-web-app/presets');
if (roots.length !== 1) throw new Error('Expected one Web preset directory');

const anchor = `              - id: compaction-basic
                name: '@deepseek-ai/dsh-compaction-basic'
`;
const previous = `                config:
                  modelPolicies:
                    - provider: agentos
                      model: dashscope
                      headroomTokens: 16384
`;

// Leave room for input on a 32K window even with a 16K completion reservation.
const config = `                config:
                  headroomTokens: 4096
                  maxTokens: 16384
`;

for (const preset of ['cordis', 'minimal', 'standard', 'ptc']) {
  const file = join(roots[0], preset + '.patch.yml');
  const current = readFileSync(file, 'utf8');
  const parts = current.split(anchor);
  const rest = parts[1];
  const tail = rest?.startsWith(previous) ? rest.slice(previous.length) : rest;
  if (parts.length !== 2 || !tail.startsWith('              - id: command-compact\n')) {
    throw new Error('Unexpected compaction preset in ' + file);
  }
  writeFileSync(file, parts[0] + anchor + config + tail);
}
