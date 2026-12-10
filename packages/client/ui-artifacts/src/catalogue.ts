/** Rebuildable catalogue of durable file receipts within one Runtime's Session store. */
import { addAbortListener } from 'node:events'
import type { Context } from '@deepseek-ai/cordis'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import type { SessionEvent, SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { MAX_ARTIFACT_SEARCH_LENGTH } from './types.ts'
import type {
  ArtifactKind, ArtifactListCursor, ArtifactListItem, ArtifactListPage, ArtifactListRequest, ArtifactReceipt,
} from './types.ts'

const EVENT_BATCH_SIZE = 256
const DEFAULT_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100
const PRESENTED = 'deliverables/presented'
const MAX_PUBLICATION_TIME = 8_640_000_000_000_000
const FILE_KIND_TESTS: ReadonlyArray<readonly [ArtifactKind, RegExp]> = [
  ['document', /\.(?:docx?|odt|pdf|rtf|txt|md|log|json)$/iu],
  ['spreadsheet', /\.(?:xlsx?|ods|csv|tsv)$/iu],
  ['presentation', /\.(?:pptx?|odp)$/iu],
  ['image', /\.(?:png|jpe?g|avif|webp|gif|svg|bmp|tiff?|ico)$/iu],
]

function fileKind(name: string): ArtifactKind {
  return FILE_KIND_TESTS.find(([, matches]) => matches.test(name))?.[0] ?? 'other'
}

interface Publication {
  readonly item: ArtifactListItem
  readonly snapshot: FileAttachmentRef
}

function receiptKey({ sessionId, eventSeq, fileIndex }: ArtifactReceipt): string {
  return JSON.stringify([sessionId, eventSeq, fileIndex])
}

/** Wire order is newest first, then scoped receipt identity. */
function compare(left: ArtifactListCursor, right: ArtifactListCursor): number {
  const time = right.publishedAt - left.publishedAt
  if (time !== 0) return time
  if (left.sessionId !== right.sessionId) return left.sessionId < right.sessionId ? -1 : 1
  return right.eventSeq - left.eventSeq || left.fileIndex - right.fileIndex
}

function cursorOf(item: ArtifactListItem): ArtifactListCursor {
  return { ...item.receipt, publishedAt: item.publishedAt }
}

function pageStart(
  rows: readonly ArtifactListItem[], cursor: ArtifactListCursor | undefined, publishedBefore: number | undefined,
): number {
  const bound = cursor ?? publishedBefore
  if (bound === undefined) return 0
  let lower = 0
  let upper = rows.length
  while (lower < upper) {
    const middle = lower + Math.floor((upper - lower) / 2)
    const item = rows[middle] as ArtifactListItem
    if (typeof bound === 'number' ? item.publishedAt >= bound : compare(cursorOf(item), bound) <= 0) lower = middle + 1
    else upper = middle
  }
  return lower
}

async function waitForRefresh(operation: Promise<void>, signal: AbortSignal): Promise<void> {
  const cancelled = Promise.withResolvers<undefined>()
  using _listener = addAbortListener(signal, () => { cancelled.resolve(undefined) })
  await Promise.race([operation, cancelled.promise])
}

function checkedLimit(request: ArtifactListRequest): number {
  const limit = request.limit ?? DEFAULT_PAGE_SIZE
  const { before: cursor, publishedSince } = request
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RemoteError('gateway/bad-request', 'Artifact page size must be an integer from 1 to 100.', {})
  }
  if (cursor !== undefined && (
    !Number.isSafeInteger(cursor.publishedAt) || cursor.publishedAt < 0
    || !Number.isSafeInteger(cursor.eventSeq) || cursor.eventSeq < 0
    || !Number.isSafeInteger(cursor.fileIndex) || cursor.fileIndex < 0
  )) {
    throw new RemoteError('gateway/bad-request', 'Artifact page cursor is invalid.', {})
  }
  if (publishedSince !== undefined && (
    !Number.isSafeInteger(publishedSince) || publishedSince < 0 || publishedSince > MAX_PUBLICATION_TIME
  )) {
    throw new RemoteError('gateway/bad-request', 'Artifact publication start time is invalid.', {})
  }
  return limit
}

function searchPattern(query: string | undefined): string {
  if (query === undefined) return ''
  if (query.length > MAX_ARTIFACT_SEARCH_LENGTH) {
    throw new RemoteError('gateway/bad-request', 'Artifact search is too long.', {})
  }
  return searchText(query.trim())
}

function searchText(value: string): string {
  return value.normalize('NFC').toLowerCase()
}

function* visibleRows(
  rows: readonly ArtifactListItem[], start: number, request: ArtifactListRequest, allows: (id: SessionId) => boolean,
): Iterable<ArtifactListItem> {
  for (let i = start; i < rows.length; i++) {
    const item = rows[i] as ArtifactListItem
    if (request.publishedSince !== undefined && item.publishedAt < request.publishedSince) break
    if (request.kind !== undefined && fileKind(item.name) !== request.kind) continue
    if (allows(item.receipt.sessionId)) yield item
  }
}

function selectPage(
  rows: Iterable<ArtifactListItem>, limit: number, query: string, titles: ReadonlyMap<SessionId, string | undefined>,
): ArtifactListPage {
  const items: ArtifactListItem[] = []
  let last: ArtifactListItem | undefined
  for (const item of rows) {
    const title = titles.get(item.receipt.sessionId)
    if (query !== '' && !searchText(item.name).includes(query) && (title === undefined || !searchText(title).includes(query))) continue
    if (items.length === limit && last !== undefined) return { items, nextBefore: cursorOf(last) }
    items.push(item)
    last = item
  }
  return { items }
}

function project(id: SessionId, event: SessionEvent): Publication[] {
  if (event.type !== PRESENTED || event.data.snapshots === undefined) return []
  if (!Array.isArray(event.data.snapshots) || event.data.snapshots.length !== event.data.files.length
    || !Number.isSafeInteger(event.time) || event.time < 0 || event.time > MAX_PUBLICATION_TIME) {
    throw new Error('Stored presentation has an invalid snapshot list or publication time.')
  }
  return event.data.snapshots.map((snapshot: FileAttachmentRef | null | undefined, fileIndex) => {
    if (!snapshot || typeof snapshot.attachmentId !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(snapshot.attachmentId)
      || typeof snapshot.name !== 'string' || snapshot.name.length === 0 || /[\\/\u0000-\u001f\u007f]/u.test(snapshot.name)
      || snapshot.name === '.' || snapshot.name === '..'
      || !Number.isSafeInteger(snapshot.bytes) || snapshot.bytes < 0) {
      throw new Error('Stored presentation has invalid file metadata.')
    }
    return {
      item: {
        receipt: { sessionId: id, eventSeq: event.seq, fileIndex },
        name: snapshot.name,
        bytes: snapshot.bytes,
        publishedAt: event.time,
      },
      snapshot: { attachmentId: snapshot.attachmentId, name: snapshot.name, bytes: snapshot.bytes },
    }
  })
}

/** An index rebuilt once from storage and advanced only where publication reports a new sealed receipt. */
export class ArtifactCatalogue {
  private readonly stop = new AbortController()
  private readonly next = new Map<SessionId, number>()
  private readonly pending = new Map<SessionId, number>()
  private readonly entries = new Map<string, Publication>()
  private sorted: readonly ArtifactListItem[] = []
  private needsSort = false
  private rebuilt = false
  private refreshing: Promise<void> | undefined

  /** @param ctx - Host context with the Runtime's Session store and persistence. */
  constructor(private readonly ctx: Context) {
    ctx.on('session/event', (session, event) => {
      if (event.type !== PRESENTED || event.data.snapshots === undefined) return
      this.pending.set(session.id, event.seq)
    })
    ctx.effect(() => async () => {
      this.stop.abort()
      await Promise.allSettled([this.refreshing])
    }, 'artifacts: stop catalogue reads')
  }

  /**
   * Read a newest-first page from the current durable publication index.
   * @param request - bounded page size and optional exclusive cursor.
   * @param signal - caller cancellation for the page read.
   * @param allows - caller's access to the Session behind a receipt.
   * @param publishedBefore - exclusive upper time bound when paginating across sources.
   * @returns the selected receipts and their next cursor.
   */
  async page(
    request: ArtifactListRequest, signal: AbortSignal, allows: (id: SessionId) => boolean, publishedBefore?: number,
  ): Promise<ArtifactListPage> {
    const limit = checkedLimit(request)
    const query = searchPattern(request.query)
    await this.readCurrent(signal)
    if (this.needsSort) {
      this.sorted = Array.from(this.entries.values(), ({ item }) => item)
        .sort((left, right) => compare(cursorOf(left), cursorOf(right)))
      this.needsSort = false
    }
    const sorted = this.sorted
    const start = pageStart(sorted, request.before, publishedBefore)
    const visible = () => visibleRows(sorted, start, request, allows)
    const searchIds = new Set<SessionId>()
    if (query !== '') {
      for (const item of visible()) {
        if (!searchText(item.name).includes(query)) searchIds.add(item.receipt.sessionId)
      }
    }
    const searchedTitles = await this.readSourceTitles(searchIds, signal, 'search')
    const page = selectPage(visible(), limit, query, searchedTitles)
    if (request.includeSourceTitles !== true) return page

    const pageIds = new Set<SessionId>()
    for (const { receipt: { sessionId } } of page.items) {
      if (!searchedTitles.has(sessionId)) pageIds.add(sessionId)
    }
    const displayedTitles = await this.readSourceTitles(pageIds, signal, 'display')
    const current = selectPage(visible(), limit, query, searchedTitles)
    return {
      ...current,
      items: current.items.map((item) => {
        const sourceTitle = searchedTitles.get(item.receipt.sessionId) ?? displayedTitles.get(item.receipt.sessionId)
        return sourceTitle === undefined ? item : { ...item, sourceTitle }
      }),
    }
  }

  /**
   * Evaluate a synchronous aggregate over accessible sealed receipts.
   * @param signal - cancellation for the catalogue read.
   * @param allows - caller's access to the publishing Session.
   * @param evaluate - consumes the current receipts synchronously without retaining the iterable.
   * @returns the aggregate for this view of the retained catalogue.
   */
  async withPublicationReceipts<T>(
    signal: AbortSignal, allows: (id: SessionId) => boolean, evaluate: (receipts: Iterable<ArtifactReceipt>) => T,
  ): Promise<T> {
    await this.readCurrent(signal)
    const entries = this.entries.values()
    function* receipts(): Iterable<ArtifactReceipt> {
      for (const { item: { receipt } } of entries) {
        if (allows(receipt.sessionId)) yield receipt
      }
    }
    return evaluate(receipts())
  }

  /**
   * Capture the highest retained publication sequence for each accessible Session.
   * @param signal - cancellation for the catalogue read.
   * @param allows - caller's access to the publishing Session.
   * @returns a detached snapshot of publication positions.
   */
  async publicationWatermarks(
    signal: AbortSignal, allows: (id: SessionId) => boolean,
  ): Promise<ReadonlyMap<SessionId, SessionSeq>> {
    await this.readCurrent(signal)
    const positions = new Map<SessionId, SessionSeq>()
    for (const { item: { receipt: { sessionId, eventSeq } } } of this.entries.values()) {
      const previous = positions.get(sessionId)
      if (previous !== undefined && previous >= eventSeq) continue
      if (allows(sessionId)) positions.set(sessionId, eventSeq)
    }
    return positions
  }

  /**
   * Read the exact sealed reference for an already-authorized receipt.
   * @param receipt - position of the publication in an owned Session.
   * @param signal - caller cancellation for the lookup.
   * @returns Host-only file reference, or undefined if no publication matches.
   */
  async resolve(receipt: ArtifactReceipt, signal: AbortSignal): Promise<FileAttachmentRef | undefined> {
    await this.readCurrent(signal)
    return this.entries.get(receiptKey(receipt))?.snapshot
  }

  private async readSourceTitles(
    ids: ReadonlySet<SessionId>, signal: AbortSignal, purpose: 'search' | 'display',
  ): Promise<ReadonlyMap<SessionId, string | undefined>> {
    const titles = new Map<SessionId, string | undefined>()
    const scoped = AbortSignal.any([signal, this.stop.signal])
    scoped.throwIfAborted()
    if (ids.size === 0) return titles

    try {
      const query = this.ctx.get('sessionQuery')
      if (query === undefined) throw new Error('Artifact source titles require Session Query.')
      const snapshots = await query.readTitleSnapshots([...ids], scoped)
      for (const snapshot of snapshots) {
        if (snapshot.status === 'rejected') {
          const reason = snapshot.reason
          if (reason instanceof Error && 'code' in reason && reason.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
            titles.set(snapshot.sessionId, undefined)
            continue
          }
          if (purpose === 'search') throw reason
          this.ctx.logger.warn('Cannot read a published file’s source Session title.', reason)
          continue
        }
        titles.set(snapshot.sessionId, snapshot.value.title?.title.trim() || undefined)
      }
    } catch (cause: unknown) {
      scoped.throwIfAborted()
      this.ctx.logger.warn('Cannot read source Session titles for published files.', cause)
      if (purpose === 'search') {
        throw new RemoteError('artifacts/unavailable', 'Published files are temporarily unavailable.', {}, { cause })
      }
    }
    scoped.throwIfAborted()
    return titles
  }

  private async readCurrent(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
    try {
      if (!this.rebuilt || this.pending.size > 0) {
        this.refreshing ??= this.refresh().finally(() => { this.refreshing = undefined })
        await waitForRefresh(this.refreshing, signal)
      }
    } catch (cause: unknown) {
      signal.throwIfAborted()
      this.stop.signal.throwIfAborted()
      this.ctx.logger.warn('Cannot read the published file catalogue from Session persistence.', cause)
      throw new RemoteError('artifacts/unavailable', 'Published files are temporarily unavailable.', {}, { cause })
    }
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
  }

  private async refresh(): Promise<void> {
    const signal = this.stop.signal
    if (!this.rebuilt) {
      // Flush before the catalogue observes any live Session's initial cut.
      await this.ctx.sessionPersistence.flush()
      for (const { header } of await this.ctx.sessionPersistence.list({ signal })) {
        const live = this.ctx.sessions.get(header.id)
        const end = live?.seq
        if (live !== undefined && !(await this.ctx.sessions.flush(live))) {
          throw new Error('No Session persistence barrier acknowledged the catalogue cut.')
        }
        await this.scan(header.id, end)
      }
      this.rebuilt = true
    }
    for (const [id, through] of [...this.pending]) {
      signal.throwIfAborted()
      const end = through + 1
      if ((this.next.get(id) ?? 0) < end) {
        // Filter the read by the announced receipt, even if later work is visible on this connection.
        const live = this.ctx.sessions.get(id)
        if (live === undefined) await this.ctx.sessionPersistence.flush()
        else if (!(await this.ctx.sessions.flush(live))) {
          throw new Error('No Session persistence barrier acknowledged the published file.')
        }
        await this.scan(id, end)
      }
      if (this.pending.get(id) === through) this.pending.delete(id)
    }
  }

  private async scan(id: SessionId, end?: number): Promise<void> {
    const signal = this.stop.signal
    await using handle = await this.ctx.sessionPersistence.open(id, 'read', { signal })
    let offset = Math.max(handle.inheritedEventCount, this.next.get(id) ?? 0)
    while (end === undefined || offset < end) {
      signal.throwIfAborted()
      const length = end === undefined ? EVENT_BATCH_SIZE : Math.min(EVENT_BATCH_SIZE, end - offset)
      const { events } = await handle.read(offset, length, { signal })
      if (events.length === 0) {
        if (end !== undefined) throw new Error('The published event is not durable in its Session log.')
        break
      }
      const rows = events.flatMap(event => project(id, event))
      if (rows.length > 0) {
        for (const row of rows) this.entries.set(receiptKey(row.item.receipt), row)
        this.needsSort = true
      }
      offset += events.length
      this.next.set(id, offset)
      if (end === undefined && events.length < length) break
    }
  }
}
