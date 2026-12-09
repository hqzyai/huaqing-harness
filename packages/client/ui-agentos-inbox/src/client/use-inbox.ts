/** Paged notifications and durable read acknowledgements for the mounted inbox. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  EmployeeInboxCursor, EmployeeInboxItem, EmployeeInboxListRequest, EmployeeInboxMessageId, EmployeeInboxPage,
} from '@deepseek-ai/dsh-client-ui-agentos-inbox/types'

/** Owner-authorized operations consumed by the visible notifications page. */
export interface InboxOperations {
  /** Fetch one page of durable notifications. */
  readonly readPage: (request: EmployeeInboxListRequest, signal: AbortSignal) => Promise<EmployeeInboxPage | undefined>
  /** Invalidate the list on stream opening, changes, and reconnection. */
  readonly follow: (signal: AbortSignal) => AsyncIterable<true>
  /** Persist read state and return the acknowledged timestamp. */
  readonly markRead: (id: EmployeeInboxMessageId, signal: AbortSignal) => Promise<number | undefined>
  /** Acknowledge a captured set of retained workspace notifications. */
  readonly markAllRead: (signal: AbortSignal) => Promise<number | undefined>
}

type ListRequest = { readonly kind: 'refresh' } | { readonly kind: 'more'; readonly before: EmployeeInboxCursor }
type ListState = {
  readonly page: EmployeeInboxPage | undefined
  readonly status: 'loading' | 'ready' | 'failed'
  readonly request: ListRequest
}

const REFRESH: ListRequest = { kind: 'refresh' }
const PAGE_SIZE = 20

/**
 * Keep each notification occurrence addressable without exposing its receipt.
 * @param id - the Host's stable message identity.
 * @returns its browser-local React key.
 */
export function inboxKey(id: EmployeeInboxMessageId): string {
  return id.kind === 'artifact'
    ? JSON.stringify([id.kind, id.sessionId, id.eventSeq, id.fileIndex])
    : JSON.stringify([id.kind, id.sessionId, id.messageId])
}

function mergePage(previous: EmployeeInboxPage | undefined, result: EmployeeInboxPage, append: boolean): EmployeeInboxPage {
  const existing = new Map(previous?.items.map(item => [inboxKey(item.id), item]))
  const items = append ? new Map(existing) : new Map<string, EmployeeInboxItem>()
  for (const item of result.items) {
    const key = inboxKey(item.id)
    const acknowledged = existing.get(key)?.readAt
    items.set(key, item.readAt === undefined && acknowledged !== undefined ? { ...item, readAt: acknowledged } : item)
  }
  return { ...result, items: [...items.values()] }
}

/**
 * Load notifications for the current view and preserve acknowledged reads across refreshes.
 * @param operations - the mounted inbox's authorized calls.
 * @returns current rows and recovery, paging, and acknowledgement actions.
 */
export function useInbox(operations: InboxOperations): {
  readonly state: ListState
  readonly liveFailed: boolean
  readonly marking: string | undefined
  readonly markFailure: string | undefined
  readonly bulkState: 'idle' | 'pending' | 'failed'
  readonly acknowledgeAll: () => Promise<void>
  readonly load: (request: ListRequest) => Promise<void>
  readonly restartFollow: () => void
  readonly acknowledge: (id: EmployeeInboxMessageId) => Promise<void>
} {
  const { readPage, follow, markRead, markAllRead } = operations
  const lifetime = useRef<AbortController | undefined>(undefined)
  const pendingList = useRef<AbortController | undefined>(undefined)
  const pendingMark = useRef<AbortController | undefined>(undefined)
  const loadedPages = useRef(1)
  const [state, setState] = useState<ListState>({ status: 'loading', page: undefined, request: REFRESH })
  const [liveFailed, setLiveFailed] = useState(false)
  const [followAttempt, setFollowAttempt] = useState(0)
  const [marking, setMarking] = useState<string>()
  const [markFailure, setMarkFailure] = useState<string>()
  const [bulkState, setBulkState] = useState<'idle' | 'pending' | 'failed'>('idle')

  const load = useCallback(async (request: ListRequest): Promise<void> => {
    const owner = lifetime.current
    if (owner === undefined || (pendingList.current !== undefined && request.kind === 'more')) return
    pendingList.current?.abort()
    const active = new AbortController()
    pendingList.current = active
    const signal = AbortSignal.any([owner.signal, active.signal])
    setState(current => ({ ...current, status: 'loading', request }))
    let result: EmployeeInboxPage | undefined
    let fetched = 0
    try {
      const target = request.kind === 'more' ? 1 : loadedPages.current
      let before = request.kind === 'more' ? request.before : undefined
      do {
        const next = await readPage({ limit: PAGE_SIZE, ...(before === undefined ? {} : { before }) }, signal)
        if (signal.aborted) return
        if (next === undefined) {
          result = undefined
          break
        }
        result = mergePage(result, next, true)
        before = next.nextBefore
        fetched++
      } while (before !== undefined && fetched < target)
    } catch (_error: unknown) {
      result = undefined
    }
    if (signal.aborted) return
    pendingList.current = undefined
    if (result === undefined) {
      setState(current => ({ ...current, status: 'failed', request }))
      return
    }
    const fetchedPage = result
    loadedPages.current = request.kind === 'more' ? loadedPages.current + fetched : fetched
    setState(current => ({ status: 'ready', request, page: mergePage(current.page, fetchedPage, request.kind === 'more') }))
  }, [readPage])

  useEffect(() => {
    const owner = new AbortController()
    lifetime.current = owner
    return () => {
      owner.abort()
      lifetime.current = undefined
      pendingList.current = undefined
      pendingMark.current?.abort()
      pendingMark.current = undefined
    }
  }, [])

  useEffect(() => {
    const watch = new AbortController()
    setLiveFailed(false)
    void (async () => {
      try {
        for await (const _changed of follow(watch.signal)) {
          if (watch.signal.aborted) return
          await load(REFRESH)
        }
      } catch (_error: unknown) {
        // A terminated live feed leaves the one-shot list and its recovery available.
      }
      if (watch.signal.aborted) return
      setLiveFailed(true)
      await load(REFRESH)
    })()
    return () => { watch.abort() }
  }, [follow, followAttempt, load])

  const acknowledge = async (id: EmployeeInboxMessageId): Promise<void> => {
    if (lifetime.current === undefined || pendingMark.current !== undefined) return
    const active = new AbortController()
    pendingMark.current = active
    const key = inboxKey(id)
    setMarking(key)
    setMarkFailure(undefined)
    let readAt: number | undefined
    try {
      readAt = await markRead(id, active.signal)
    } catch (_error: unknown) {
      // Wait for a later explicit acknowledgement if delivery was uncertain.
    }
    if (active.signal.aborted) return
    pendingMark.current = undefined
    setMarking(undefined)
    if (readAt === undefined) {
      setMarkFailure(key)
      return
    }
    const acknowledgedAt = readAt
    setState((current) => {
      if (current.page === undefined) return current
      const items = current.page.items.map(item => inboxKey(item.id) === key ? { ...item, readAt: acknowledgedAt } : item)
      return { ...current, page: { ...current.page, items } }
    })
  }

  const acknowledgeAll = useCallback(async (): Promise<void> => {
    if (lifetime.current === undefined || pendingMark.current !== undefined) return
    const active = new AbortController()
    pendingMark.current = active
    setBulkState('pending')
    let readAt: number | undefined
    try {
      readAt = await markAllRead(active.signal)
    } catch (_error: unknown) {
      // The next refresh will show any acknowledgment already committed by the Host.
    }
    if (!active.signal.aborted && readAt !== undefined) await load(REFRESH)
    if (active.signal.aborted) return
    pendingMark.current = undefined
    setBulkState(readAt === undefined ? 'failed' : 'idle')
  }, [load, markAllRead])

  return {
    state, liveFailed, marking, markFailure, bulkState, load, acknowledge, acknowledgeAll,
    restartFollow: () => { setFollowAttempt(attempt => attempt + 1) },
  }
}
