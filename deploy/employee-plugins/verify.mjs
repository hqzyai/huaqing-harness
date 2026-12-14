// Check profile composition and shared library resolution in the running Node environment.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const name = process.argv[2] ?? 'hqzyai-web'
if (!process.env.DSH_HOME || !/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('Supply DSH_HOME and a profile name')
const directory = resolve(process.env.DSH_HOME, 'profiles', name)
const stock = resolve(process.env.DSH_INSTALL_ROOT ?? '/opt/dsh')
const profile = createRequire(join(directory, 'package.json'))
const upstream = createRequire(join(stock, 'package.json'))
const release = JSON.parse(readFileSync(new URL('./release.json', import.meta.url)))
const config = execFileSync(process.execPath, [join(stock, 'lib/bin.js'), '--profile', name, '--dump-config'], { encoding: 'utf8' })
const rows = new Set(Array.from(config.matchAll(/^\s*name:\s*['"]?(@[^'"\s]+)/gm), match => match[1]))
for (const { name: pkg, version } of release.packages) {
  const manifest = realpathSync(profile.resolve(pkg + '/package.json'))
  assert.equal(dirname(manifest), join(directory, 'node_modules', pkg))
  assert.equal(JSON.parse(readFileSync(manifest)).version, version)
  if (pkg.startsWith('@hqzyai/dsh-client-ui-') || pkg === '@hqzyai/dsh-client-file-upload') {
    assert.ok(rows.has(pkg), 'Missing UI entry: ' + pkg)
    assert.ok(!rows.has(pkg.replace('@hqzyai/', '@deepseek-ai/')), 'Duplicate UI entry: ' + pkg)
  }
}
for (const library of ['dsh-fs', 'dsh-fs-local', 'dsh-llm', 'dsh-util-file-operations']) {
  const expected = realpathSync(profile.resolve('@hqzyai/' + library))
  assert.equal(realpathSync(upstream.resolve('@deepseek-ai/' + library)), expected,
    'Launch with --import=' + join(directory, 'host-compat.mjs'))
}
console.log('PASS ' + release.packages.length + ' installed package paths, scoped UI configuration and four shared host imports')
