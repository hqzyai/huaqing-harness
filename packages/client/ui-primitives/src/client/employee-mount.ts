/**
 * Resolve the current employee instance Web mount for same-origin navigation and Dashboard requests.
 * @param source - document base URI and browser origin. Defaults to the current document.
 * @returns the validated same-origin mount or undefined outside an employee instance.
 */
export function employeeMount(source?: { baseURI: string; origin: string }): URL | undefined {
  if (!source && typeof document === 'undefined') return
  const { baseURI, origin } = source ?? { baseURI: document.baseURI, origin: location.origin }
  const base = URL.parse(baseURI)
  if (base && base.origin === origin && !base.username && !base.password
    && ['https:', 'http:'].includes(base.protocol) && /\/agent-instances\/[^/]+\/web\/$/u.test(base.pathname)) return base
}
