/** Install managed startup policies on reviewed runtime inputs. */
import { createHash } from 'node:crypto';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function patch(file, edits, digest) {
  let source = readFileSync(file, 'utf8');
  if (digest && createHash('sha256').update(source).digest('hex') !== digest) {
    throw new Error('Unexpected host library ' + file);
  }
  for (const [from, to] of edits) {
    const pieces = source.split(from);
    if (pieces.length !== 2) throw new Error('Unexpected managed boot input in ' + file + ' at ' + from);
    source = pieces.join(to);
  }
  writeFileSync(file, source);
  execFileSync(process.execPath, ['--check', file]);
}

// JSON retains null across profile serialization and subsequent live catalog refreshes.
patch('start.mjs', [
  ['Number(process.env.AGENTOS_HARNESS_MAX_OUTPUT_TOKENS || 4096)',
    'process.env.AGENTOS_HARNESS_MAX_OUTPUT_TOKENS ? Number(process.env.AGENTOS_HARNESS_MAX_OUTPUT_TOKENS) : null'],
]);

// pi-ai fills missing request limits from its internal model descriptor. Keep its
// normal context clamp on explicit calls, including compaction and tool requests.
const completions = globSync('/opt/dsh/node_modules/.pnpm/@earendil-works+pi-ai@*/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js');
if (completions.length !== 1) throw new Error('Expected one pi-ai OpenAI completions implementation');
patch(completions[0], [
  ['        ...buildBaseOptions(model, context, options, options?.apiKey),',
    `        ...buildBaseOptions(model, context, options, options?.apiKey),
        ...(model.provider === "agentos" && options?.maxTokens === undefined ? { maxTokens: undefined } : {}),`],
], 'd97595cbf75b86bce52b2c11d345b0440b0b09c0a103d78e85c1ab107c3f3759');

const files = globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+dsh-atomic-write@*/node_modules/@deepseek-ai/dsh-atomic-write/lib/index.js');
if (files.length !== 1 || execFileSync('getconf', ['CLK_TCK'], {encoding:'utf8'}).trim() !== '100') {
  throw new Error('Unexpected atomic writer or Linux clock frequency');
}
patch(files[0], [
  ['async function takeOverExitedLock(lockPath) {',
    'import { holderRecord, credentialOwnerGone } from "file:///opt/agentos-harness/credential-owner.mjs";\nasync function takeOverExitedLock(lockPath) {'],
  ['record === void 0 || !holderExited(record)', 'record === void 0 || !credentialOwnerGone(lockPath, record, holderExited)'],
  ['!== record || !holderExited(record)', '!== record || !credentialOwnerGone(lockPath, record, holderExited)'],
  ['await writeFile(lockPath, `\${process.pid}\\n`, {', 'await writeFile(lockPath, holderRecord(lockPath), {'],
], '2c8c540cafa3ba1b19c05d88aee18b334658608cbafb2bb4a502e9d4d47349a3');

// Only the single-install protocol may supply managed skills, including expert dependencies.
patch('start.mjs', [
  ['const attachAssets = loadAssets(profile, process.env);', `if (process.env.AGENTOS_ASSET_SNAPSHOT && !process.env.AGENTOS_SKILL_IDENTITY) {
  const { entries } = JSON.parse(process.env.AGENTOS_ASSET_SNAPSHOT);
  if (entries.some(entry => entry.kind === 'skill' || entry.kind === 'agent_plugin')) {
    throw new Error('Managed skills and experts require AGENTOS_SKILL_IDENTITY');
  }
}
const attachAssets = loadAssets(profile, process.env);`],
]);
