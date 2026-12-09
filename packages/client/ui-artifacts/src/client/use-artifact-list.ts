/** Page requests and pagination state owned by the mounted artifact list. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArtifactKind, ArtifactListItem, ArtifactListPage, ArtifactListRequest } from '@deepseek-ai/dsh-client-ui-artifacts/types'

/** Fetch one page. An unavailable read produces no page. */
export type ReadArtifactPage = (
  request: ArtifactListRequest,
  signal: AbortSignal,
) => Promise<ArtifactListPage | undefined>

type State =
  | { readonly status: 'loading' | 'failed'; readonly page: ArtifactListPage | undefined }
  | { readonly status: 'ready'; readonly page: ArtifactListPage }

const INITIAL: State = { status: 'loading', page: undefined }
const PAGE_SIZE = 20

/**
 * React identity for a published version. The receipt stays internal to the browser.
 * @param item - the published item.
 * @returns a stable identity for this item in the list.
 */
export function artifactRowKey(item: ArtifactListItem): string {
  const { receipt } = item
  return JSON.stringify([receipt.sessionId, receipt.eventSeq, receipt.fileIndex])
}

function appendPage(previous: ArtifactListPage | undefined, next: ArtifactListPage): ArtifactListPage {
  if (previous === undefined) return next
  const items = new Map(previous.items.map(item => [artifactRowKey(item), item]))
  for (const item of next.items) items.set(artifactRowKey(item), item)
  return { ...next, items: [...items.values()] }
}

/**
 * Load pages for the current mount and cancel superseded or unmounted reads.
 * @param readPage - the authorized page operation.
 * @param kind - the file family reused across pages.
 * @param publishedSince - the earliest publication time, reused across pages.
 * @param query - the applied search term, reused across pages.
 * @returns list state and an operation that replaces the list or loads after its last page.
 */
export function useArtifactList(readPage: ReadArtifactPage, kind?: ArtifactKind, publishedSince?: number, query?: string): {
  readonly state: State
  readonly load: (previous?: ArtifactListPage) => Promise<void>
} {
  const [state, setState] = useState<State>(INITIAL)
  const pending = useRef<AbortController | undefined>(undefined)
  const load = useCallback(async (previous?: ArtifactListPage): Promise<void> => {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    setState({ status: 'loading', page: previous })
    const before = previous?.nextBefore
    let page: ArtifactListPage | undefined
    try {
      page = await readPage({
        limit: PAGE_SIZE,
        ...kind === undefined ? {} : { kind },
        ...publishedSince === undefined ? {} : { publishedSince },
        ...query === undefined ? {} : { query },
        ...before === undefined ? {} : { before },
      }, request.signal)
    } catch (_error: unknown) {
      // A transport rejection has the same in-page recovery as an unavailable reply.
    }
    if (request.signal.aborted) return
    pending.current = undefined
    if (page === undefined) {
      setState({ status: 'failed', page: previous })
      return
    }
    setState({ status: 'ready', page: appendPage(previous, page) })
  }, [kind, publishedSince, query, readPage])

  useEffect(() => {
    void load()
    return () => { pending.current?.abort() }
  }, [load])

  return { state, load }
}
