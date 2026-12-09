/** Employee Settings section with a read that follows the visible page lifetime. */
import { useEffect, useId, useReducer, useState } from 'react'
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './locales.ts'
import type { EmployeeProfile, EmployeeProfileResult } from './personal-center.ts'
import css from './EmployeeCenter.module.css'

/** Employee Center dependencies supplied by its Settings registration. */
export interface EmployeeCenterInjected {
  /** Read personal data while the current view is visible. */
  load: (signal: AbortSignal) => Promise<EmployeeProfileResult>
  hooks: {
    language: {
      getSnapshot(): string
      subscribe(listener: () => void): () => void
    }
  }
}

/** Slot input for the registered Settings section. */
export type EmployeeCenterProps = PropsLocale<'agentos.employeeCenter'> & InjectFace<EmployeeCenterInjected>

type ReadState = EmployeeProfileResult | { readonly status: 'loading' }
const LOADING: ReadState = { status: 'loading' }

function useProfile(load: EmployeeCenterInjected['load']) {
  const [state, setState] = useState<ReadState>(LOADING)
  const [attempt, retry] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    let request: AbortController | undefined

    const pause = (): void => {
      request?.abort()
      request = undefined
      setState(LOADING)
    }

    const sync = (): void => {
      if (document.visibilityState === 'hidden') {
        pause()
        return
      }
      if (request !== undefined) return
      const current = new AbortController()
      request = current
      setState(LOADING)
      void load(current.signal).then((result) => {
        if (!current.signal.aborted) setState(result)
      })
    }

    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', pause)
    window.addEventListener('pageshow', sync)
    sync()
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('pageshow', sync)
    }
  }, [attempt, load])

  return { state, retry }
}

function ProfileDetails({ profile, language, t }: {
  profile: EmployeeProfile
  language: string
  t: EmployeeCenterProps['t']
}) {
  const { user, department, budget } = profile
  const amount = new Intl.NumberFormat(language, { style: 'currency', currency: budget.currency })
  const period = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const reset = new Intl.DateTimeFormat(language, {
    timeZone: 'Asia/Shanghai', timeZoneName: 'short',
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })

  return <>
    <div className={css.group}>
      <h3>{t('identity')}</h3>
      <dl className={css.card}>
        <div><dt>{t('name')}</dt><dd>{user.display_name}</dd></div>
        <div><dt>{t('email')}</dt><dd>{user.email}</dd></div>
        <div><dt>{t('department')}</dt><dd>{department?.name ?? t('unassigned')}</dd></div>
      </dl>
    </div>
    <div className={css.group}>
      <h3>{t('budget')}</h3>
      <dl className={css.card}>
        <div><dt>{t('period')}</dt><dd>{period.format(new Date(`${budget.period}-01T00:00:00Z`))}</dd></div>
        <div><dt>{t('used')}</dt><dd>{amount.format(budget.used_budget)}</dd></div>
        <div><dt>{t('limit')}</dt><dd>{budget.monthly_budget === null ? t('unlimited') : amount.format(budget.monthly_budget)}</dd></div>
        <div><dt>{t('remaining')}</dt><dd>{budget.remaining_budget === null ? t('unlimited') : amount.format(budget.remaining_budget)}</dd></div>
        <div><dt>{t('reset')}</dt><dd><time dateTime={budget.reset_at}>{reset.format(new Date(budget.reset_at))}</time></dd></div>
      </dl>
    </div>
  </>
}

/**
 * Render identity and monthly budget inside the selected Settings section.
 * @param props - the section's locale, request operation, and active language.
 * @returns the personal center with local loading and recovery states.
 */
export function EmployeeCenter({ load, useLanguage, t }: EmployeeCenterProps) {
  const title = useId()
  const language = useLanguage(value => value)
  const { state, retry } = useProfile(load)

  return (
    <section className={css.section} aria-labelledby={title}>
      <h2 id={title}>{t('title')}</h2>
      {state.status === 'loading' && (
        <div className={css.loading} role="status" aria-label={t('loading')}><StateDot state="ongoing" /></div>
      )}
      {state.status === 'expired' && <p className={css.notice} role="alert">{t('expired')}</p>}
      {state.status === 'unavailable' && (
        <div className={css.recovery}>
          <p className={css.notice} role="alert">{t('unavailable')}</p>
          <Button variant="outline" size="sm" onClick={retry}>{t('retry')}</Button>
        </div>
      )}
      {state.status === 'ready' && <ProfileDetails profile={state.profile} language={language} t={t} />}
    </section>
  )
}
