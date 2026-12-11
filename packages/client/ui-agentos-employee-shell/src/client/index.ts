/** Register the employee home greeting and Personal center. */
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconUserOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createElement } from 'react'
import { ComposerBudgetNotice, type ComposerBudgetNoticeInjected } from './BudgetNotice.tsx'
import { EmployeeCenter, type EmployeeCenterInjected } from './EmployeeCenter.tsx'
import type {} from '@deepseek-ai/dsh-client-ui-shortcuts/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import { EmployeeMenu } from './EmployeeMenu.tsx'
import { signOutEmployee } from './sign-out.ts'
import { EmployeeGreeting } from './EmployeeGreeting.tsx'
import { en, zh } from './locales.ts'
import { loadEmployeeProfile, shareEmployeeProfileRead } from './personal-center.ts'

const NS = 'agentos.employeeCenter'
const SECTION_ID = 'agentos-personal-center'

/** Required browser services for the employee home and Settings contributions. */
export const inject = ['slots', 'locale']

function EmployeeCenterIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return createElement(IconUserOutlineMedium, { size })
}

/**
 * Register the localized home greeting, Personal center, and its navigation icon.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'agentos-employee-shell: dictionaries')
  const t = ctx.locale.bind(NS)
  const load = shareEmployeeProfileRead(signal => loadEmployeeProfile({
    baseURI: document.baseURI, origin: window.location.origin,
  }, signal))
  const injected: EmployeeCenterInjected = {
    load,
    hooks: {
      language: {
        getSnapshot: () => ctx.locale.getLocale().active,
        subscribe: listener => ctx.locale.subscribe(listener),
      },
    },
  }
  ctx.slots.inject('conversation.hero.headline', () => ctx.slots.register({
    name: 'conversation.hero.headline',
    locale: NS,
    inject: () => ({ load }),
  }, EmployeeGreeting))
  const shortcut = createSnapshotStore<ShortcutCatalogEntry | undefined>(undefined)
  ctx.inject(['shortcutReference', 'shortcuts'], (scope) => {
    const update = () => {
      shortcut.set(scope.shortcuts.catalog.getSnapshot().find(row => row.id === 'shortcuts.open'))
    }
    scope.effect(() => {
      update()
      const unsubscribe = scope.shortcuts.catalog.subscribe(update)
      return () => { unsubscribe(); shortcut.set(undefined) }
    }, 'agentos-employee-shell: shortcut reference binding')
  })
  ctx.slots.inject('settings.launcher', () => ctx.slots.register({
    name: 'settings.launcher', locale: NS,
    inject: () => ({
      load, hooks: { ...injected.hooks, shortcut },
      openShortcuts: () => ctx.get('shortcutReference')?.open(), signOut: signOutEmployee,
    }),
  }, EmployeeMenu))
  const settingsNavigation = createSnapshotStore(false)
  ctx.inject(['settingsNavigation'], (scope) => {
    scope.effect(() => {
      settingsNavigation.set(true)
      return () => { settingsNavigation.set(false) }
    }, 'agentos-employee-shell: Settings navigation presence')
  })
  const budgetNotice: ComposerBudgetNoticeInjected = {
    load,
    hooks: { settingsNavigation },
    openPersonalCenter: () => { ctx.get('settingsNavigation')?.openSection(SECTION_ID) },
  }
  ctx.slots.inject('conversation.composer.notice', () => ctx.slots.register({
    name: 'conversation.composer.notice',
    id: 'agentos-monthly-budget',
    locale: NS,
    inject: () => budgetNotice,
  }, ComposerBudgetNotice))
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
