// Resolve the shared DSH file and model libraries consistently inside one employee process.
import { createRequire, registerHooks } from 'node:module'
import { realpathSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const profile = dirname(fileURLToPath(import.meta.url))
const fromProfile = createRequire(join(profile, 'package.json'))
const roots = [profile, realpathSync(resolve(process.env.DSH_INSTALL_ROOT ?? '/opt/dsh'))]
const libraries = /^@deepseek-ai\/(dsh-(?:fs-local|fs|util-file-operations|llm))(?=\/|$)/

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (libraries.test(specifier) && !specifier.endsWith('/package.json') && context.parentURL?.startsWith('file:')) {
      const owner = fileURLToPath(context.parentURL)
      if (roots.some(root => owner.startsWith(root + sep))) {
        const target = fromProfile.resolve(specifier.replace(libraries, '@hqzyai/$1'))
        return { url: pathToFileURL(target).href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})
