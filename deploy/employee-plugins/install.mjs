// Install the offline release in a new profile using dependencies from the matching DSH runtime.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const kit = dirname(fileURLToPath(import.meta.url))
const profileName = process.argv[2] ?? 'hqzyai-web'
if (!isAbsolute(process.env.DSH_HOME ?? '') || !/^[a-z][a-z0-9-]*$/.test(profileName)) throw new Error('Usage: DSH_HOME=/path node install.mjs [PROFILE]')
const stock = resolve(process.env.DSH_INSTALL_ROOT ?? '/opt/dsh')
const profiles = resolve(process.env.DSH_HOME, 'profiles')
const target = join(profiles, profileName)
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const release = json(join(kit, 'release.json'))
if (release.format !== 1) throw new Error('Unsupported release format')
const names = new Set()
for (const item of release.packages) {
  if (!/^@hqzyai\/dsh-[a-z0-9-]+$/.test(item.name) || names.has(item.name)
    || basename(item.file) !== item.file || !item.file.endsWith('.tgz')
    || hash(readFileSync(join(kit, item.file))) !== item.sha256) throw new Error('Invalid or damaged package: ' + item.name)
  names.add(item.name)
}
const patch = readFileSync(join(kit, 'base.patch.yml'))
if (hash(patch) !== release.baseSha256) throw new Error('Damaged base patch')

function locate(name, anchors) {
  for (const anchor of anchors) {
    const paths = createRequire(join(anchor, 'package.json')).resolve.paths(name) ?? []
    for (const base of paths) {
      const path = join(base, name)
      if (existsSync(join(path, 'package.json'))) return realpathSync(path)
    }
  }
}
const anchors = [stock, join(stock, 'node_modules/.pnpm')]
for (const name of ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']) {
  const path = locate(name, anchors)
  if (!path || json(join(path, 'package.json')).version !== release.baseVersion) throw new Error('Unsupported installed version of ' + name)
  anchors.unshift(path)
}
const baseName = '@hqzyai/employee-base-profile'
const baseStock = locate('@deepseek-ai/dsh-base', anchors)
const semverPath = locate('semver', anchors)
if (!semverPath) throw new Error('Cannot check dependency versions: semver is missing in DSH')
const semver = createRequire(import.meta.url)(semverPath)
mkdirSync(profiles, { recursive: true })
if (existsSync(target)) throw new Error('Profile exists. Select a new name: ' + target)
const lock = target + '.install-lock'
mkdirSync(lock)
let stage
try {
  if (existsSync(target)) throw new Error('Profile already installed: ' + target)
  stage = mkdtempSync(join(profiles, '.employee-install-'))
  const modules = join(stage, 'node_modules')
  for (const item of release.packages) {
    const dest = join(modules, item.name)
    mkdirSync(dest, { recursive: true })
    execFileSync('tar', ['-xzf', join(kit, item.file), '-C', dest, '--strip-components=1', '--no-same-owner', '--no-same-permissions'])
    const manifest = json(join(dest, 'package.json'))
    if (manifest.name !== item.name || manifest.version !== item.version) throw new Error('Unexpected package identity: ' + item.name)
  }
  const base = join(modules, baseName)
  mkdirSync(base, { recursive: true })
  const deps = Object.fromEntries(Object.entries(json(join(baseStock, 'package.json')).dependencies).map(([name, version]) => {
    const scoped = name.replace('@deepseek-ai/', '@hqzyai/')
    return names.has(scoped) ? [scoped, release.packages.find(item => item.name === scoped).version] : [name, version]
  }))
  writeFileSync(join(base, 'package.json'), JSON.stringify({name: baseName, version: release.baseVersion,
    dependencies: deps, dsh: { bundle: { patch: './cordis.patch.yml' } }}))
  writeFileSync(join(base, 'cordis.patch.yml'), patch)
  for (const name of [...names, baseName]) {
    const dest = join(modules, name)
    const manifest = json(join(dest, 'package.json'))
    const original = name === baseName ? baseStock : locate(name.replace('@hqzyai/', '@deepseek-ai/'), anchors)
    const from = original ? [original, ...anchors] : anchors
    for (const [dep, range] of Object.entries({ ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies })) {
      const scoped = names.has(dep)
      const found = scoped ? join(modules, dep) : locate(dep, from)
      if (!found) {
        if (dep in (manifest.optionalDependencies ?? {}) || manifest.peerDependenciesMeta?.[dep]?.optional) continue
        throw new Error(name + ' requires ' + dep + ', missing in this DSH installation')
      }
      const version = json(join(found, 'package.json')).version
      // The base patch uses the installed base bundle's own workspace pins.
      if (!(name === baseName && range.startsWith('workspace:')) && !semver.satisfies(version, range)) {
        throw new Error(name + ' requires ' + dep + '@' + range + ', found ' + version)
      }
      if (scoped) continue
      const link = join(dest, 'node_modules', dep)
      mkdirSync(dirname(link), { recursive: true })
      symlinkSync(found, link, 'dir')
    }
  }
  const bundles = [baseName, '@hqzyai/dsh-web-app']
  const dependencies = Object.fromEntries([...names, baseName].map(name => [name, json(join(modules, name, 'package.json')).version]))
  writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: profileName, private: true, dependencies,
    dsh: { profile: { bundles } } }, null, 2) + '\n')
  writeFileSync(join(stage, 'cordis.patch.yml'), ['ui-agentos-employee-shell', 'ui-artifacts', 'ui-agentos-inbox']
    .map(id => '- id: ' + id + '\n  disabled: false').join('\n') + '\n')
  copyFileSync(join(kit, 'host-compat.mjs'), join(stage, 'host-compat.mjs'))
  renameSync(stage, target)
  stage = undefined
  console.log('Installed ' + names.size + ' packages in ' + target)
} finally {
  if (stage) rmSync(stage, { recursive: true, force: true })
  rmSync(lock, { recursive: true })
}
