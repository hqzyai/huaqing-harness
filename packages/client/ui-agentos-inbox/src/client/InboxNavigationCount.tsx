/** The unread count for the employee Notifications entry in workspace navigation. */
import { useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { namespace } from './locales.ts'
import css from './InboxPage.module.css'

/** Owner-authorized data source for the navigation count. */
export interface InboxNavigationCountInjected {
  /** Count unread retained notifications for the owner. */
  readonly readCount: (signal: AbortSignal) => Promise<number | undefined>
  /** Invalidate the count on stream opening, changes, and loss of the carrier. */
  readonly followCount: (signal: AbortSignal, carrierFailed: () => void) => AsyncIterable<true>
}

type Props = Pick<PropsRuntime<'sidebar.panellist.trailing'>, 'wide'>
  & InjectFace<InboxNavigationCountInjected> & PropsLocale<typeof namespace>

/**
 * Render the exact unread count, including a description for the navigation button.
 * @param props - the row width, authorized source, and localized copy.
 * @returns the badge when a current nonzero count is available.
 */
export function InboxNavigationCount({ wide, readCount, followCount, t }: Props) {
  const [count, setCount] = useState<number>()
  useEffect(() => {
    const lifetime = new AbortController()
    let pending: AbortController | undefined
    const clear = (): void => {
      pending?.abort()
      if (!lifetime.signal.aborted) setCount(undefined)
    }
    const refresh = async (): Promise<void> => {
      clear()
      const request = new AbortController()
      pending = request
      const signal = AbortSignal.any([lifetime.signal, request.signal])
      try {
        const current = await readCount(signal)
        if (!signal.aborted) setCount(current)
      } catch (_error: unknown) {
        // The count remains unavailable until a later invalidation refreshes it.
      }
    }
    void (async () => {
      try {
        for await (const _changed of followCount(lifetime.signal, clear)) {
          if (lifetime.signal.aborted) return
          void refresh()
        }
      } catch (_error: unknown) {
        // The next navigation mount can open a fresh stream after a terminal failure.
      } finally {
        clear()
      }
    })()
    return () => { lifetime.abort() }
  }, [readCount, followCount])
  if (count === undefined || count === 0) return null
  const visible = !wide && count > 99 ? '99+' : count
  return (
    <span className={css.navCount} data-wide={wide ? '' : undefined}>
      <span aria-hidden="true">{visible}</span>
      <span className={css.visuallyHidden}>{t('unreadCount', { count })}</span>
    </span>
  )
}
