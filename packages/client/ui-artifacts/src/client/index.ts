/** Add the Artifact catalog to the authorized Web navigation. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-file-actions/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { IconArchiveOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import artifactsRemote from '@deepseek-ai/dsh-client-ui-artifacts/remote'
import { createElement } from 'react'
import { DeliveryDownload } from './DeliveryDownload.tsx'
import { ArtifactPanel, type ArtifactPanelInjected } from './ArtifactListPage.tsx'
import { en, namespace, zh } from './locales.ts'
import { artifactDownloadUrl, readArtifactPreview, readPublishedFile } from './published-file.ts'

const PANEL_ID = 'artifacts' as MainPanelId

/** The browser services this catalog requires. */
export const inject = ['slots', 'locale', 'remote', 'remoteAccess', 'uiWorkspace', 'fileActions']

function ArtifactNavigationIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return createElement(IconArchiveOutlineRegular, { size })
}

/**
 * Mount the generated Artifact Remote and expose navigation while listing is authorized.
 * @param ctx - the browser's navigation, locale, and Remote services.
 * @returns the disposer of the Artifact Remote contribution.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const unmount = await ctx.remote.$mount(artifactsRemote)
  ctx.effect(() => ctx.locale.register(namespace, { en, zh }), 'ui-artifacts: dictionaries')
  const t = ctx.locale.bind(namespace)
  ctx.inject(['remote.artifacts'], (scope) => {
    const face: ArtifactPanelInjected = {
      readPage: async (request, signal) => {
        const result = await scope.remote.artifacts.list({ ...request, includeSourceTitles: true }, signal)
        return result.ok ? result.value : undefined
      },
      openSource: (sessionId) => { scope.uiWorkspace.openLinkedSession(sessionId) },
      download: async (item, signal) => {
        const url = artifactDownloadUrl(item.receipt)
        await scope.fileActions.save({
          url: url.href,
          name: item.name,
          read: async lifetime => (await readPublishedFile(item, AbortSignal.any([signal, lifetime]))).slice(),
        }, 'download')
      },
      readFile: readArtifactPreview,
      hooks: {
        language: {
          getSnapshot: () => scope.locale.getLocale().active,
          subscribe: listener => scope.locale.subscribe(listener),
        },
      },
    }
    scope.remoteAccess.whenAccess('artifacts/list', function* () {
      yield scope.slots.inject('deliverables.file.actions', () => scope.slots.register({
        name: 'deliverables.file.actions', id: 'artifact-download', locale: namespace, inject: () => ({ download: face.download }),
      }, DeliveryDownload))
      yield scope.slots.inject('main', () => scope.slots.register({
        name: 'main', key: PANEL_ID, locale: namespace, inject: () => face,
      }, ArtifactPanel))
      yield scope.slots.inject('sidebar.panellist', () => scope.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: 15, label: () => t('title'),
      }, ArtifactNavigationIcon))
    })
  })
  return unmount
}
