// @vitest-environment jsdom
/** The home greeting follows the visible Dashboard identity. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EmployeeGreeting, type EmployeeGreetingProps } from '../src/client/EmployeeGreeting.tsx'
import { en, zh } from '../src/client/locales.ts'
import type { EmployeeProfileResult } from '../src/client/personal-center.ts'
import { profile } from './fixtures.ts'

const DEFAULT_TITLE = 'Huaqing Harness'
const ready: EmployeeProfileResult = {
  status: 'ready',
  profile: { ...profile, contract_version: 1, budget: { ...profile.budget, currency: 'CNY' } },
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderGreeting(load: EmployeeGreetingProps['load'], messages = en) {
  return render(<EmployeeGreeting
    defaultHeadline={DEFAULT_TITLE}
    load={load}
    t={(_key, params) => messages.greeting.replace('{name}', String(params?.name))}
  />)
}

it('greets the employee in the active locale after the profile arrives', async () => {
  const reply = Promise.withResolvers<EmployeeProfileResult>()
  renderGreeting(() => reply.promise, zh)
  expect(screen.getByText(DEFAULT_TITLE)).toBeTruthy()

  reply.resolve(ready)
  expect(await screen.findByText('你好，Lin Chen')).toBeTruthy()
  expect(screen.queryByText(DEFAULT_TITLE)).toBeNull()
  expect(screen.queryByText(profile.user.email)).toBeNull()
})

it.each([{ status: 'expired' }, { status: 'unavailable' }] satisfies EmployeeProfileResult[])(
  'keeps the standard headline when the employee profile is $status',
  async (result) => {
    await act(async () => { renderGreeting(async () => result) })
    expect(screen.getByText(DEFAULT_TITLE)).toBeTruthy()
  },
)

it('keeps the standard headline when no display name is available', async () => {
  await act(async () => {
    renderGreeting(async () => ({ status: 'ready', profile: {
      ...ready.profile,
      user: { ...profile.user, display_name: '   ' },
    } }))
  })
  expect(screen.getByText(DEFAULT_TITLE)).toBeTruthy()
})

it('removes the name while hidden and rechecks the current profile when shown', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const load = vi.fn<EmployeeGreetingProps['load']>()
    .mockResolvedValueOnce(ready).mockResolvedValueOnce({ status: 'expired' })
  renderGreeting(load)
  expect(await screen.findByText('Hello, Lin Chen')).toBeTruthy()

  visibility.mockReturnValue('hidden')
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(load.mock.calls[0]?.[0].aborted).toBe(true)
  expect(screen.getByText(DEFAULT_TITLE)).toBeTruthy()
  expect(screen.queryByText('Hello, Lin Chen')).toBeNull()

  visibility.mockReturnValue('visible')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(load).toHaveBeenCalledTimes(2)
  expect(screen.getByText(DEFAULT_TITLE)).toBeTruthy()
})
