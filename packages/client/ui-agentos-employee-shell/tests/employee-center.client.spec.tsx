// @vitest-environment jsdom
/** Employee Settings exposes private profile data only for the live section. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ComposerBudgetNotice } from '../src/client/BudgetNotice.tsx'
import { EmployeeCenter, type EmployeeCenterProps } from '../src/client/EmployeeCenter.tsx'
import { EmployeeMenu } from '../src/client/EmployeeMenu.tsx'
import { en, zh } from '../src/client/locales.ts'
import type { EmployeeProfile, EmployeeProfileResult } from '../src/client/personal-center.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const profile: EmployeeProfile = {
  contract_version: 1,
  user: { display_name: 'Lin Chen', email: 'lin@example.test' },
  department: { name: 'Finance' },
  budget: {
    currency: 'CNY',
    period: '2026-12',
    used_budget: 27.5,
    monthly_budget: 120,
    remaining_budget: 92.5,
    reset_at: '2026-12-31T16:00:00+00:00',
  },
}
const ready: EmployeeProfileResult = { status: 'ready', profile }

function renderCenter(load: EmployeeCenterProps['load'], language = 'en-US') {
  const messages: Readonly<Record<string, string>> = language === 'zh' ? zh : en
  return render(<EmployeeCenter load={load}
    useLanguage={select => select(language)} t={key => messages[key] ?? key} />)
}

function employeeMenu(load: EmployeeCenterProps['load']) {
  const messages: Readonly<Record<string, string>> = en
  return <EmployeeMenu load={load} wide openSettings={vi.fn()}
    openShortcuts={vi.fn()} signOut={vi.fn()} useLanguage={select => select('en-US')}
    useShortcut={select => select(undefined)} t={key => messages[key] ?? key} />
}

it('keeps the first profile read when opening the menu before it completes', async () => {
  const first = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<EmployeeCenterProps['load']>().mockReturnValue(first.promise)
  render(employeeMenu(load))
  fireEvent.click(screen.getByRole('button', { name: en.menu }))
  expect(load).toHaveBeenCalledOnce()
  await act(async () => { first.resolve(ready) })
  expect(screen.getByText('Finance')).toBeTruthy()
  expect(screen.getByRole('menu')).toBeTruthy()
})

it.each(['expired', 'unavailable'] as const)('retains identity during refresh and drops it on %s', async (status) => {
  const refresh = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<EmployeeCenterProps['load']>().mockResolvedValueOnce(ready).mockReturnValueOnce(refresh.promise)
  render(employeeMenu(load))
  fireEvent.click(await screen.findByText('Finance'))
  expect(screen.getByText('Lin Chen')).toBeTruthy()
  expect(screen.getByText(en.usage)).toBeTruthy()
  await act(async () => { refresh.resolve({ status }) })
  expect(screen.getByRole('button', { name: en.menu }).getAttribute('aria-expanded')).toBe('true')
  expect(screen.queryByText('Finance')).toBeNull()
  expect(screen.queryByText(en.usage)).toBeNull()
  expect(screen.queryByText(en.retry) !== null).toBe(status === 'unavailable')
})

it('clears employee details when the page hides or the profile source changes', async () => {
  const refresh = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<EmployeeCenterProps['load']>().mockResolvedValueOnce(ready)
    .mockReturnValueOnce(refresh.promise).mockResolvedValueOnce(ready)
  const view = render(employeeMenu(load))
  fireEvent.click(await screen.findByText('Finance'))
  act(() => { window.dispatchEvent(new Event('pagehide')) })
  expect(screen.queryByText('Finance')).toBeNull()
  await act(async () => { refresh.resolve(ready) })
  expect(screen.queryByText('Lin Chen')).toBeNull()
  act(() => { window.dispatchEvent(new Event('pageshow')) })
  expect(await screen.findByText('Finance')).toBeTruthy()
  const next = Promise.withResolvers<EmployeeProfileResult>()
  view.rerender(employeeMenu(() => next.promise))
  expect(screen.queryByText('Finance')).toBeNull()
  await act(async () => { next.resolve({ status: 'expired' }) })
})

it('shows the returned identity and monetary budget', async () => {
  renderCenter(vi.fn().mockResolvedValue(ready))
  expect(await screen.findByText('Lin Chen')).toBeTruthy()
  expect(screen.getByText('lin@example.test')).toBeTruthy()
  expect(screen.getByText('Finance')).toBeTruthy()
  expect(screen.getByText('December 2026')).toBeTruthy()
  expect(screen.getByText('CN¥27.50')).toBeTruthy()
  expect(screen.getByText('CN¥120.00')).toBeTruthy()
  expect(screen.getByText('CN¥92.50')).toBeTruthy()
  expect(document.querySelector('time')?.dateTime).toBe(profile.budget.reset_at)
})

it('shows the unlimited state and unassigned department in Chinese', async () => {
  const uncapped: EmployeeProfile = {
    ...profile,
    department: null,
    budget: { ...profile.budget, monthly_budget: null, remaining_budget: null },
  }
  renderCenter(vi.fn().mockResolvedValue({ status: 'ready', profile: uncapped }), 'zh')
  expect(await screen.findByText(zh.unassigned)).toBeTruthy()
  expect(screen.getAllByText(zh.unlimited)).toHaveLength(2)
  expect(screen.queryByText(zh.budgetApproaching)).toBeNull()
  expect(screen.queryByText(zh.budgetReached)).toBeNull()
})

it.each([
  { used: 94.99, limit: 100, message: undefined },
  { used: 95, limit: 100, message: en.budgetApproaching },
  { used: 99.99, limit: 100, message: en.budgetApproaching },
  { used: 100, limit: 100, message: en.budgetReached },
  { used: 101, limit: 100, message: en.budgetReached },
  { used: 0, limit: 0, message: en.budgetReached },
])('shows the monthly status when $used is used from a limit of $limit', async ({ used, limit, message }) => {
  const budget = { ...profile.budget, used_budget: used, monthly_budget: limit, remaining_budget: Math.max(0, limit - used) }
  renderCenter(async () => ({ status: 'ready', profile: { ...profile, budget } }))
  expect(await screen.findByText('Lin Chen')).toBeTruthy()
  expect(screen.queryByRole('status')?.textContent).toBe(message)
})

it('offers the composer usage action only while the Settings dialog is available', async () => {
  const budget = { ...profile.budget, monthly_budget: 120, used_budget: 120, remaining_budget: 0 }
  const messages: Readonly<Record<string, string>> = en
  const load = async (): Promise<EmployeeProfileResult> => ({ status: 'ready', profile: { ...profile, budget } })
  const openPersonalCenter = vi.fn()
  const composer = (available: boolean) => <ComposerBudgetNotice
    load={load} t={key => messages[key] ?? key} openPersonalCenter={openPersonalCenter}
    useSettingsNavigation={select => select(available)}
  />
  const view = render(composer(true))
  fireEvent.click(await screen.findByRole('button', { name: en.viewUsage }))
  expect(openPersonalCenter).toHaveBeenCalledOnce()
  expect(screen.getByRole('status').textContent).toBe(en.budgetReached)

  view.rerender(composer(false))
  expect(screen.queryByRole('button', { name: en.viewUsage })).toBeNull()
  expect(screen.getByRole('status').textContent).toBe(en.budgetReached)
})

it('asks the employee to reopen the workspace after expiration', async () => {
  renderCenter(vi.fn().mockResolvedValue({ status: 'expired' }))
  expect((await screen.findByRole('alert')).textContent).toBe(en.expired)
  expect(screen.queryByRole('button', { name: en.retry })).toBeNull()
})

it('retries a temporary read failure from the section', async () => {
  const load = vi.fn<EmployeeCenterProps['load']>()
    .mockResolvedValueOnce({ status: 'unavailable' }).mockResolvedValueOnce(ready)
  renderCenter(load)
  expect((await screen.findByRole('alert')).textContent).toBe(en.unavailable)
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByText('Lin Chen')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(2)
})

it('aborts while hidden, ignores a late reply, and starts fresh on return', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const pending = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<EmployeeCenterProps['load']>()
    .mockReturnValueOnce(pending.promise).mockResolvedValueOnce(ready)
  const view = renderCenter(load)
  const firstSignal = load.mock.calls[0]?.[0]

  visibility.mockReturnValue('hidden')
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(firstSignal?.aborted).toBe(true)
  await act(async () => {
    pending.resolve(ready)
    await pending.promise
  })
  expect(screen.queryByText('Lin Chen')).toBeNull()

  visibility.mockReturnValue('visible')
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(await screen.findByText('Lin Chen')).toBeTruthy()
  const secondSignal = load.mock.calls[1]?.[0]
  view.unmount()
  expect(secondSignal?.aborted).toBe(true)
})

it('starts without a request in a hidden tab', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const load = vi.fn<EmployeeCenterProps['load']>().mockResolvedValue(ready)
  renderCenter(load)
  expect(load).not.toHaveBeenCalled()
  visibility.mockReturnValue('visible')
  act(() => { window.dispatchEvent(new Event('pageshow')) })
  await waitFor(() => { expect(load).toHaveBeenCalledTimes(1) })
})

it('keeps one live read across duplicate page signals and cancels it when the page is suspended', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const pending = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<EmployeeCenterProps['load']>().mockReturnValue(pending.promise)
  const view = renderCenter(load)
  const first = load.mock.calls[0]?.[0]

  act(() => {
    window.dispatchEvent(new Event('pageshow'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(load).toHaveBeenCalledTimes(1)
  expect(first?.aborted).toBe(false)

  act(() => { window.dispatchEvent(new Event('pagehide')) })
  expect(first?.aborted).toBe(true)
  await act(async () => { pending.resolve(ready) })
  expect(screen.queryByText('Lin Chen')).toBeNull()

  view.unmount()
  act(() => { window.dispatchEvent(new Event('pageshow')) })
  expect(load).toHaveBeenCalledTimes(1)
})
