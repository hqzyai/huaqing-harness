/** Open a workspace notification and acknowledge it from the owner inbox. */
import { useCallback, useId, useMemo, useRef, type RefObject } from 'react'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Button, IconAlarmClockOutlineRegular, IconArchiveOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { EmployeeInboxItem } from '@deepseek-ai/dsh-client-ui-agentos-inbox/types'
import type {} from './locales.ts'
import { DeliveryOutcomeControl, type ReadDeliveryOutcome } from './DeliveryOutcomeControl.tsx'
import { inboxKey, useInbox, type InboxOperations } from './use-inbox.ts'
import css from './InboxPage.module.css'

/** Source navigation, notification operations, and the current locale. */
export interface InboxInjected extends InboxOperations {
  /** Read the persisted outcome of a visible Schedule delivery. */
  readonly readDeliveryOutcome: ReadDeliveryOutcome
  /** Open the existing Conversation that owns this notification. */
  readonly openSource: (id: SessionId) => void
  /** Open saved automation runs when the current workspace exposes that panel. */
  readonly openSchedule?: ((id: ScheduleId) => void) | undefined
  readonly hooks: {
    readonly language: {
      getSnapshot(): string
      subscribe(listener: () => void): () => void
    }
  }
}

/** The authorized main panel's localized inputs and operations. */
export type InboxPageProps = PropsLocale<'employeeInbox'> & InjectFace<InboxInjected>

/**
 * Restore focus to the source button when React detaches a focused read control.
 * @param button - mark-as-read button supplied by React.
 * @param source - action opening the source conversation or saved automation runs.
 * @returns a cleanup when React has attached a button.
 */
export function focusSourceAfterRead(
  button: HTMLButtonElement | null, source: RefObject<HTMLButtonElement | null>,
): (() => void) | undefined {
  if (button === null) return
  return () => {
    if (button.ownerDocument.activeElement === button) source.current?.focus()
  }
}

function InboxRow({ item, t, formats, busy, marking, failed, openSource, openSchedule, acknowledge, readDeliveryOutcome }: {
  item: EmployeeInboxItem
  t: InboxPageProps['t']
  formats: { time: Intl.DateTimeFormat; bytes: Intl.NumberFormat }
  busy: boolean
  marking: boolean
  failed: boolean
  openSource: InboxInjected['openSource']
  openSchedule: InboxInjected['openSchedule']
  acknowledge: ReturnType<typeof useInbox>['acknowledge']
  readDeliveryOutcome: ReadDeliveryOutcome
}) {
  const titleId = useId()
  const openSourceButton = useRef<HTMLButtonElement>(null)
  const markButton = useCallback((button: HTMLButtonElement | null) => focusSourceAfterRead(button, openSourceButton), [])
  const open = useCallback(() => {
    if (item.kind === 'schedule-refusal') openSchedule?.(item.id.taskId)
    else openSource(item.id.sessionId)
  }, [item, openSchedule, openSource])
  const mark = useCallback(() => { if (!busy) void acknowledge(item.id) }, [acknowledge, busy, item])
  const unread = item.readAt === undefined
  const occurred = new Date(item.occurredAt)
  const title = item.kind === 'artifact' ? item.name : item.kind === 'schedule-refusal' ? item.title : t('task')
  const label = item.kind === 'schedule-refusal' ? t('openSchedule') : t('openSource')
  const detail = item.kind === 'artifact'
    ? <>{t('artifact')} · {formats.bytes.format(item.bytes)}</>
    : item.trigger && t(item.trigger)

  return (
    <li className={css.row} aria-busy={marking || undefined}>
      <div className={css.details}>
        {item.kind === 'artifact' ? <IconArchiveOutlineRegular size={24} /> : <IconAlarmClockOutlineRegular size={24} />}
        <div>
          <h2 id={titleId}>{title}</h2>
          <div className={css.metadata}>
            {detail !== undefined && <span>{detail}</span>}
            {item.kind === 'schedule-refusal' && <span>{t('missingTarget')}</span>}
            <time dateTime={occurred.toISOString()}>{formats.time.format(occurred)}</time>
            <span className={unread ? css.unread : undefined}>{t(unread ? 'unread' : 'read')}</span>
          </div>
          {item.kind === 'schedule' && <DeliveryOutcomeControl id={item.id} read={readDeliveryOutcome} t={t} />}
          {failed && unread && <p className={css.error} role="alert">{t('markFailed')}</p>}
        </div>
      </div>
      <div className={css.actions}>
        {(item.kind !== 'schedule-refusal' || openSchedule !== undefined) && (
          <Button ref={openSourceButton} size="sm" variant="outline" aria-describedby={titleId} onClick={open}>
            {label}
          </Button>
        )}
        {unread && (
          <Button ref={markButton} size="sm" variant="outline" aria-describedby={titleId} aria-disabled={busy || undefined}
            onClick={mark}>
            {t('markRead')}
          </Button>
        )}
      </div>
    </li>
  )
}

/**
 * Render the current employee workspace's notification receipts.
 * @param props - owner-authorized operations and localized text.
 * @returns the notifications panel.
 */
export function InboxPage(props: InboxPageProps) {
  const { readPage, follow, markRead, markAllRead, openSource, openSchedule, useLanguage, t, readDeliveryOutcome } = props
  const title = useId()
  const language = useLanguage(value => value)
  const formats = useMemo(() => ({
    time: new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }),
    bytes: new Intl.NumberFormat(language, { style: 'unit', unit: 'byte', unitDisplay: 'long' }),
  }), [language])
  const { state, load, liveFailed, restartFollow, marking, markFailure, bulkState, acknowledge, acknowledgeAll } =
    useInbox({ readPage, follow, markRead, markAllRead })
  const items = state.page?.items
  const before = state.page?.nextBefore
  const markingAny = marking !== undefined || bulkState === 'pending'
  const canMarkAll = state.status === 'ready' && !markingAny
    && (before !== undefined || items?.some(item => item.readAt === undefined) === true)
  const markAll = useCallback(() => { if (canMarkAll) void acknowledgeAll() }, [canMarkAll, acknowledgeAll])
  const retry = useMemo(() => state.status === 'failed' ? () => { void load(state.request) } : undefined, [load, state])
  const loadMore = useMemo(() => before === undefined ? undefined : () => { void load({ kind: 'more', before }) }, [before, load])

  return (
    <section className={css.panel} aria-labelledby={title}>
      <div className={css.content}>
        <header className={css.header}>
          <div>
            <h1 id={title}>{t('title')}</h1>
            <p>{t('summary')}</p>
          </div>
          <Button size="sm" variant="outline" aria-disabled={!canMarkAll} aria-busy={bulkState === 'pending' || undefined}
            onClick={markAll}>{t('markAllRead')}</Button>
        </header>
        {bulkState === 'failed' && <p className={css.error} role="alert">{t('markAllFailed')}</p>}
        {liveFailed && (
          <div className={css.notice}>
            <p role="alert">{t('liveFailed')}</p>
            <Button size="sm" variant="outline" onClick={restartFollow}>{t('retryLive')}</Button>
          </div>
        )}
        {items !== undefined && items.length > 0 && (
          <ul className={css.list} aria-label={t('list')} aria-busy={state.status === 'loading'}>
            {items.map((item) => {
              const key = inboxKey(item.id)
              return <InboxRow key={key} item={item} t={t} formats={formats} busy={markingAny}
                marking={marking === key} failed={markFailure === key} openSource={openSource}
                openSchedule={openSchedule} acknowledge={acknowledge} readDeliveryOutcome={readDeliveryOutcome} />
            })}
          </ul>
        )}
        {state.status === 'ready' && items?.length === 0 && <p className={css.notice} role="status">{t('empty')}</p>}
        {state.status === 'loading' && items === undefined && (
          <div className={css.skeleton} role="status" aria-label={t('loading')} aria-busy="true">
            <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
          </div>
        )}
        {state.status === 'failed' && (
          <div className={css.notice}>
            <p role="alert">{t('loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={retry}>{t('retry')}</Button>
          </div>
        )}
        {before !== undefined && state.status !== 'failed' && (
          <div className={css.notice}>
            <Button size="sm" variant="outline" disabled={state.status === 'loading'}
              onClick={loadMore}>{t('loadMore')}</Button>
          </div>
        )}
      </div>
    </section>
  )
}
