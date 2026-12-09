/** Present the employee's current CNY budget status in the composer and Settings. */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './locales.ts'
import type { EmployeeProfile, ReadEmployeeProfile } from './personal-center.ts'
import { useEmployeeProfile } from './use-employee-profile.ts'
import css from './EmployeeCenter.module.css'

const WARNING_RATIO = 0.95

type BudgetNoticeLocale = PropsLocale<'agentos.employeeCenter'>

/** The warning derived from the validated monthly budget.
 * @param props - the authoritative monthly figures and locale for the visible surface.
 * @returns a notice for a finite budget close to or at its limit.
 */
export function BudgetNotice({ budget, t }: BudgetNoticeLocale & { budget: EmployeeProfile['budget'] }) {
  if (budget.monthly_budget === null) return null
  const reached = budget.used_budget >= budget.monthly_budget
  if (!reached && budget.used_budget / budget.monthly_budget < WARNING_RATIO) return null
  return <p className={css.budgetNotice} data-reached={reached} role="status">
    {t(reached ? 'budgetReached' : 'budgetApproaching')}
  </p>
}

/** Show an employee budget notice only when the active Dashboard read succeeds.
 * @param props - the plugin's shared profile operation and current locale.
 * @returns a composer notice when the budget is close to or at its limit.
 */
export function ComposerBudgetNotice({ load, t }: BudgetNoticeLocale & { load: ReadEmployeeProfile }) {
  const { state } = useEmployeeProfile(load)
  return state.status === 'ready' ? <BudgetNotice budget={state.profile.budget} t={t} /> : null
}
