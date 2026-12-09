/** Owner-scoped employee inbox backed by retained publications and delivery receipts. */
import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type {} from '@deepseek-ai/dsh-client-ui-artifacts'
import type {} from '@deepseek-ai/dsh-schedule'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { employeeInboxDomain, inboxReadKey } from './domain.ts'
import type {
  EmployeeInboxArtifact, EmployeeInboxItem, EmployeeInboxListRequest, EmployeeInboxMessageId,
  EmployeeInboxPage, EmployeeInboxReadReceipt, EmployeeInboxSchedule,
} from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Inbox of the authenticated owner in an employee Runtime. */
    employeeInbox: EmployeeInbox
  }
}

const MAX_PAGE_SIZE = 100
const MAX_ID_LENGTH = 512
const MAX_DATE = 8_640_000_000_000_000

function validId(id: EmployeeInboxMessageId): boolean {
  if (typeof id.sessionId !== 'string' || id.sessionId.length === 0 || id.sessionId.length > MAX_ID_LENGTH) return false
  if (id.kind === 'artifact') return Number.isSafeInteger(id.eventSeq) && id.eventSeq >= 0
    && Number.isSafeInteger(id.fileIndex) && id.fileIndex >= 0
  return typeof id.messageId === 'string' && id.messageId.length > 0 && id.messageId.length <= MAX_ID_LENGTH
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function compareItems(left: EmployeeInboxItem, right: EmployeeInboxItem): number {
  const time = right.occurredAt - left.occurredAt
  if (time !== 0) return time
  if (left.kind === 'artifact' && right.kind === 'artifact') {
    return compareText(left.id.sessionId, right.id.sessionId)
      || right.id.eventSeq - left.id.eventSeq || left.id.fileIndex - right.id.fileIndex
  }
  if (left.kind === 'schedule' && right.kind === 'schedule') {
    return compareText(left.id.sessionId, right.id.sessionId) || compareText(left.id.messageId, right.id.messageId)
  }
  return left.kind === 'artifact' ? -1 : 1
}

/** List and mark retained notifications for the authenticated owner of this Runtime. */
export class EmployeeInbox extends TypertRemoteService {
  static inject = ['remoteAccess', 'artifacts', 'schedule', 'storageDomain']

  private readonly lifetime = new AbortController()
  private readonly followers = new Set<() => void>()
  private readonly marking = new Map<string, Promise<EmployeeInboxReadReceipt>>()
  private readMarks?: ReturnType<Domain<typeof employeeInboxDomain>['table']>

  /** @param ctx - the dedicated employee Runtime's Host services. */
  constructor(ctx: Context) {
    super(ctx, 'employeeInbox')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(employeeInboxDomain)
    this.readMarks = domain.table('read_marks')
    this.ctx.effect(() => async () => {
      this.lifetime.abort()
      await Promise.allSettled(this.marking.values())
      await domain.close()
    }, 'employee-inbox: close read marks')
    this.ctx.on('schedule/changed', () => this.invalidate())
    this.ctx.on('session/event', (_session, event) => {
      if (event.type === 'deliverables/presented' && event.data.snapshots !== undefined) this.invalidate()
    })
  }

  /**
   * Read retained publications and acknowledged Schedule deliveries.
   * @param request - bounded page size and optional exclusive cursor.
   * @param signal - caller cancellation.
   * @returns the next page with the owner's recorded read flags.
   */
  @Remote
  async list(request: EmployeeInboxListRequest, signal: AbortSignal): Promise<EmployeeInboxPage> {
    this.requireOwner()
    const { limit, before } = request
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE || (before !== undefined
      && (!validId(before.id) || !Number.isSafeInteger(before.occurredAt) || Math.abs(before.occurredAt) > MAX_DATE))) {
      throw new RemoteError('gateway/bad-request', 'The inbox page request is invalid.', {})
    }
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    const allows = (id: SessionId) => this.allows(id)
    return this.read(scoped, async () => {
      const artifactCursor = before?.id.kind === 'artifact'
        ? { ...before.id, publishedAt: before.occurredAt } : undefined
      const deliveriesBefore = before?.id.kind === 'schedule'
        ? { ...before.id, occurredAt: before.occurredAt } : undefined
      const [publications, deliveries] = await Promise.all([
        this.ctx.artifacts.listPublished(
          { limit, ...(artifactCursor === undefined ? {} : { before: artifactCursor }) },
          scoped, allows, deliveriesBefore?.occurredAt,
        ),
        this.ctx.schedule.inboxDeliveries({
          limit: limit + 1,
          ...(deliveriesBefore === undefined ? {} : { before: deliveriesBefore }),
          ...(artifactCursor === undefined ? {} : { through: artifactCursor.publishedAt }),
        }, allows),
      ])
      scoped.throwIfAborted()
      const artifacts = publications.items.map(({ receipt, publishedAt, name, bytes }): EmployeeInboxArtifact => ({
        kind: 'artifact', id: { kind: 'artifact', ...receipt }, occurredAt: publishedAt, name, bytes,
      }))
      const schedules = deliveries.map(({ sessionId, messageId, occurredAt, trigger }): EmployeeInboxSchedule => ({
        kind: 'schedule', id: { kind: 'schedule', sessionId, messageId }, occurredAt,
        ...(trigger === undefined ? {} : { trigger }),
      }))
      const merged = [...artifacts, ...schedules].sort(compareItems)
      const marks = this.requireMarks()
      const items = merged.slice(0, limit).map(item => ({ ...item, ...marks.get(inboxReadKey(item.id)) }))
      const last = items.at(-1)
      return {
        items,
        ...(last !== undefined && (merged.length > limit || publications.nextBefore !== undefined)
          ? { nextBefore: { id: last.id, occurredAt: last.occurredAt } } : {}),
      }
    })
  }

  /**
   * Persist the owner's first read time for one retained message.
   * @param id - identity from a previously listed message.
   * @param signal - caller cancellation before the durable write starts.
   * @returns the first acknowledged read timestamp, including on retries.
   */
  @Remote
  async markRead(id: EmployeeInboxMessageId, signal: AbortSignal): Promise<EmployeeInboxReadReceipt> {
    this.requireOwner()
    if (!validId(id)) throw new RemoteError('gateway/bad-request', 'The inbox message identity is invalid.', {})
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    return this.read(scoped, async () => {
      const exists = this.allows(id.sessionId) && (id.kind === 'artifact'
        ? await this.ctx.artifacts.resolve(id, scoped) !== undefined
        : await this.ctx.schedule.hasInboxDelivery(id.sessionId, id.messageId))
      scoped.throwIfAborted()
      if (!exists) throw new RemoteError('employee-inbox/not-found', 'The inbox message is unavailable.', {})
      return this.persistMark(inboxReadKey(id))
    })
  }

  /**
   * Revalidate the page on connection and when a retained source or read flag changes.
   * @param signal - caller cancellation for this stream.
   * @returns invalidations coalesced to one pending signal.
   */
  @Remote({ mode: 'stream' })
  async *follow(signal: AbortSignal): AsyncIterable<true> {
    this.requireOwner()
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    let changed = Promise.withResolvers<undefined>()
    const invalidate = (): void => changed.resolve(undefined)
    scoped.addEventListener('abort', invalidate, { once: true })
    this.followers.add(invalidate)
    try {
      while (!scoped.aborted) {
        yield true
        await changed.promise
        changed = Promise.withResolvers<undefined>()
      }
    } finally {
      scoped.removeEventListener('abort', invalidate)
      this.followers.delete(invalidate)
    }
  }

  private requireOwner(): void {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('employee-inbox/owner-required', 'Only the Runtime owner can open its inbox.', {})
    }
  }

  private allows(id: SessionId): boolean {
    return this.ctx.remoteAccess.allows({ kind: 'session', id })
  }

  private requireMarks(): NonNullable<EmployeeInbox['readMarks']> {
    if (this.readMarks === undefined) throw new Error('Employee inbox read marks have not opened.')
    return this.readMarks
  }

  private persistMark(key: string): Promise<EmployeeInboxReadReceipt> {
    const marks = this.requireMarks()
    const saved = marks.get(key)
    if (saved !== undefined) return Promise.resolve(saved)
    const pending = this.marking.get(key)
    if (pending !== undefined) return pending
    const entry = { readAt: Date.now() }
    const writing = marks.put(key, entry).then(() => {
      this.invalidate()
      return entry
    }).finally(() => this.marking.delete(key))
    this.marking.set(key, writing)
    return writing
  }

  private invalidate(): void {
    for (const follower of this.followers) follower()
  }

  private async read<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    try {
      return await operation()
    } catch (cause: unknown) {
      signal.throwIfAborted()
      if (cause instanceof RemoteError) throw cause
      this.ctx.logger.warn('The employee inbox could not access its retained records.', cause)
      throw new RemoteError('employee-inbox/unavailable', 'Workspace notifications are temporarily unavailable.', {}, { cause })
    }
  }
}

/** Plugin entry. */
export default EmployeeInbox
