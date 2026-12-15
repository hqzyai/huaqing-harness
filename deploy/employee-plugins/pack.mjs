// Build the offline employee plugin release from this checkout's compiled workspaces.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
if (!process.argv[2]) throw new Error('Usage: node pack.mjs EMPTY_OUTPUT_DIRECTORY')
const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
if (readdirSync(output).length) throw new Error('Choose an empty output directory')
const packages = []
for (const group of readdirSync(join(root, 'packages'), { withFileTypes: true }).filter(entry => entry.isDirectory())) {
  const path = join(root, 'packages', group.name)
  for (const entry of readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
    const cwd = join(path, entry.name)
    let manifest
    try { manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) }
    catch (error) { if (error.code === 'ENOENT') continue; throw error }
    if (!manifest.name?.startsWith('@hqzyai/')) continue
    execFileSync('pnpm', ['pack', '--pack-destination', output], { cwd, stdio: 'pipe' })
    const file = basename(manifest.name.replace('@', '').replace('/', '-') + '-' + manifest.version + '.tgz')
    const sha256 = createHash('sha256').update(readFileSync(join(output, file))).digest('hex')
    packages.push({ name: manifest.name, version: manifest.version, file, sha256 })
  }
}
if (!packages.length) throw new Error('No @hqzyai workspaces found')
packages.sort((a, b) => a.name.localeCompare(b.name))
const base = join(root, 'packages/bundle/base')
copyFileSync(join(base, 'cordis.patch.yml'), join(output, 'base.patch.yml'))
const patches = readFileSync(join(output, 'base.patch.yml'))
const manifest = JSON.parse(readFileSync(join(base, 'package.json')))
writeFileSync(join(output, 'release.json'), JSON.stringify({
  format: 1, baseVersion: manifest.version, baseSha256: createHash('sha256').update(patches).digest('hex'), packages,
}, null, 2) + '\n')
for (const tool of ['install.mjs', 'host-compat.mjs', 'verify.mjs', 'README.md', 'README.zh.md']) copyFileSync(join(here, tool), join(output, tool))
console.log('Packed ' + packages.length + ' scoped workspaces to ' + output)
