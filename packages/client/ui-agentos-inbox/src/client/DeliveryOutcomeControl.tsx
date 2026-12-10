/** Inspect the persisted turn for one employee notification. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ScheduleDeliveryOutcome } from '@deepseek-ai/dsh-schedule/client'
import type { EmployeeInboxScheduleId } from '../types.ts'
import css from './InboxPage.module.css'

/** Cancellable read for the saved delivery selected in the inbox. */
export type ReadDeliveryOutcome = (
  id: EmployeeInboxScheduleId, signal: AbortSignal,
) => Promise<ScheduleDeliveryOutcome | undefined>

type State = { readonly kind: 'loading' | 'failed' } | ScheduleDeliveryOutcome

/**
 * Show the recorded outcome without opening the destination conversation.
 * @param props - receipt identity, authorized read operation, and locale.
 * @returns A cancellable lookup with localized feedback.
 */
export function DeliveryOutcomeControl(props: PropsLocale<'employeeInbox'> & {
  readonly id: EmployeeInboxScheduleId
  readonly read: ReadDeliveryOutcome
}) {
  const { id, read, t } = props
  const pending = useRef<AbortController>(null)
  const [state, setState] = useState<State>()
  useEffect(() => () => { pending.current?.abort() }, [])

  const lookup = useCallback((): void => {
    if (pending.current !== null) return
    const controller = new AbortController()
    pending.current = controller
    setState({ kind: 'loading' })
    const readOutcome = async (): Promise<void> => {
      try {
        const outcome = await read(id, controller.signal)
        if (!controller.signal.aborted) setState(outcome ?? { kind: 'failed' })
      } catch (_error: unknown) {
        if (!controller.signal.aborted) setState({ kind: 'failed' })
      } finally {
        pending.current = null
      }
    }
    void readOutcome()
  }, [id, read])

  return <div className={css.outcome}>
    <Button size="sm" variant="outline" aria-disabled={state?.kind === 'loading' || undefined} onClick={lookup}>
      {t('outcome.lookup')}
    </Button>
    <p role="status">
      {state?.kind === 'loading' && t('outcome.loading')}
      {state?.kind === 'failed' && t('outcome.unavailable')}
      {state?.kind === 'unknown' && t('outcome.unknown')}
      {state?.kind === 'turn' && t(
        state.outcome === 'error' && state.failureReason !== undefined ? `outcome.${state.failureReason}` : `outcome.${state.outcome}`,
      )}
    </p>
  </div>
}
