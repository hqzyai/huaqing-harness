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

it('renders the contributed greeting and Settings, then removes both when the plugin unloads', async () => {
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(profile))
  vi.stubGlobal('fetch', send)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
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
      'settings.section': { kind: 'list', scope: 'root' },
      'settings.section.icon': { kind: 'list', scope: 'root', inline: true },
    },
  }, ({ renderSlot }) => <>
    {renderSlot('conversation.hero.headline', { defaultHeadline: STANDARD_HEADLINE }, { fallback: STANDARD_HEADLINE })}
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
  onTestFinished(() => view.unmount())

  expect(await screen.findByText('Hello, Lin Chen')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Personal center' })).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Settings navigation' }).querySelector('svg')?.getAttribute('width')).toBe('20')
  expect(send).toHaveBeenCalledTimes(2)
  for (const [url, options] of send.mock.calls) {
    expect(url).toEqual(new URL('api/agentos/me', base))
    expect(options).toMatchObject({ credentials: 'same-origin', cache: 'no-store' })
  }

  act(() => { locale.setLocale('zh') })
  expect(screen.getByText('你好，Lin Chen')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '个人中心' })).toBeTruthy()
  expect(resolveSlotLabel(section?.options.label)).toBe('个人中心')
  expect(send).toHaveBeenCalledTimes(2)

  await act(async () => { await employee.dispose() })
  expect(screen.getByText(STANDARD_HEADLINE)).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '个人中心' })).toBeNull()
  expect(screen.getByRole('navigation', { name: 'Settings navigation' }).querySelector('svg')).toBeNull()
  for (const [, options] of send.mock.calls) expect(options?.signal?.aborted).toBe(true)
})
