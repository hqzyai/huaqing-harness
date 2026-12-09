// @vitest-environment jsdom
/** The employee entry's contributions follow its Client plugin lifetime. */
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply as applyRenderer } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { resolveSlotLabel, type StandardSourceBinding } from '@deepseek-ai/dsh-client-ui-slots/client'
import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import { apply as hostApply } from '../src/index.ts'
import { en, zh } from '../src/client/locales.ts'
import { profile } from './fixtures.ts'

const SECTION = 'agentos-personal-center'
const STANDARD_HEADLINE = 'Huaqing Harness'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('provides an inert Host entry for the Client plugin', () => {
  expect(hostApply).not.toThrow()
})

it('shares the Dashboard read across the greeting, composer, and Settings', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const withBudgetUsed = (used: number) => Response.json({
    ...profile, budget: { ...profile.budget, used_budget: used, monthly_budget: 100, remaining_budget: 100 - used },
  })
  const send = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => withBudgetUsed(95))
    .mockImplementationOnce(async () => withBudgetUsed(100))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', send)
  const base = new URL('/gateway/api/agent-instances/employee/web/', window.location.origin)
  vi.spyOn(document, 'baseURI', 'get').mockReturnValue(base.href)

  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin({ apply: applyRenderer }).await()
  const noSession: StandardSourceBinding = { key: undefined, hooks: {}, keyedHooks: {}, props: {} }
  const sessionSource = { getSnapshot: () => noSession, subscribe: () => () => {} }
  ctx.slots.installScope('session', { current: sessionSource, bindingSource: () => sessionSource })
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  ctx.slots.installLocale(locale)
  ctx.slots.register({
    name: 'root',
    children: {
      'conversation.hero.headline': { kind: 'single', scope: 'root' },
      'conversation.composer.notice': { kind: 'list', scope: 'root' },
      'settings.section': { kind: 'list', scope: 'root' },
      'settings.section.icon': { kind: 'list', scope: 'root', inline: true },
    },
  }, ({ renderSlot }) => <>
    {renderSlot('conversation.hero.headline', { defaultHeadline: STANDARD_HEADLINE }, { fallback: STANDARD_HEADLINE })}
    <div aria-label="Main composer">{renderSlot('conversation.composer.notice', {})}</div>
    <nav aria-label="Settings navigation">
      {renderSlot('settings.section.icon', { size: 20, active: true }, { only: SECTION })}
    </nav>
    {renderSlot('settings.section', { close: () => {} }, { only: SECTION })}
  </>)

  const employee = ctx.plugin({ inject: [...inject], apply })
  await employee.await()
  const section = ctx.slots.entries('settings.section')[0]
  expect(section?.options).toMatchObject({ id: SECTION, order: 5 })
  expect(resolveSlotLabel(section?.options.label)).toBe('Personal center')
  const view = render(<>{ctx.slots.renderSlot('root', {})}</>)
  onTestFinished(() => { view.unmount() })

  expect(await screen.findByText('Hello, Lin Chen')).toBeTruthy()
  expect(screen.getAllByText(en.budgetApproaching)).toHaveLength(2)
  expect(screen.getByRole('heading', { name: 'Personal center' })).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Settings navigation' }).querySelector('svg')?.getAttribute('width')).toBe('20')
  expect(send).toHaveBeenCalledTimes(1)
  for (const [url, options] of send.mock.calls) {
    expect(url).toEqual(new URL('api/agentos/me', base))
    expect(options).toMatchObject({ credentials: 'same-origin', cache: 'no-store' })
  }

  act(() => { locale.setLocale('zh') })
  expect(screen.getByText('你好，Lin Chen')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '个人中心' })).toBeTruthy()
  expect(screen.getAllByText(zh.budgetApproaching)).toHaveLength(2)
  expect(resolveSlotLabel(section?.options.label)).toBe('个人中心')
  expect(send).toHaveBeenCalledTimes(1)

  function showAgain(): void {
    visibility.mockReturnValue('hidden')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    visibility.mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  }

  showAgain()
  expect(await screen.findAllByText(zh.budgetReached)).toHaveLength(2)
  expect(send).toHaveBeenCalledTimes(2)

  showAgain()
  expect(await screen.findByText(zh.unavailable)).toBeTruthy()
  expect(screen.queryByText(zh.budgetReached)).toBeNull()
  expect(send).toHaveBeenCalledTimes(3)

  await act(async () => { await employee.dispose() })
  expect(screen.getByText(STANDARD_HEADLINE)).toBeTruthy()
  expect(ctx.slots.entries('conversation.composer.notice')).toHaveLength(0)
  expect(screen.queryByRole('heading', { name: '个人中心' })).toBeNull()
  expect(screen.getByRole('navigation', { name: 'Settings navigation' }).querySelector('svg')).toBeNull()
})
