/** Recover the SDK's standalone notification stream without replaying tool requests. */
import { setTimeout as delay } from 'node:timers/promises'
import type { FetchLike } from '@modelcontextprotocol/client'
import type { ResolvedReconnectPolicy } from './connection.ts'

/**
 * Keep transient GET failures inside the lifetime of the current session.
 * @param request - Transport fetch, including any credential binding.
 * @param policy - Configured backoff bounds for this server.
 * @param lifetime - Aborted when the owning generation closes.
 * @param interrupted - Reports the first transient failure in a retry sequence.
 * @param restored - Reconcile changes missed while the stream was unavailable.
 * @returns A fetch implementation scoped to one transport generation.
 */
export function notificationFetch(
  request: FetchLike, policy: ResolvedReconnectPolicy, lifetime: AbortSignal,
  interrupted: () => void, restored: () => void,
): FetchLike {
  let opened = false
  return async (url, init) => {
    if (!policy.enabled || init?.method !== 'GET') return request(url, init)
    const signal = init.signal ? AbortSignal.any([lifetime, init.signal]) : lifetime
    let wait = policy.initialDelayMs
    let retrying = false
    for (;;) {
      signal.throwIfAborted()
      let response: Response | undefined
      try {
        response = await request(url, { ...init, signal })
      } catch (error) {
        signal.throwIfAborted()
        if (!(error instanceof TypeError)) throw error
      }
      if (response !== undefined) {
        if (response.status < 500) {
          if (response.ok && response.headers.get('content-type')?.startsWith('text/event-stream')) {
            if (opened || retrying) restored()
            opened = true
          }
          return response
        }
        await response.body?.cancel()
      }
      if (!retrying) interrupted()
      retrying = true
      await delay(wait, undefined, { signal, ref: false })
      wait = Math.min(policy.maxDelayMs, wait * 2)
    }
  }
}
