/** Greeting for the standalone employee New Session home. */
import type { HeroHeadlineOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ReadEmployeeProfile } from './personal-center.ts'
import { useEmployeeProfile } from './use-employee-profile.ts'

/** Headline content and the Dashboard read supplied by the employee plugin. */
export type EmployeeGreetingProps = HeroHeadlineOwnerProps & PropsLocale<'agentos.employeeCenter'> & {
  readonly load: ReadEmployeeProfile
}

/**
 * Greet the employee by the Dashboard display name when available.
 * @param props - the standard headline, Dashboard read, and localized greeting.
 * @returns headline text for the standalone home.
 */
export function EmployeeGreeting({ defaultHeadline, load, t }: EmployeeGreetingProps): string {
  const { state } = useEmployeeProfile(load)
  const name = state.status === 'ready' ? state.profile.user.display_name.trim() : ''
  return name === '' ? defaultHeadline : t('greeting', { name })
}
