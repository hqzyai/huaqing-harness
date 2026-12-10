/** Present the employee's current CNY budget status in the composer and Settings. */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './locales.ts'
import type { EmployeeProfile, ReadEmployeeProfile } from './personal-center.ts'
import { useEmployeeProfile } from './use-employee-profile.ts'
import css from './EmployeeCenter.module.css'

const WARNING_RATIO = 0.95

type BudgetNoticeLocale = PropsLocale<'agentos.employeeCenter'>

/** Actions and visible Settings availability for the composer notice. */
export interface ComposerBudgetNoticeInjected {
  load: ReadEmployeeProfile
  openPersonalCenter(): void
  hooks: { settingsNavigation: HostObservable<boolean> }
}

/** The warning derived from the validated monthly budget.
 * @param props - the monthly budget, locale, placement, and optional Settings action.
 * @returns a notice for a finite budget close to or at its limit.
 */
export function BudgetNotice({ budget, t, composer, viewUsage }: BudgetNoticeLocale & {
  budget: EmployeeProfile['budget']
  composer?: true
  viewUsage?: (() => void) | undefined
}) {
  if (budget.monthly_budget === null) return null
  const reached = budget.used_budget >= budget.monthly_budget
  if (!reached && budget.used_budget / budget.monthly_budget < WARNING_RATIO) return null
  return <div className={css.budgetNotice} data-composer-budget={composer} data-reached={reached}>
    <span role="status">{t(reached ? 'budgetReached' : 'budgetApproaching')}</span>
    {viewUsage !== undefined && <Button size="sm" variant="ghost" aria-haspopup="dialog" onClick={viewUsage}>
      {t('viewUsage')}
    </Button>}
  </div>
}

/** Show an employee budget notice only when the active Dashboard read succeeds.
 * @param props - the profile read, Settings navigation, and locale.
 * @returns a composer notice when the budget is close to or at its limit.
 */
export function ComposerBudgetNotice({
  load, openPersonalCenter, useSettingsNavigation, t,
}: BudgetNoticeLocale & InjectFace<ComposerBudgetNoticeInjected>) {
  const canOpenSettings = useSettingsNavigation(value => value)
  const { state } = useEmployeeProfile(load)
  if (state.status !== 'ready') return null
  return <BudgetNotice
    budget={state.profile.budget} t={t} composer viewUsage={canOpenSettings ? openPersonalCenter : undefined}
  />
}
