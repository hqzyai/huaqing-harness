/** Package the hosted employee workspace with the desktop workspace's locked Electron tools. */
'use strict'

const { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { createRequire } = require('node:module')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const { parseArgs } = require('node:util')
const { parseDeployment } = require('./policy.cjs')

const root = resolve(__dirname, '../..')
const desktop = join(root, 'apps/desktop')
const loadDesktop = createRequire(join(desktop, 'package.json'))
const runtimeFiles = [
  'package.json', 'main.cjs', 'policy.cjs', 'workspace-preload.cjs', 'loading.html',
  'setup.html', 'setup.js', 'setup.css', 'setup-preload.cjs',
]

async function packagingOptions(platform, unsigned) {
  if (unsigned) return {}
  const env = process.env
  if (platform === 'win32') {
    const { createWindowsTokenSigner, installWindowsNsisBootstrapSigner } = loadDesktop('./scripts/windows-sign.mjs')
    const sign = createWindowsTokenSigner({
      certificateFile: env.DSH_DESKTOP_WINDOWS_CER_FILE, signTool: env.DSH_DESKTOP_WINDOWS_SIGNTOOL,
      keyContainer: env.DSH_DESKTOP_WINDOWS_KEY_CONTAINER, tokenPin: env.DSH_DESKTOP_WINDOWS_TOKEN_PIN,
    })
    installWindowsNsisBootstrapSigner({ sign })
    return { win: { forceCodeSigning: true, signtoolOptions: { sign, signingHashAlgorithms: ['sha256'] } } }
  }

  const { resolveMacOSSigningEnvironment, resolveMacOSNotarizationEnvironment } = loadDesktop('./scripts/desktop-release-environment.mjs')
  const { verifyMacOSNotarizedApplication } = loadDesktop('./scripts/verify-macos-signature.mjs')
  const { notarizeMacOSDiskImageArtifact } = loadDesktop('./scripts/notarize-macos-disk-images.mjs')
  const identity = resolveMacOSSigningEnvironment(env)
  resolveMacOSNotarizationEnvironment(env)
  return {
    mac: { identity: identity.signingIdentity, forceCodeSigning: true, notarize: true },
    afterSign: context => verifyMacOSNotarizedApplication(join(context.appOutDir, context.packager.appInfo.productFilename + '.app'), identity),
    artifactBuildCompleted: artifact => notarizeMacOSDiskImageArtifact(artifact, env, identity),
  }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    unsigned: { type: 'boolean' }, dir: { type: 'boolean' }, output: { type: 'string' }, config: { type: 'string' },
  } })
  const [target] = positionals
  if (positionals.length !== 1 || !['mac-arm64', 'mac-x64', 'win-x64'].includes(target)) {
    throw new Error('Usage: node build.cjs <mac-arm64|mac-x64|win-x64> [--config deployment.json] [--output dir] [--unsigned] [--dir]')
  }
  const platform = target.startsWith('mac-') ? 'darwin' : 'win32'
  const arch = target.endsWith('arm64') ? 'arm64' : 'x64'
  if (!values.unsigned && process.platform !== platform) throw new Error('Run the signed build on the target OS.')
  const settings = values.config ? parseDeployment(JSON.parse(await readFile(resolve(values.config), 'utf8'))) : null
  const release = await packagingOptions(platform, values.unsigned)
  const { Arch, Platform, build } = loadDesktop('electron-builder')
  const { downloadArtifact } = await import(pathToFileURL(loadDesktop.resolve('@electron/get')).href)
  const version = loadDesktop('electron/package.json').version
  const electronDist = await downloadArtifact({
    artifactName: 'electron', version, platform, arch,
    checksums: loadDesktop('electron/checksums.json'), cacheRoot: process.env.electron_config_cache,
  })
  const stage = await mkdtemp(join(tmpdir(), 'agentos-desktop-'))
  try {
    const app = join(stage, 'app')
    await mkdir(app)
    await Promise.all(runtimeFiles.map(file => copyFile(join(__dirname, file), join(app, file))))
    const extraResources = []
    if (settings) {
      const file = join(stage, 'deployment.json')
      await writeFile(file, JSON.stringify({ entryUrl: settings.entryUrl, trustedOrigins: [...settings.origins] }))
      extraResources.push({ from: file, to: 'deployment.json' })
    }
    const os = platform === 'darwin' ? Platform.MAC : Platform.WINDOWS
    let installer = platform === 'darwin' ? 'dmg' : 'nsis'
    if (values.dir) installer = 'dir'
    const mode = values.unsigned ? 'unsigned' : 'signed'
    const output = values.output ? resolve(values.output) : join(root, '.artifacts', 'agentos-desktop', target, mode)
    await build({
      targets: os.createTarget(installer, Arch[arch]), projectDir: app, publish: 'never',
      config: {
        ...release,
        appId: 'com.hqzyai.agentos.workspace', productName: '华清工作台', asar: true,
        electronVersion: version, electronDist, npmRebuild: false,
        directories: { output }, files: runtimeFiles, extraResources, publish: null,
        artifactName: 'agentos-workspace-${version}-${os}-${arch}-' + mode + '.${ext}',
        electronFuses: {
          runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
          enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true,
        },
        mac: {
          icon: join(desktop, 'resources/icon-macos.png'), category: 'public.app-category.productivity',
          identity: '-', notarize: false, hardenedRuntime: true, ...release.mac,
        },
        dmg: { sign: !values.unsigned, writeUpdateInfo: false },
        win: {
          icon: join(desktop, 'resources/icon-windows.png'), signExecutable: !values.unsigned, ...release.win,
        },
        nsis: { oneClick: true, perMachine: false, differentialPackage: false },
      },
    })
  } finally {
    await rm(stage, { force: true, recursive: true })
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
