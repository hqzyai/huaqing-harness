/** Install the notifications panel while the owner can read its Runtime inbox. */
import type { Context } from '@deepseek-ai/cordis'
import type { RemoteStreamCarrierFailure } from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { IconMailReadOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-schedule/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import inboxRemote from '@deepseek-ai/dsh-client-ui-agentos-inbox/remote'
import { createElement } from 'react'
import { InboxNavigationCount, type InboxNavigationCountInjected } from './InboxNavigationCount.tsx'
import { InboxPage, type InboxInjected } from './InboxPage.tsx'
import { en, namespace, zh } from './locales.ts'

const PANEL_ID = 'employee-inbox' as MainPanelId
const CARRIER_LOST: RemoteStreamCarrierFailure['code'] = 'gateway/carrier-lost'

/** Browser services used by the employee notifications panel. */
export const inject = ['slots', 'locale', 'remote', 'remoteAccess', 'uiWorkspace']

function InboxNavigationIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return createElement(IconMailReadOutlineRegular, { size })
}

async function* followChanges(
  scope: Context, signal: AbortSignal, carrierFailed?: () => void,
): AsyncIterable<true> {
  const stopped = () => signal.aborted
  if (stopped()) return
  const stream = scope.remote.$stream<true>({
    name: 'Workspace notifications',
    open: lifetime => scope.remote.employeeInbox.follow(lifetime),
    carrierFailed: () => { carrierFailed?.() },
    ended: () => Object.assign(new Error('Workspace notification stream ended'), { code: CARRIER_LOST }),
  })
  const abort = (): void => { void stream.dispose() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    for await (const frame of stream) {
      if (signal.aborted) return
      frame.accept()
      yield frame.value
    }
  } finally {
    signal.removeEventListener('abort', abort)
    await stream.dispose()
  }
}

/**
 * Mount the generated Remote and register workspace navigation while listing is allowed.
 * @param ctx - the browser's remote access, navigation, and locale services.
 * @returns the generated Remote contribution's disposer.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const unmount = await ctx.remote.$mount(inboxRemote)
  ctx.effect(() => ctx.locale.register(namespace, { en, zh }), 'ui-agentos-inbox: dictionaries')
  const t = ctx.locale.bind(namespace)
  ctx.inject(['remote.employeeInbox'], (scope) => {
    const face: InboxInjected = {
      readPage: async (request, signal) => {
        const result = await scope.remote.employeeInbox.list(request, signal)
        return result.ok ? result.value : undefined
      },
      markRead: async (id, signal) => {
        const result = await scope.remote.employeeInbox.markRead(id, signal)
        return result.ok ? result.value.readAt : undefined
      },
      markAllRead: async (signal) => {
        const result = await scope.remote.employeeInbox.markAllRead(signal)
        return result.ok ? result.value.readAt : undefined
      },
      readDeliveryOutcome: async (id, signal) => {
        const result = await scope.remote.employeeInbox.deliveryOutcome(id, signal)
        return result.ok ? result.value : undefined
      },
      follow: signal => followChanges(scope, signal),
      openSource: (id) => { scope.uiWorkspace.openLinkedSession(id) },
      hooks: {
        language: {
          getSnapshot: () => scope.locale.getLocale().active,
          subscribe: listener => scope.locale.subscribe(listener),
        },
      },
    }
    const navigation: InboxNavigationCountInjected = {
      readCount: async (signal) => {
        const result = await scope.remote.employeeInbox.unreadCount(signal)
        return result.ok ? result.value : undefined
      },
      followCount: (signal, carrierFailed) => followChanges(scope, signal, carrierFailed),
    }
    scope.remoteAccess.whenAccess('employeeInbox/list', function* () {
      yield scope.slots.inject('main', () => scope.slots.register({
        name: 'main', key: PANEL_ID, locale: namespace, inject: () => {
          const target = scope.get('scheduleNavigation')
          return {
            ...face,
            ...(target === undefined ? {} : { openSchedule: (id) => { target.openRecords(id) } }),
          } satisfies InboxInjected
        },
      }, InboxPage))
      yield scope.slots.inject('sidebar.panellist', () => scope.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: 16, label: () => t('title'),
      }, InboxNavigationIcon))
      yield scope.remoteAccess.whenAccess('employeeInbox/unreadCount', function* () {
        yield scope.slots.inject('sidebar.panellist.trailing', () => scope.slots.register({
          name: 'sidebar.panellist.trailing', id: PANEL_ID, locale: namespace, inject: () => navigation,
        }, InboxNavigationCount))
      })
    })
  })
  return unmount
}
