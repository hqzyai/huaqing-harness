/** Owner-scoped employee inbox backed by retained publications and delivery receipts. */
import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type {} from '@deepseek-ai/dsh-client-ui-artifacts'
import type {} from '@deepseek-ai/dsh-schedule'
import type { ScheduleDeliveryOutcome, ScheduleId, ScheduleRefusalId } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { bulkReadTime, employeeInboxDomain, extendBulkRead, inboxReadKey, type InboxBulkRead } from './domain.ts'
import { compareInboxItems } from './inbox-order.ts'
import type {
  EmployeeInboxArtifact, EmployeeInboxItem, EmployeeInboxListRequest, EmployeeInboxMessageId,
  EmployeeInboxPage, EmployeeInboxReadReceipt, EmployeeInboxRefusal, EmployeeInboxRefusalId,
  EmployeeInboxSchedule, EmployeeInboxScheduleId,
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

function validKey(value: string): boolean {
  return typeof value === 'string' && value.length !== 0 && value.length <= MAX_ID_LENGTH
}

function validId(id: EmployeeInboxMessageId): boolean {
  if (id.kind === 'schedule-refusal') return validKey(id.taskId) && validKey(id.refusalId)
  if (!validKey(id.sessionId)) return false
  if (id.kind === 'artifact') return Number.isSafeInteger(id.eventSeq) && id.eventSeq >= 0
    && Number.isSafeInteger(id.fileIndex) && id.fileIndex >= 0
  return validKey(id.messageId)
}

function refusalIdentity(taskId: ScheduleId, refusalId: ScheduleRefusalId): EmployeeInboxRefusalId {
  return { kind: 'schedule-refusal', taskId, refusalId }
}

/** List and mark retained notifications for the authenticated owner of this Runtime. */
export class EmployeeInbox extends TypertRemoteService {
  static inject = ['remoteAccess', 'artifacts', 'schedule', 'storageDomain']

  private readonly lifetime = new AbortController()
  private readonly followers = new Set<() => void>()
  private readonly writes = { tail: Promise.resolve() }
  private readDomain?: Domain<typeof employeeInboxDomain>

  /** @param ctx - the dedicated employee Runtime's Host services. */
  constructor(ctx: Context) {
    super(ctx, 'employeeInbox')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(employeeInboxDomain)
    this.readDomain = domain
    this.ctx.effect(() => async () => {
      this.lifetime.abort()
      await this.writes.tail
      await domain.close()
    }, 'employee-inbox: close read marks')
    this.ctx.on('schedule/changed', () => { this.invalidate() })
    this.ctx.on('session/event', (_session, event) => {
      if (event.type === 'deliverables/presented' && event.data.snapshots !== undefined) this.invalidate()
    })
  }

  /**
   * Read retained publications and acknowledged or refused Schedule runs.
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
      const through = before?.id.kind === 'schedule-refusal'
        ? before.occurredAt - 1 : artifactCursor?.publishedAt
      const [publications, deliveries, refusals] = await Promise.all([
        this.ctx.artifacts.listPublished(
          { limit, ...(artifactCursor === undefined ? {} : { before: artifactCursor }) },
          scoped, allows, artifactCursor === undefined ? before?.occurredAt : undefined,
        ),
        this.ctx.schedule.inboxDeliveries({
          limit: limit + 1,
          ...(deliveriesBefore === undefined ? {} : { before: deliveriesBefore }),
          ...(through === undefined ? {} : { through }),
        }, allows),
        this.ctx.schedule.inboxRefusals(),
      ])
      scoped.throwIfAborted()
      const artifacts = publications.items.map(({ receipt, publishedAt, name, bytes }): EmployeeInboxArtifact => ({
        kind: 'artifact', id: { kind: 'artifact', ...receipt }, occurredAt: publishedAt, name, bytes,
      }))
      const schedules = deliveries.map(({ sessionId, messageId, occurredAt, trigger }): EmployeeInboxSchedule => ({
        kind: 'schedule', id: { kind: 'schedule', sessionId, messageId }, occurredAt,
        ...(trigger === undefined ? {} : { trigger }),
      }))
      const merged: EmployeeInboxItem[] = [...artifacts, ...schedules].sort(compareInboxItems).slice(0, limit + 1)
      for (const { taskId, title, refusal } of refusals) {
        const row: EmployeeInboxRefusal = {
          kind: 'schedule-refusal', id: refusalIdentity(taskId, refusal.id),
          occurredAt: Date.parse(refusal.attemptedAt), title, trigger: refusal.trigger,
        }
        if (before !== undefined && compareInboxItems(row, before) <= 0) continue
        const position = merged.findIndex(item => compareInboxItems(row, item) < 0)
        if (position >= 0) merged.splice(position, 0, row)
        else if (merged.length <= limit) merged.push(row)
        if (merged.length > limit + 1) merged.pop()
      }
      const domain = this.requireDomain()
      const captured = domain.global.get()
      const items = merged.slice(0, limit).map(item => ({ ...item, ...this.savedRead(item.id, domain, captured) }))
      const last = items.at(-1)
      return {
        items,
        ...(last !== undefined && (merged.length > limit || publications.nextBefore !== undefined)
          ? { nextBefore: { id: last.id, occurredAt: last.occurredAt } } : {}),
      }
    })
  }

  /**
   * Read the saved Session turn for an authorized delivery notification.
   * @param id - exact destination and message identities from the notification.
   * @param signal - cancels the Session history read.
   * @returns The observed turn outcome or unknown when its execution cannot be established.
   */
  @Remote
  async deliveryOutcome(id: EmployeeInboxScheduleId, signal: AbortSignal): Promise<ScheduleDeliveryOutcome> {
    this.requireOwner()
    if (!validId(id)) throw new RemoteError('gateway/bad-request', 'The inbox message identity is invalid.', {})
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    return this.read(scoped, async () => {
      if (!this.allows(id.sessionId)) throw new RemoteError('employee-inbox/not-found', 'The inbox message is unavailable.', {})
      const outcome = await this.ctx.schedule.inboxDeliveryOutcome(id.sessionId, id.messageId, scoped)
      scoped.throwIfAborted()
      if (outcome === undefined || !this.allows(id.sessionId)) {
        throw new RemoteError('employee-inbox/not-found', 'The inbox message is unavailable.', {})
      }
      return outcome
    })
  }

  /**
   * Count unread retained notifications from all accessible Sessions.
   * @param signal - caller cancellation.
   * @returns the exact number of unread retained publications and Schedule events.
   */
  @Remote
  async unreadCount(signal: AbortSignal): Promise<number> {
    this.requireOwner()
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    const allows = (id: SessionId) => this.allows(id)
    return this.read(scoped, async () => {
      const schedules = await this.captureSchedule(allows)
      return this.ctx.artifacts.withPublicationReceipts(scoped, allows, (publications) => {
        const domain = this.requireDomain()
        const captured = domain.global.get()
        let unread = 0
        for (const receipt of publications) {
          if (this.savedRead({ kind: 'artifact', ...receipt }, domain, captured) === undefined) unread++
        }
        const unreadSchedules = new Set<string>()
        for (const id of schedules) {
          if (this.savedRead(id, domain, captured) === undefined) unreadSchedules.add(inboxReadKey(id))
        }
        return unread + unreadSchedules.size
      })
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
      const exists = id.kind === 'schedule-refusal'
        ? await this.ctx.schedule.hasInboxRefusal(id.taskId, id.refusalId)
        : this.allows(id.sessionId) && (id.kind === 'artifact'
          ? await this.ctx.artifacts.resolve(id, scoped) !== undefined
          : await this.ctx.schedule.hasInboxDelivery(id.sessionId, id.messageId))
      scoped.throwIfAborted()
      if (!exists) throw new RemoteError('employee-inbox/not-found', 'The inbox message is unavailable.', {})
      return this.write(scoped, async (domain) => {
        const saved = this.savedRead(id, domain, domain.global.get())
        if (saved !== undefined) return saved
        const entry = { readAt: Date.now() }
        await domain.table('read_marks').put(inboxReadKey(id), entry)
        this.invalidate()
        return entry
      })
    })
  }

  /**
   * Mark a captured set of retained publications and Schedule events read in one durable write.
   * @param signal - caller cancellation until the write begins.
   * @returns when the captured records have been durably acknowledged.
   */
  @Remote
  async markAllRead(signal: AbortSignal): Promise<EmployeeInboxReadReceipt> {
    this.requireOwner()
    const scoped = AbortSignal.any([signal, this.lifetime.signal])
    return this.read(scoped, () => this.write(scoped, async (domain) => {
      const allows = (id: SessionId) => this.allows(id)
      const [publications, schedules] = await Promise.all([
        this.ctx.artifacts.publicationWatermarks(scoped, allows),
        this.captureSchedule(allows),
      ])
      scoped.throwIfAborted()
      const readAt = Date.now()
      await domain.global.set(extendBulkRead(domain.global.get(), publications, schedules, readAt))
      this.invalidate()
      return { readAt }
    }))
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
    const invalidate = (): void => { changed.resolve(undefined) }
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

  private async captureSchedule(
    allows: (id: SessionId) => boolean,
  ): Promise<Iterable<Exclude<EmployeeInboxMessageId, { kind: 'artifact' }>>> {
    const [deliveries, refusals] = await Promise.all([
      this.ctx.schedule.inboxDeliverySnapshot(allows),
      this.ctx.schedule.inboxRefusals(),
    ])
    return (function* () {
      for (const delivery of deliveries) yield { kind: 'schedule' as const, ...delivery }
      for (const { taskId, refusal } of refusals) yield refusalIdentity(taskId, refusal.id)
    })()
  }

  private requireOwner(): void {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('employee-inbox/owner-required', 'Only the Runtime owner can open its inbox.', {})
    }
  }

  private allows(id: SessionId): boolean {
    return this.ctx.remoteAccess.allows({ kind: 'session', id })
  }

  private requireDomain(): Domain<typeof employeeInboxDomain> {
    if (this.readDomain === undefined) throw new Error('Employee inbox read marks have not opened.')
    return this.readDomain
  }

  private savedRead(
    id: EmployeeInboxMessageId, domain: Domain<typeof employeeInboxDomain>, captured: InboxBulkRead,
  ): EmployeeInboxReadReceipt | undefined {
    const direct = domain.table('read_marks').get(inboxReadKey(id))
    if (direct !== undefined) return direct
    const readAt = bulkReadTime(captured, id)
    return readAt === undefined ? undefined : { readAt }
  }

  private write<T>(
    signal: AbortSignal, operation: (domain: Domain<typeof employeeInboxDomain>) => Promise<T>,
  ): Promise<T> {
    const writing = this.writes.tail.then(() => {
      signal.throwIfAborted()
      return operation(this.requireDomain())
    })
    this.writes.tail = writing.then(() => undefined, () => undefined)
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
