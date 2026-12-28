/** A Dashboard profile read with the lifetime of the visible view. */
import { useEffect, useReducer, useState } from 'react'
import type { EmployeeProfileResult, ReadEmployeeProfile } from './personal-center.ts'

type ReadState = EmployeeProfileResult | { readonly status: 'loading' }
const LOADING: ReadState = { status: 'loading' }

/**
 * Read the profile while its consumer is mounted and the browser page is visible.
 * A refresh keeps the last successful result for the same visible Dashboard until the next reply.
 * @param load - the shared Dashboard profile operation.
 * @returns the current read state and an action that starts a fresh request.
 */
export function useEmployeeProfile(load: ReadEmployeeProfile): {
  state: ReadState
  retry: () => void
} {
  const [read, setRead] = useState<{ load: ReadEmployeeProfile; result: EmployeeProfileResult }>()
  const [attempt, retry] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    let request: AbortController | undefined

    const pause = (): void => {
      request?.abort()
      request = undefined
      setRead(undefined)
    }

    const sync = (): void => {
      if (document.visibilityState === 'hidden') {
        pause()
        return
      }
      if (request !== undefined) return
      const current = new AbortController()
      request = current
      setRead(previous => previous?.load === load && previous.result.status === 'ready' ? previous : undefined)
      void load(current.signal).then((result) => {
        if (!current.signal.aborted) setRead({ load, result })
      })
    }

    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', pause)
    window.addEventListener('pageshow', sync)
    sync()
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('pageshow', sync)
    }
  }, [attempt, load])

  return { state: read?.load === load ? read.result : LOADING, retry }
}
