/** Revoke the employee's browser session through the A-side authentication service. */
import { employeeMount } from './personal-center.ts'

/** Return the employee to the A-side login page after the server confirms revocation. */
export async function signOutEmployee(): Promise<void> {
  const base = employeeMount({ baseURI: document.baseURI, origin: location.origin })
  if (!base) throw new Error('Employee instance mount unavailable')
  const response = await fetch(new URL('../../../auth/logout', base), {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
  })
  if (!response.ok || (await response.json())?.status !== 'ok') throw new Error('Employee sign-out failed')
  window.location.replace(new URL('/app/client/login', base.origin).href)
}
