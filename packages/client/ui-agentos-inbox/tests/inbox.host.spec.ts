/** Exercise both durable sources, Runtime owner authorization and persisted acknowledgments. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import Artifacts from '@deepseek-ai/dsh-client-ui-artifacts'
import type { MessageId, ToolCallId } from '@deepseek-ai/dsh-llm/types'
import Schedule, { ScheduleId, scheduleDomain, type ScheduleTask } from '@deepseek-ai/dsh-schedule'
import { SESSION_FORMAT_VERSION, SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import SessionData from '@deepseek-ai/dsh-session-data-persisted'
import * as SessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import Storage from '@deepseek-ai/dsh-storage'
import * as Domain from '@deepseek-ai/dsh-storage-domain'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import { RemoteError, type Principal, type RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import EmployeeInbox from '../src/index.ts'
import { compareInboxItems } from '../src/inbox-order.ts'
import { employeeInboxDomain } from '../src/domain.ts'
import type { EmployeeInboxArtifactId } from '../src/types.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Untrusted peer used to verify that employee Remotes admit owners only. */
    'employee-inbox-test-guest': { readonly kind: 'employee-inbox-test-guest' }
  }
}

const session = brandString<SessionId>('employee:session')
const deniedSession = brandString<SessionId>('another-session')
const oldMessage = brandString<MessageId>('older')
const batchMessage = brandString<MessageId>('batch')
const instant = '2026-11-12T10:00:00.000Z'
const now = Date.parse(instant)
const old = '2026-11-12T09:00:00.000Z'
const sealedId: EmployeeInboxArtifactId = { kind: 'artifact', sessionId: session, eventSeq: SessionSeq(0), fileIndex: 0 }

async function directory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-inbox-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

async function boot(root: string, seed = false, options: { moreSources?: boolean; pauseInbox?: boolean } = {}) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: join(root, 'storage') })
  await ctx.plugin(Domain, { backend: 'json' })
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionPersistence, { root: join(root, 'sessions'), compression: 'none' })
  await ctx.plugin(SessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(Connection, { trustedHosts: [] })
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(LocalAttachmentStore, { dshHome: root })
  if (seed) {
    const domain = await ctx.storageDomain.open(scheduleDomain)
    const records = [
      { messageId: oldMessage, targetSessionId: session, scheduledAt: old, deliveredAt: old },
      { messageId: batchMessage, targetSessionId: session, scheduledAt: old, deliveredAt: instant, trigger: 'scheduled' as const },
    ]
    for (const key of ['schedule-a', 'schedule-b']) {
      const id = ScheduleId(key)
      await domain.table('tasks').put(id, {
        record: { id, kind: 'after', title: key, prompt: 'Private instruction', afterSeconds: 1, scheduledAt: old },
        target: { kind: 'session', sessionId: session },
        status: 'ended', involvedSessionIds: [session],
        lastDelivery: { messageId: batchMessage, targetSessionId: session, scheduledAt: old, deliveredAt: instant, trigger: 'scheduled' },
        deliveryHistory: { records, earlierRecordsUnavailable: false, earlierRecordsPruned: false },
      })
    }
    if (options.moreSources === true) {
      for (const [id, destination, message] of [
        [ScheduleId('schedule-c'), session, brandString<MessageId>('batch-2')],
        [ScheduleId('schedule-d'), deniedSession, brandString<MessageId>('batch')],
      ] as const) {
        const receipt = { messageId: message, targetSessionId: destination, scheduledAt: old, deliveredAt: instant }
        await domain.table('tasks').put(id, {
          record: { id, kind: 'after', title: id, prompt: 'Private instruction', afterSeconds: 1, scheduledAt: old },
          target: { kind: 'session', sessionId: destination },
          status: 'ended', involvedSessionIds: [destination], lastDelivery: receipt,
          deliveryHistory: { records: [receipt], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
        })
      }
    }
    await domain.close()
    const data = new Uint8Array([12, 34, 56])
    const snapshot = await ctx.attachments.saveFile({ name: 'owned.txt', data })
    const publication: SessionEvent<'deliverables/presented'> = {
      type: 'deliverables/presented', seq: SessionSeq(0), time: now,
      data: { turn: 1, callId: brandString<ToolCallId>('call'), files: [{ path: '/private/owned.txt' }], snapshots: [snapshot] },
    }
    for (const id of [session, deniedSession]) {
      await using writer = await ctx.sessionPersistence.create({ id, version: SESSION_FORMAT_VERSION, isSeeded: false, createdAt: now })
      await writer.append([
        ...(options.moreSources === true && id === session ? [{
          ...publication,
          data: {
            ...publication.data,
            files: [...publication.data.files, { path: '/private/second.txt' }],
            snapshots: [snapshot, { ...snapshot, name: 'second.txt' }],
          },
        }] : [publication]),
        { ...publication, seq: SessionSeq(1), data: { turn: 1, callId: brandString<ToolCallId>('legacy'), files: [{ path: '/private/legacy.txt' }] } },
        ...(options.moreSources === true && id === session
          ? [{ ...publication, seq: SessionSeq(2) }] : []),
      ])
      await writer.flush()
    }
  }
  await ctx.plugin(Schedule, {})
  await ctx.plugin(Artifacts)
  if (options.pauseInbox !== true) await ctx.plugin(EmployeeInbox)
  return ctx
}

function caller(ctx: Context, principal: Principal) {
  const peer = ctx.connection.createPeer({ principal })
  const invocation: RemoteInvocation = {
    request: { namespace: 'employeeInbox', method: 'list', args: {} },
    service: 'employeeInbox', peer, signal: peer.signal, uplink: async function* () { return },
  }
  return { peer, inbox: ctx.extend({ invocation }).employeeInbox }
}

it('replays sealed files and distinct saved deliveries, with stable pagination and read marks across Runtime restarts', async () => {
  const root = await directory()
  const ctx = await boot(root, true)
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  vi.spyOn(ctx.remoteAccess, 'allows').mockImplementation(resource => resource.kind === 'session' && resource.id !== deniedSession)
  const first = await inbox.list({ limit: 1 }, peer.signal)
  expect(first.items).toEqual([{ kind: 'artifact', id: sealedId, occurredAt: now, name: 'owned.txt', bytes: 3 }])
  expect(first.nextBefore).toEqual({ id: sealedId, occurredAt: now })
  if (first.nextBefore === undefined) throw new Error('Expected a cursor after the publication')
  const second = await inbox.list({ limit: 1, before: first.nextBefore }, peer.signal)
  expect(second.items).toEqual([{
    kind: 'schedule', id: { kind: 'schedule', sessionId: session, messageId: batchMessage }, occurredAt: now, trigger: 'scheduled',
  }])
  if (second.nextBefore === undefined) throw new Error('Expected a cursor after the delivery')
  const third = await inbox.list({ limit: 1, before: second.nextBefore }, peer.signal)
  expect(third).toEqual({ items: [{
    kind: 'schedule', id: { kind: 'schedule', sessionId: session, messageId: oldMessage }, occurredAt: Date.parse(old),
  }] })
  await expect(inbox.markRead({ ...sealedId, sessionId: deniedSession }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  await expect(inbox.markRead({ ...sealedId, fileIndex: 1 }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  const [firstMark, sameMark] = await Promise.all([inbox.markRead(sealedId, peer.signal), inbox.markRead(sealedId, peer.signal)])
  expect(firstMark).toEqual(sameMark)
  await ctx.fiber.dispose()

  const restarted = await boot(root)
  const owner = caller(restarted, { kind: 'owner' })
  const restored = await owner.inbox.list({ limit: 10 }, owner.peer.signal)
  expect(restored.items).toHaveLength(4)
  expect(restored.items.find(item => item.kind === 'artifact' && item.id.sessionId === session)).toMatchObject(firstMark)
  expect(restored.items.filter(item => item.kind === 'schedule')).toEqual([...second.items, ...third.items])
  await expect(owner.inbox.markRead(sealedId, owner.peer.signal)).resolves.toEqual(firstMark)
})

it('admits no guests and signals a fresh read on follow, publication and committed marks', async () => {
  const root = await directory()
  const ctx = await boot(root, true)
  const guest = caller(ctx, { kind: 'employee-inbox-test-guest' })
  await expect(guest.inbox.list({ limit: 1 }, guest.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  await expect(guest.inbox.unreadCount(guest.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  await expect(guest.inbox.markRead(sealedId, guest.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  await expect(guest.inbox.follow(guest.peer.signal)[Symbol.asyncIterator]().next())
    .rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  await expect(inbox.list({ limit: 101 }, peer.signal)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  const disconnect = new AbortController()
  const updates = inbox.follow(disconnect.signal)[Symbol.asyncIterator]()
  try {
    await expect(updates.next()).resolves.toEqual({ value: true, done: false })
    const next = updates.next()
    let invalidated = false
    void next.then(() => { invalidated = true })
    const live = await createLiveSession(ctx, { id: brandString<SessionId>('new-session') })
    live.append('deliverables/presented', {
      turn: 1, callId: brandString<ToolCallId>('legacy'), files: [{ path: '/private/legacy.txt' }],
    })
    expect(await ctx.sessions.flush(live)).toBe(true)
    expect(invalidated).toBe(false)
    const ref = await ctx.attachments.saveFile({ name: 'new.txt', data: new Uint8Array([68]) })
    live.append('deliverables/presented', { turn: 1, callId: brandString<ToolCallId>('new-call'), files: [{ path: '/private/new.txt' }], snapshots: [ref] })
    await expect(next).resolves.toEqual({ value: true, done: false })
    expect((await inbox.list({ limit: 10 }, peer.signal)).items).toContainEqual(expect.objectContaining({ name: 'new.txt' }))
    const afterSchedule = updates.next()
    await ctx.schedule.remoteEdit({ id: ScheduleId('schedule-b'), action: 'delete' })
    await expect(afterSchedule).resolves.toEqual({ value: true, done: false })
    const afterMark = updates.next()
    const mark = await inbox.markRead(sealedId, peer.signal)
    await expect(afterMark).resolves.toEqual({ value: true, done: false })
    expect((await inbox.list({ limit: 10 }, peer.signal)).items.find(row => row.kind === 'artifact' && row.id.sessionId === session)).toMatchObject(mark)
  } finally {
    disconnect.abort()
    await updates.return?.()
  }
})

it('counts every authorized unread receipt beyond one page and de-duplicates shared deliveries', async () => {
  const ctx = await boot(await directory(), true, { moreSources: true })
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(8)
  vi.spyOn(ctx.remoteAccess, 'allows').mockImplementation(resource => resource.kind === 'session' && resource.id !== deniedSession)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(6)

  const live = await createLiveSession(ctx, { id: brandString<SessionId>('badge-session') })
  const snapshot = await ctx.attachments.saveFile({ name: 'badge.txt', data: new Uint8Array([42]) })
  const snapshots = Array.from({ length: 105 }, () => snapshot)
  const files = snapshots.map(({ name }) => ({ path: `/private/${name}` }))
  live.append('deliverables/presented', { turn: 1, callId: brandString<ToolCallId>('badge'), files, snapshots })
  expect(await ctx.sessions.flush(live)).toBe(true)
  expect((await inbox.list({ limit: 100 }, peer.signal)).items).toHaveLength(100)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(111)
  await inbox.markRead(sealedId, peer.signal)
  await inbox.markRead({ kind: 'schedule', sessionId: session, messageId: batchMessage }, peer.signal)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(109)
  await inbox.markAllRead(peer.signal)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(0)

  live.append('deliverables/presented', {
    turn: 1, callId: brandString<ToolCallId>('after-badge'), files: files.slice(0, 1), snapshots: [snapshot],
  })
  expect(await ctx.sessions.flush(live)).toBe(true)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(1)
})

it('pages all equal-time publications and delivery messages in deterministic source order', async () => {
  const ctx = await boot(await directory(), true, { moreSources: true })
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const full = await inbox.list({ limit: 100 }, peer.signal)
  expect(full.items.map(item => item.id)).toEqual([
    { ...sealedId, sessionId: deniedSession },
    { ...sealedId, eventSeq: SessionSeq(2) },
    sealedId,
    { ...sealedId, fileIndex: 1 },
    { kind: 'schedule', sessionId: deniedSession, messageId: batchMessage },
    { kind: 'schedule', sessionId: session, messageId: batchMessage },
    { kind: 'schedule', sessionId: session, messageId: brandString<MessageId>('batch-2') },
    { kind: 'schedule', sessionId: session, messageId: oldMessage },
  ])
  for (const [index, row] of full.items.entries()) {
    const previous = full.items[index - 1]
    if (previous === undefined) continue
    expect(compareInboxItems(previous, row)).toBeLessThan(0)
    expect(compareInboxItems(row, previous)).toBeGreaterThan(0)
  }
  let first = await inbox.list({ limit: 1 }, peer.signal)
  expect(first.nextBefore).toBeDefined()
  const paged = [...first.items]
  while (first.nextBefore !== undefined) {
    first = await inbox.list({ limit: 1, before: first.nextBefore }, peer.signal)
    paged.push(...first.items)
  }
  expect(paged).toEqual(full.items)

  const scheduleId = { kind: 'schedule', sessionId: session, messageId: oldMessage } as const
  const saved = await inbox.markRead(scheduleId, peer.signal)
  expect((await inbox.list({ limit: 100 }, peer.signal)).items.at(-1)).toMatchObject({ id: scheduleId, ...saved })
  await expect(inbox.markRead({ ...scheduleId, messageId: brandString<MessageId>('missing') }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
})

it('rejects unusable coordinates and preserves an empty source as an empty page', async () => {
  const ctx = await boot(await directory())
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  await expect(inbox.list({ limit: 1 }, peer.signal)).resolves.toEqual({ items: [] })
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(0)
  await expect(inbox.unreadCount(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  const invalidId = { ...sealedId, sessionId: brandString<SessionId>('') }
  for (const request of [
    { limit: 0 }, { limit: 1.5 }, { limit: 1, before: { id: invalidId, occurredAt: now } },
    { limit: 1, before: { id: sealedId, occurredAt: 0.5 } },
    { limit: 1, before: { id: sealedId, occurredAt: 8_640_000_000_000_001 } },
  ]) {
    await expect(inbox.list(request, peer.signal)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  }
  await expect(inbox.markRead(invalidId, peer.signal)).rejects.toMatchObject({ code: 'gateway/bad-request' })
})

it('reports an unavailable inbox while the read store starts or a retained source cannot be read', async () => {
  const ctx = await boot(await directory(), false, { pauseInbox: true })
  const starting = Promise.withResolvers<undefined>()
  const open = Promise.withResolvers<undefined>()
  const originalOpen = ctx.storageDomain.open.bind(ctx.storageDomain)
  vi.spyOn(ctx.storageDomain, 'open').mockImplementation(async (spec) => {
    starting.resolve(undefined)
    await open.promise
    return originalOpen(spec)
  })
  const ready = ctx.plugin(EmployeeInbox).await()
  try {
    await starting.promise
    const owner = caller(ctx, { kind: 'owner' })
    await expect(owner.inbox.list({ limit: 1 }, owner.peer.signal))
      .rejects.toMatchObject({ code: 'employee-inbox/unavailable' })
  } finally {
    open.resolve(undefined)
    await ready
  }

  const owner = caller(ctx, { kind: 'owner' })
  vi.spyOn(ctx.schedule, 'inboxDeliverySnapshot').mockRejectedValueOnce(new Error('task store stopped'))
  await expect(owner.inbox.unreadCount(owner.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/unavailable' })
  vi.spyOn(ctx.schedule, 'inboxDeliveries').mockRejectedValueOnce(new Error('task store stopped'))
  await expect(owner.inbox.list({ limit: 1 }, owner.peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/unavailable' })
  await expect(owner.inbox.list({ limit: 1 }, owner.peer.signal)).resolves.toEqual({ items: [] })
})

function durableReadDomain(ctx: Context): Domain.Domain<typeof employeeInboxDomain> {
  const open = ctx.storageDomain.get(employeeInboxDomain.name)
  if (open === undefined) throw new Error('Expected open employee Inbox domain')
  return open as Domain.Domain<typeof employeeInboxDomain>
}

it('marks both captured sources atomically and leaves same-time arrivals unread after restart', async () => {
  const root = await directory()
  const ctx = await boot(root, true)
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  onTestFinished(() => { clock.mockRestore() })
  const live = await createLiveSession(ctx, { id: brandString<SessionId>('bulk-live-session') })
  const publish = async (name: string) => {
    const ref = await ctx.attachments.saveFile({ name, data: new Uint8Array([68]) })
    live.append('deliverables/presented', {
      turn: 1, callId: brandString<ToolCallId>(name), files: [{ path: `/private/${name}` }], snapshots: [ref],
    })
    expect(await ctx.sessions.flush(live)).toBe(true)
  }
  await publish('before.txt')
  const individual = await inbox.markRead(sealedId, peer.signal)
  const started = Promise.withResolvers<undefined>()
  const allowCommit = Promise.withResolvers<undefined>()
  const global = durableReadDomain(ctx).global
  const set = global.set.bind(global)
  vi.spyOn(global, 'set').mockImplementationOnce(async (snapshot) => {
    started.resolve(undefined)
    await allowCommit.promise
    await set(snapshot)
  })

  clock.mockReturnValue(now + 1_000)
  const acknowledgement = inbox.markAllRead(peer.signal)
  try {
    await started.promise
    clock.mockReturnValue(now)
    await publish('same-time.txt')
    clock.mockReturnValue(now - 1)
    await publish('clock-rollback.txt')

    const schedule = ctx.storageDomain.get(scheduleDomain.name)
    const table = schedule?.table('tasks') as Domain.KvTable<ReturnType<typeof ScheduleId>, ScheduleTask> | undefined
    if (table === undefined) throw new Error('Expected open Schedule domain')
    const id = ScheduleId('schedule-a')
    const task = table.get(id)
    if (task?.lastDelivery === undefined) throw new Error('Expected a previous receipt')
    const late = { ...task.lastDelivery, messageId: brandString<MessageId>('same-time-receipt') }
    await table.put(id, {
      ...task, lastDelivery: late,
      deliveryHistory: { ...task.deliveryHistory, records: [...task.deliveryHistory.records, late] },
    })

    const pending = await inbox.list({ limit: 100 }, peer.signal)
    expect(pending.items.filter(item => item.readAt !== undefined)).toHaveLength(1)
  } finally {
    allowCommit.resolve(undefined)
    await acknowledgement
  }
  const bulk = await acknowledgement
  expect(bulk).toEqual({ readAt: now + 1_000 })
  const page = await inbox.list({ limit: 100 }, peer.signal)
  const arrivedLater = page.items.filter(item => item.readAt === undefined)
  expect(arrivedLater.map(item => item.kind === 'artifact' ? item.name : item.kind === 'schedule' ? item.id.messageId : item.id.refusalId)).toEqual([
    'same-time.txt', 'same-time-receipt', 'clock-rollback.txt',
  ])
  const seen = page.items.find(item => item.kind === 'artifact' && item.name === 'before.txt')
  if (seen === undefined) throw new Error('Expected the publication captured in the bulk write')
  await expect(inbox.markRead(seen.id, peer.signal)).resolves.toEqual(bulk)
  await expect(inbox.markRead(sealedId, peer.signal)).resolves.toEqual(individual)
  await ctx.fiber.dispose()

  clock.mockReturnValue(now + 2_000)
  const restarted = caller(await boot(root), { kind: 'owner' })
  await expect(restarted.inbox.list({ limit: 100 }, restarted.peer.signal)).resolves.toEqual(page)
  const nextBulk = await restarted.inbox.markAllRead(restarted.peer.signal)
  expect(nextBulk).toEqual({ readAt: now + 2_000 })
  await expect(restarted.inbox.markRead(seen.id, restarted.peer.signal)).resolves.toEqual(bulk)
  await expect(restarted.inbox.markRead(sealedId, restarted.peer.signal)).resolves.toEqual(individual)
  for (const late of arrivedLater) {
    await expect(restarted.inbox.markRead(late.id, restarted.peer.signal)).resolves.toEqual(nextBulk)
  }
})

it('protects bulk marking and leaves the retained sources unread when a durable commit fails', async () => {
  const ctx = await boot(await directory(), true, { moreSources: true })
  const guest = caller(ctx, { kind: 'employee-inbox-test-guest' })
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const snapshot = vi.spyOn(ctx.artifacts, 'publicationWatermarks')
  await expect(guest.inbox.markAllRead(guest.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  expect(snapshot).not.toHaveBeenCalled()
  const original = await inbox.list({ limit: 100 }, peer.signal)
  expect(original.items.length).toBeGreaterThan(0)
  vi.spyOn(durableReadDomain(ctx).global, 'set').mockRejectedValueOnce(new Error('read state storage is unavailable'))
  await expect(inbox.markAllRead(peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/unavailable' })
  await expect(inbox.list({ limit: 100 }, peer.signal)).resolves.toEqual(original)
  const access = vi.spyOn(ctx.remoteAccess, 'allows')
    .mockImplementation(resource => resource.kind === 'session' && resource.id !== deniedSession)
  const result = await inbox.markAllRead(peer.signal)
  access.mockRestore()
  expect((await inbox.list({ limit: 100 }, peer.signal)).items).toEqual(original.items.map(item =>
    item.kind !== 'schedule-refusal' && item.id.sessionId === deniedSession ? item : { ...item, ...result }))
})

it('acknowledges retained publications beyond the largest page', async () => {
  const ctx = await boot(await directory(), true)
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const live = await createLiveSession(ctx, { id: brandString<SessionId>('large-publication-session') })
  const snapshot = await ctx.attachments.saveFile({ name: 'large.txt', data: new Uint8Array([68]) })
  const snapshots = Array.from({ length: 102 }, (_, i) => ({ ...snapshot, name: `published-${i}.txt` }))
  live.append('deliverables/presented', {
    turn: 1, callId: brandString<ToolCallId>('multi-file'),
    files: snapshots.map(({ name }) => ({ path: `/private/${name}` })), snapshots,
  })
  expect(await ctx.sessions.flush(live)).toBe(true)
  const page = await inbox.list({ limit: 100 }, peer.signal)
  expect(page.items).toHaveLength(100)
  if (page.nextBefore === undefined) throw new Error('Expected additional rows beyond the largest page')
  const receipt = await inbox.markAllRead(peer.signal)
  const retained = await inbox.list({ limit: 100, before: page.nextBefore }, peer.signal)
  expect(retained.items).toHaveLength(6)
  expect(retained.items.every(item => item.readAt === receipt.readAt)).toBe(true)
})

it('reads the recorded outcome of an exact authorized delivery without activating its Session', async () => {
  const ctx = await boot(await directory(), true)
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const allows = vi.spyOn(ctx.remoteAccess, 'allows')
    .mockImplementation(resource => resource.kind === 'session' && resource.id === session)
  const message = createUserMessage({ content: [{ type: 'text', text: 'Review the scheduled report' }], source: { kind: 'schedule' } })
  {
    await using writer = await ctx.sessionPersistence.open(session, 'write')
    await writer.append([
      { type: 'turn/start', seq: SessionSeq(2), time: now, data: { turn: 1 } },
      { type: 'step/start', seq: SessionSeq(3), time: now, data: { turn: 1, step: 1 } },
      { type: 'user/message', seq: SessionSeq(4), time: now, data: { ...message, id: batchMessage }, surfaceOp: 'append' },
      { type: 'step/end', seq: SessionSeq(5), time: now, data: { turn: 1, step: 1 } },
      { type: 'turn/end', seq: SessionSeq(6), time: now,
        data: { turn: 1, reason: { kind: 'error', error: { code: 'QUOTA', message: 'private gateway diagnostics' } } } },
    ])
    await writer.flush()
  }
  const id = { kind: 'schedule', sessionId: session, messageId: batchMessage } as const
  await expect(inbox.deliveryOutcome(id, peer.signal))
    .resolves.toEqual({ kind: 'turn', turn: 1, outcome: 'error', failureReason: 'quota' })
  await expect(inbox.deliveryOutcome({ ...id, messageId: oldMessage }, peer.signal)).resolves.toEqual({ kind: 'unknown' })
  expect(ctx.agents.get(session)).toBeUndefined()
  await expect(inbox.deliveryOutcome({ ...id, messageId: brandString<MessageId>('') }, peer.signal))
    .rejects.toMatchObject({ code: 'gateway/bad-request' })

  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  await expect(inbox.deliveryOutcome({ ...id, sessionId: deniedSession }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  await expect(inbox.deliveryOutcome({ ...id, messageId: brandString<MessageId>('never-delivered') }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  const guest = caller(ctx, { kind: 'employee-inbox-test-guest' })
  await expect(guest.inbox.deliveryOutcome(id, guest.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/owner-required' })
  expect(open).not.toHaveBeenCalled()

  allows.mockReturnValueOnce(true).mockReturnValueOnce(false)
  await expect(inbox.deliveryOutcome(id, peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  expect(open).toHaveBeenCalledOnce()
})

it('paginates same-time missing-target notices and preserves their independent read status after restart', async () => {
  const root = await directory()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  onTestFinished(() => { clock.mockRestore() })
  const ctx = await boot(root, true)
  const { inbox, peer } = caller(ctx, { kind: 'owner' })
  const allows = vi.spyOn(ctx.remoteAccess, 'allows')
    .mockImplementation(resource => resource.kind === 'session' && resource.id === session)
  const record = await ctx.schedule.create({
    title: 'Review a missing target', prompt: 'Private failed attempt', timing: { kind: 'after', after_seconds: 3600 },
    target: { kind: 'session', sessionId: session },
  })
  const missing = new RemoteError('session/not-found', 'Private target diagnostic', { sessionId: session })
  ctx.on('schedule/resolve-agent', (id, next) => id === session ? Promise.reject(missing) : next())
  await expect(ctx.schedule.run({ id: record.id })).rejects.toBe(missing)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(4)
  const all = []
  let before: Awaited<ReturnType<typeof inbox.list>>['nextBefore']
  for (let index = 0; index < 4; index++) {
    const page = await inbox.list({ limit: 1, ...(before === undefined ? {} : { before }) }, peer.signal)
    expect(page.items).toHaveLength(1)
    if (index < 3) expect(page.nextBefore).toBeDefined()
    else expect(page.nextBefore).toBeUndefined()
    before = page.nextBefore
    all.push(page.items[0])
  }
  expect(all.map(row => row?.kind)).toEqual(['artifact', 'schedule', 'schedule-refusal', 'schedule'])
  const failure = all[2]
  if (failure?.kind !== 'schedule-refusal') throw new Error('Expected a retained rejection')
  const refusalId: unknown = expect.any(String)
  expect(failure).toEqual({
    kind: 'schedule-refusal', id: { kind: 'schedule-refusal', taskId: record.id, refusalId },
    title: record.title, occurredAt: now, trigger: 'manual',
  })
  allows.mockReturnValue(false)
  await expect(inbox.list({ limit: 1 }, peer.signal)).resolves.toEqual({ items: [failure] })
  allows.mockImplementation(resource => resource.kind === 'session' && resource.id === session)
  await expect(inbox.markRead({ ...failure.id, taskId: ScheduleId('schedule-a') }, peer.signal))
    .rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  await expect(inbox.markRead(failure.id, peer.signal)).resolves.toEqual({ readAt: now })
  clock.mockReturnValue(now + 1)
  await expect(inbox.markAllRead(peer.signal)).resolves.toEqual({ readAt: now + 1 })
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(0)
  clock.mockReturnValue(now)
  await expect(ctx.schedule.run({ id: record.id })).rejects.toBe(missing)
  await expect(inbox.unreadCount(peer.signal)).resolves.toBe(1)
  await ctx.fiber.dispose()

  const current = await boot(root)
  const restored = caller(current, { kind: 'owner' })
  vi.spyOn(current.remoteAccess, 'allows').mockImplementation(resource => resource.kind === 'session' && resource.id === session)
  const page = await restored.inbox.list({ limit: 10 }, restored.peer.signal)
  expect(page.items.find(item => item.kind === 'schedule-refusal' && item.readAt === now)).toEqual({ ...failure, readAt: now })
  expect(page.items.filter(item => item.readAt === undefined)).toMatchObject([{ kind: 'schedule-refusal' }])
  await expect(restored.inbox.unreadCount(restored.peer.signal)).resolves.toBe(1)
  await current.schedule.remoteEdit({ id: record.id, action: 'delete' })
  await expect(restored.inbox.markRead(failure.id, restored.peer.signal)).rejects.toMatchObject({ code: 'employee-inbox/not-found' })
  await expect(restored.inbox.unreadCount(restored.peer.signal)).resolves.toBe(0)
})
