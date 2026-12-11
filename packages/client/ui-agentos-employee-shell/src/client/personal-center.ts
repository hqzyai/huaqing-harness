/** Same-origin read of the employee Dashboard's versioned personal center. */
import { z } from 'zod'

const amount = z.number().nonnegative()
const budgetFields = {
  currency: z.literal('CNY'),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  used_budget: amount,
  reset_at: z.iso.datetime({ offset: true }),
}

const profileSchema = z.object({
  contract_version: z.literal(1),
  user: z.object({
    display_name: z.string(),
    email: z.string(),
  }),
  department: z.object({ name: z.string() }).nullable(),
  budget: z.union([
    z.object({ ...budgetFields, monthly_budget: z.null(), remaining_budget: z.null() }),
    z.object({ ...budgetFields, monthly_budget: amount, remaining_budget: amount }),
  ]),
})

/** Dashboard data displayed by the active Personal center section. */
export type EmployeeProfile = z.infer<typeof profileSchema>

/** Accepted data or recovery state. Server response bodies are never surfaced as errors. */
export type EmployeeProfileResult =
  | { readonly status: 'ready'; readonly profile: EmployeeProfile }
  | { readonly status: 'expired' }
  | { readonly status: 'unavailable' }

/** Execute one Dashboard profile read for a visible employee surface. */
export type ReadEmployeeProfile = (signal: AbortSignal) => Promise<EmployeeProfileResult>

/** Share one pending profile read among the visible surfaces in a Client plugin.
 * @param load - the Dashboard read operation.
 * @returns an operation that releases the request when its last caller cancels.
 */
export function shareEmployeeProfileRead(load: ReadEmployeeProfile): ReadEmployeeProfile {
  type Pending = {
    readonly controller: AbortController
    readonly result: Promise<EmployeeProfileResult>
    readers: number
  }
  const unavailable: EmployeeProfileResult = { status: 'unavailable' }
  let inFlight: Pending | undefined

  return (signal) => {
    if (signal.aborted) return Promise.resolve(unavailable)
    if (inFlight === undefined) {
      const controller = new AbortController()
      inFlight = { controller, result: load(controller.signal).catch(() => unavailable), readers: 0 }
    }
    const pending = inFlight
    pending.readers++
    return new Promise((resolve) => {
      const release = (): void => {
        signal.removeEventListener('abort', cancel)
        if (--pending.readers === 0 && inFlight === pending) inFlight = undefined
      }
      const cancel = (): void => {
        release()
        if (pending.readers === 0) pending.controller.abort()
        resolve(unavailable)
      }
      signal.addEventListener('abort', cancel, { once: true })
      void pending.result.then((result) => {
        if (signal.aborted) return
        release()
        resolve(result)
      })
    })
  }
}

/**
 * Resolve the current employee instance Web mount before contacting AgentOS.
 * @param source - document base URI and current browser origin.
 * @returns the validated same-origin mount or undefined outside an employee instance.
 */
export function employeeMount(source: { baseURI: string; origin: string }): URL | undefined {
  const base = URL.parse(source.baseURI)
  if (base && base.origin === source.origin && !base.username && !base.password
    && ['https:', 'http:'].includes(base.protocol) && /\/agent-instances\/[^/]+\/web\/$/u.test(base.pathname)) return base
}

/**
 * Read the employee profile over the existing Dashboard session.
 * @param source - instance Web base URL and the current browser document origin.
 * @param signal - cancels the request and response read when its consumer closes or pauses.
 * @returns the validated identity and budget or a localized-recovery discriminant.
 */
export async function loadEmployeeProfile(
  source: { baseURI: string; origin: string },
  signal: AbortSignal,
): Promise<EmployeeProfileResult> {
  try {
    const base = employeeMount(source)
    if (!base) return { status: 'unavailable' }
    const endpoint = new URL('api/agentos/me', base)
    const response = await fetch(endpoint, {
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal,
    })
    if (response.redirected) return { status: 'unavailable' }
    if (response.status === 401) return { status: 'expired' }
    if (!response.ok) return { status: 'unavailable' }
    const profile = profileSchema.safeParse(await response.json())
    if (!profile.success) return { status: 'unavailable' }
    return { status: 'ready', profile: profile.data }
  } catch (_error: unknown) {
    return { status: 'unavailable' }
  }
}
