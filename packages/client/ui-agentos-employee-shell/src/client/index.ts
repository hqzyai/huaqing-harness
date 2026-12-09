/** Register the employee personal center in the existing Settings dialog. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconUserOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createElement } from 'react'
import { EmployeeCenter, type EmployeeCenterInjected } from './EmployeeCenter.tsx'
import { en, zh } from './locales.ts'
import { loadEmployeeProfile } from './personal-center.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Employee personal center copy. */
    'agentos.employeeCenter': keyof typeof en
  }
}

const NS = 'agentos.employeeCenter'
const SECTION_ID = 'agentos-personal-center'

/** Required browser services for the employee Settings contribution. */
export const inject = ['slots', 'locale']

function EmployeeCenterIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return createElement(IconUserOutlineMedium, { size })
}

/**
 * Register localized personal-center content and its navigation icon.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'agentos-employee-shell: dictionaries')
  const t = ctx.locale.bind(NS)
  const injected: EmployeeCenterInjected = {
    load: signal => loadEmployeeProfile({ baseURI: document.baseURI, origin: window.location.origin }, signal),
    hooks: {
      language: {
        getSnapshot: () => ctx.locale.getLocale().active,
        subscribe: listener => ctx.locale.subscribe(listener),
      },
    },
  }
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: SECTION_ID,
    order: 5,
    locale: NS,
    label: () => t('title'),
    inject: () => injected,
  }, EmployeeCenter))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: SECTION_ID,
  }, EmployeeCenterIcon))
}
