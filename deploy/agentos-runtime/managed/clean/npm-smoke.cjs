/** Run in a disposable offline container with the reviewed npm tarball supplied only to this test. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const name = '@hqzyai/dsh-knowledge';
const version = '0.1.0';

async function install(rpc, name, data) {
  const integrity = 'sha512-' + createHash('sha512').update(data).digest('base64');
  let downloads = 0;
  const server = http.createServer((req, res) => {
    const path = decodeURIComponent(req.url);
    if (path === '/knowledge.tgz') {
      downloads++;
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length });
      res.end(data);
    } else if (path === '/' + name) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        name, 'dist-tags': { latest: version }, time: { [version]: '2026-01-01T00:00:00Z' },
        versions: { [version]: { name, version, dist: { integrity, tarball: registry + 'knowledge.tgz' } } },
      }));
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const registry = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    const requestId = crypto.randomUUID();
    const result = await rpc('pluginManager/installBundle', {
      spec: name + '@' + version, options: { registry, requestId, expected: { name, version } },
    });
    assert(['applied', 'restart-required'].includes(result.application), JSON.stringify(result));
    assert.deepEqual(await rpc('pluginManager/waitForInstall', { requestId }), result);
    assert.equal(downloads, 1);
    console.log('PASS npm registry install via DSH', name, version, result.application);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

module.exports = async function verify({ rpc, active, home, list, second, checkUpload, prompt }) {
  for (const path of ['/opt/agentos-harness/.agentos', '/opt/agentos-harness/drop',
    home + '/workspace/.agentos/plugins', home + '/.agentos/releases']) assert(!fs.existsSync(path), path);
  const app = JSON.parse(fs.readFileSync('/opt/dsh/package.json'));
  for (const id of [name, '@hqzyai/dsh-ai-observability', '@hqzyai/dsh-ai-recognition',
    'dsh-pdf-reader', '@agentos/dsh-drop-install']) {
    assert(!Object.hasOwn(app.dependencies, id), id);
    assert(!fs.existsSync('/opt/dsh/node_modules/' + id), id);
  }
  assert.equal(list.includes(name), second);
  assert.equal(active('dsh-knowledge'), second);
  const { sessionId } = await rpc('session/create', { request: { agentPreset: 'standard' } });
  const skills = (await rpc('skills/list', { request: { sessionId } })).skills;
  assert(!skills.some(skill => skill.name === 'dsh-pdf-reader'));
  await prompt(sessionId);
  if (!second) {
    await checkUpload(sessionId);
    console.log('PASS no extra bundles, legacy plugin folders or preloaded PDF skill');
    await install(rpc, name, fs.readFileSync('/fixture.tgz'));
  } else {
    const installed = home + '/profiles/web/node_modules/' + name;
    assert.equal(JSON.parse(fs.readFileSync(installed + '/package.json')).version, version);
    assert(fs.realpathSync(installed).startsWith(home + '/profiles/web/'));
    console.log('PASS registry package loaded from Web profile after restart');
  }
};

module.exports.verifyManaged = async function verifyManaged(rpc, active, second) {
  const id = 'dsh-npm-probe';
  const name = '@fixture/' + id;
  if (second) {
    assert(active(id));
    console.log('PASS external npm plugin active after restart');
    return;
  }
  assert(!active(id));
  const dir = fs.mkdtempSync('/tmp/npm-test-');
  fs.mkdirSync(dir + '/package');
  fs.writeFileSync(dir + '/package/package.json', JSON.stringify({
    name, version, type:'module', main:'./index.js', dsh:{bundle:{patch:'./cordis.patch.yml'}},
  }));
  fs.writeFileSync(dir + '/package/index.js', 'export function apply() {}\n');
  fs.writeFileSync(dir + '/package/cordis.patch.yml', JSON.stringify([{insert:[{id, name}]}]));
  await install(rpc, name, require('node:child_process').execFileSync('tar', ['czf','-', 'package'], {cwd:dir}));
};
