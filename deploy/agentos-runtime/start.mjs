import { discoverModels } from './catalog.mjs';
import { employeeProfileRows, gatewayProfile, presentSnapshotByteLimit, sessionRegistrationRows } from './profile.mjs';
import { chown, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import http from 'node:http';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';

// Each sandbox receives its own profile volume and scoped gateway credential.
const home = path.resolve(process.env.DSH_HOME || '/opt/data/harness');
const workspace = path.join(home, 'workspace');
const key = process.env.OPENAI_API_KEY;
const base = process.env.OPENAI_BASE_URL?.replace(/\/+$/, '');
if (!key || !base) throw new Error('Harness requires its AgentOS gateway URL and virtual key');
const fallbackMaxTokens = Number(process.env.AGENTOS_HARNESS_MAX_OUTPUT_TOKENS || 4096);
const cacheMs = Number(process.env.AGENTOS_HARNESS_MODEL_CACHE_MS || 10000);
if (!Number.isSafeInteger(cacheMs) || cacheMs < 0) {
  throw new Error('AGENTOS_HARNESS_MODEL_CACHE_MS must be a non-negative integer');
}
const visionModels = (process.env.AGENTOS_HARNESS_VISION_MODELS ?? '').split(',')
  .map(model => model.trim()).filter(Boolean);
const employeeRows = employeeProfileRows(process.env);
const presentSnapshot = employeeRows.length === 0 ? '' : JSON.stringify({
  directory: workspace,
  maxTotalBytes: presentSnapshotByteLimit(process.env.AGENTOS_HARNESS_PRESENT_MAX_TOTAL_BYTES),
});
const models = await discoverModels(base, key, fallbackMaxTokens, fetch, undefined, visionModels);
if (models.length === 0) throw new Error('No conversation models available to this AgentOS virtual key');
await mkdir(workspace, { recursive: true });
const uid = process.getuid() === 0 ? 1000 : process.getuid();
const gid = process.getgid() === 0 ? 1000 : process.getgid();
await chown(home, uid, gid);
await chown(workspace, uid, gid);
const temporary = await mkdtemp(path.join(tmpdir(), 'agentos-harness-'));
await chown(temporary, uid, gid);
const patch = path.join(temporary, 'profile.json');
const profile = gatewayProfile(models, base, process.env.AGENTOS_HARNESS_MODEL, { cacheMs, fallbackMaxTokens, visionModels });
profile.push(...employeeRows, ...sessionRegistrationRows(process.env));
await writeFile(patch, JSON.stringify(profile, null, 2), { mode: 0o600 });
await chown(patch, uid, gid);
const args = [process.env.AGENTOS_HARNESS_CLI || '/opt/dsh/lib/bin.js', '--profile', 'web', '--patch', patch,
  '--no-open', '--host', '127.0.0.1', '--port', '3080'];
if (process.env.AGENTOS_HARNESS_PUBLIC_URL) {
  const url = new URL(process.env.AGENTOS_HARNESS_PUBLIC_URL);
  args.push('--public-url', url.href, '--trusted-host', url.host);
}
const child = spawn(process.execPath, args, {
  cwd: workspace, stdio: ['ignore', 'pipe', 'inherit'], uid, gid,
  env: {
    ...process.env, DSH_HOME: home, HOME: workspace, AGENTOS_HARNESS_PRESENT_SNAPSHOT: presentSnapshot,
    USER: 'node', LOGNAME: 'node', PWD: workspace,
  },
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.on('error', () => { process.exitCode = 1; });
child.on('exit', (code, signal) => {
  process.exitCode = signal === 'SIGTERM' || signal === 'SIGINT' ? 0 : (code ?? 1);
  void rm(temporary, { recursive: true, force: true });
});

// Harness owns its launch authentication. Exchange it only on loopback, then
// keep the signed cookie inside this container. AgentOS authorizes every outer
// request; neither launch tokens nor gateway keys are exposed to the browser.
const authority = new URL(process.env.AGENTOS_HARNESS_PUBLIC_URL || 'http://127.0.0.1:9119/');
const launchToken = await new Promise((resolve, reject) => {
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    const match = line.match(/^dsh web: (https?:\/\/\S+)/);
    if (match) {
      const token = new URL(match[1]).searchParams.get('token');
      if (token) resolve(token);
    } else console.log(line);
  });
  child.once('error', reject);
  child.once('exit', () => reject(new Error('Harness exited before Web readiness')));
});
async function exchangeSession() {
  return await new Promise((resolve, reject) => {
    const request = http.get({
      hostname: '127.0.0.1', port: 3080,
      path: `/?token=${encodeURIComponent(launchToken)}`,
      headers: { Host: authority.host }, timeout: 10000,
    }, response => {
      response.resume();
      const value = (response.headers['set-cookie'] || []).map(item => item.split(';', 1)[0]).join('; ');
      if (response.statusCode !== 303 || !value) reject(new Error('Harness internal session exchange failed'));
      else resolve(value);
    });
    request.on('timeout', () => request.destroy(new Error('Harness session exchange timed out')));
    request.on('error', reject);
  });
}
let cookie = await exchangeSession();
const renewal = setInterval(() => {
  exchangeSession().then(value => { cookie = value; }).catch(() => console.error('Harness session renewal failed'));
}, 60 * 60 * 1000);
renewal.unref();
const headersFor = request => ({
  ...request.headers, host: authority.host, cookie,
  origin: request.headers.origin || authority.origin,
});
const proxy = http.createServer((request, response) => {
  const upstream = http.request({
    hostname: '127.0.0.1', port: 3080, path: request.url,
    method: request.method, headers: headersFor(request),
  }, result => {
    const headers = { ...result.headers };
    delete headers['set-cookie'];
    response.writeHead(result.statusCode, headers);
    result.pipe(response);
  });
  upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
  request.on('aborted', () => upstream.destroy());
  request.pipe(upstream);
});
proxy.on('upgrade', (request, socket, head) => {
  const upstream = http.request({
    hostname: '127.0.0.1', port: 3080, path: request.url, headers: headersFor(request),
  });
  upstream.on('upgrade', (response, connection, upstreamHead) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers)
      .filter(([name]) => name !== 'set-cookie')
      .map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`);
    if (head.length) connection.write(head);
    if (upstreamHead.length) socket.write(upstreamHead);
    socket.pipe(connection).pipe(socket);
    socket.on('error', () => connection.destroy());
    connection.on('error', () => socket.destroy());
    socket.on('close', () => connection.destroy());
    connection.on('close', () => socket.destroy());
  });
  upstream.on('response', () => socket.destroy());
  upstream.on('error', () => socket.destroy());
  upstream.end();
});
proxy.listen(9119, '127.0.0.1', () => console.log('AgentOS Harness Web ready'));
// AgentOS probes this port to distinguish a live runtime from a stale sandbox.
// It is a health endpoint only, not an implementation of the Hermes API.
const health = http.createServer((request, response) => {
  if (request.method !== 'GET' || !['/', '/health'].includes(request.url)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ status: 'ready', runtime: 'harness' }));
});
health.listen(8642, '127.0.0.1');
child.once('exit', () => {
  clearInterval(renewal);
  proxy.closeAllConnections();
  proxy.close();
  health.closeAllConnections();
  health.close();
});
