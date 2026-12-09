/** The browser sends personal-center reads only to the current Dashboard mount. */
import { afterEach, expect, it, vi } from 'vitest'
import { loadEmployeeProfile, shareEmployeeProfileRead, type EmployeeProfileResult } from '../src/client/personal-center.ts'
import { profile } from './fixtures.ts'

const origin = 'https://staff.example.test'
const baseURI = origin + '/gateway/api/agent-instances/instance-id/web/?opaque=1'

afterEach(() => { vi.unstubAllGlobals() })

it('shares one pending Dashboard request until its last reader is cancelled', async () => {
  const pending = Promise.withResolvers<EmployeeProfileResult>()
  const load = vi.fn<(signal: AbortSignal) => Promise<EmployeeProfileResult>>()
    .mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ status: 'expired' })
  const shared = shareEmployeeProfileRead(load)
  const greeting = new AbortController()
  const composer = new AbortController()
  const first = shared(greeting.signal)
  const second = shared(composer.signal)
  expect(load).toHaveBeenCalledTimes(1)

  greeting.abort()
  expect(await first).toEqual({ status: 'unavailable' })
  expect(load.mock.calls[0]?.[0].aborted).toBe(false)

  composer.abort()
  expect(await second).toEqual({ status: 'unavailable' })
  expect(load.mock.calls[0]?.[0].aborted).toBe(true)
  pending.resolve({ status: 'unavailable' })

  expect(await shared(new AbortController().signal)).toEqual({ status: 'expired' })
  expect(load).toHaveBeenCalledTimes(2)
})

it('skips cancelled readers and clears a failed shared request before retry', async () => {
  const load = vi.fn<(signal: AbortSignal) => Promise<EmployeeProfileResult>>()
    .mockRejectedValueOnce(new TypeError('Dashboard disconnected')).mockResolvedValueOnce({ status: 'expired' })
  const shared = shareEmployeeProfileRead(load)
  await expect(shared(AbortSignal.abort())).resolves.toEqual({ status: 'unavailable' })
  expect(load).not.toHaveBeenCalled()
  await expect(shared(new AbortController().signal)).resolves.toEqual({ status: 'unavailable' })
  await expect(shared(new AbortController().signal)).resolves.toEqual({ status: 'expired' })
  expect(load).toHaveBeenCalledTimes(2)
})

it('keeps the instance and reverse-proxy path and uses only browser credentials', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json(profile))
  vi.stubGlobal('fetch', send)
  const { signal } = new AbortController()

  expect(await loadEmployeeProfile({ baseURI, origin }, signal)).toMatchObject({
    status: 'ready', profile: { user: { display_name: 'Lin Chen' }, budget: { used_budget: 27.5 } },
  })
  expect(send).toHaveBeenCalledExactlyOnceWith(
    new URL('/gateway/api/agent-instances/instance-id/web/api/agentos/me', origin),
    { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal },
  )
})

it.each([
  'https://elsewhere.example.test/api/agent-instances/instance-id/web/',
  'https://name:password@staff.example.test/api/agent-instances/instance-id/web/',
  'https://:password@staff.example.test/api/agent-instances/instance-id/web/',
  'https://staff.example.test/api/agent-instances/instance-id/web',
  'https://staff.example.test/workspaces/',
  'not a URL',
])('does not read personal data from %s', async (invalidBaseURI) => {
  const send = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', send)
  expect(await loadEmployeeProfile({ baseURI: invalidBaseURI, origin }, new AbortController().signal))
    .toEqual({ status: 'unavailable' })
  expect(send).not.toHaveBeenCalled()
})

it('identifies an expired employee session without reading the server error body', async () => {
  const response = new Response('private diagnostic', { status: 401 })
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response))
  expect(await loadEmployeeProfile({ baseURI, origin }, new AbortController().signal))
    .toEqual({ status: 'expired' })
  expect(response.bodyUsed).toBe(false)
})

it('keeps a null monthly limit and missing department', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    ...profile,
    department: null,
    budget: { ...profile.budget, monthly_budget: null, remaining_budget: null, usage_ratio: null },
  })))
  expect(await loadEmployeeProfile({ baseURI, origin }, new AbortController().signal)).toMatchObject({
    status: 'ready', profile: { department: null, budget: { monthly_budget: null, remaining_budget: null } },
  })
})

it.each([
  () => new Response('gateway budget unavailable', { status: 503 }),
  () => new Response('<!doctype html>'),
  () => Response.json({ ...profile, contract_version: 2 }),
  () => Response.json({ ...profile, budget: { ...profile.budget, reset_at: 'invalid' } }),
  () => Response.json({ ...profile, budget: { ...profile.budget, currency: 'USD' } }),
  () => Object.defineProperty(Response.json(profile), 'redirected', { value: true }),
])('returns a retryable state for an unusable response', async (response) => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response()))
  expect(await loadEmployeeProfile({ baseURI, origin }, new AbortController().signal))
    .toEqual({ status: 'unavailable' })
})

it('returns a retryable state after a transport failure', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')))
  expect(await loadEmployeeProfile({ baseURI, origin }, new AbortController().signal))
    .toEqual({ status: 'unavailable' })
})

it('refuses an unsupported scheme even when it matches the supplied origin', async () => {
  const send = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', send)
  const base = new URL('ftp://staff.example.test/api/agent-instances/instance-id/web/')
  expect(await loadEmployeeProfile({ baseURI: base.href, origin: base.origin }, new AbortController().signal))
    .toEqual({ status: 'unavailable' })
  expect(send).not.toHaveBeenCalled()
})
