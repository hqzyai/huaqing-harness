/** The catalogue reads only durable publications and keeps one index across pages. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import { SESSION_FORMAT_VERSION, SessionLogOffset, SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionStore from '@deepseek-ai/dsh-session-store'
import type { Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ArtifactCatalogue } from '../src/catalogue.ts'
import Artifacts from '../src/index.ts'
import { ARTIFACT_DOWNLOAD_PATH } from '../src/types.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Non-owner catalogue caller in these tests. */
    'artifacts-test-guest': { readonly kind: 'artifacts-test-guest' }
  }
}

const attachmentId = brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`)
const signal = new AbortController().signal
const allow = () => true
const sessionId = (value: string) => brandString<SessionId>(value)

function presentation(name: string, seq: number, time: number, sealed = true): SessionEvent<'deliverables/presented'> {
  return {
    type: 'deliverables/presented',
    seq: SessionSeq(seq),
    time,
    data: {
      turn: 1,
      callId: brandString<ToolCallId>(`call-${seq}`),
      files: [{ path: `/private/work/${name}` }],
      ...(sealed ? { snapshots: [{ attachmentId, name, bytes: 5 }] } : {}),
    },
  }
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-artifacts-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  await ctx.plugin(SessionStore)
  await ctx.plugin(JsonlSessionPersistence, { root, compression: 'none' })
  await ctx.plugin(PersistedSessionDataService)
  const index = new ArtifactCatalogue(ctx)
  async function store(id: SessionId, events: readonly SessionEvent[], inherited = SessionLogOffset(0)) {
    await using writer = await ctx.sessionPersistence.create(
      { id, version: SESSION_FORMAT_VERSION, isSeeded: inherited > 0, createdAt: 0 },
      { inheritedEventCount: inherited },
    )
    await writer.append(events)
    await writer.flush()
  }
  return { ctx, index, store, root }
}

it('pages sealed owned receipts without scanning Session logs again', async () => {
  const { ctx, index, store } = await fixture()
  const first = presentation('first.pdf', 0, 100)
  const base = sessionId('base')
  const child = sessionId('child')
  await store(base, [first, presentation('legacy.pdf', 1, 105, false)])
  await store(child, [
    first,
    { type: 'session/end-seed', time: 106, seq: SessionSeq(1), data: { inherited: true } },
    presentation('child.pdf', 2, 110),
  ], SessionLogOffset(1))
  const opens = vi.spyOn(ctx.sessionPersistence, 'open')

  const page = await index.page({ limit: 1 }, signal, allow)
  expect(page.items).toEqual([{
    receipt: { sessionId: child, eventSeq: 2, fileIndex: 0 }, publishedAt: 110, name: 'child.pdf', bytes: 5,
  }])
  if (page.nextBefore === undefined) throw new Error('Expected another catalogue page.')
  const rest = await index.page({ before: page.nextBefore }, signal, allow)
  expect(rest.items).toEqual([{
    receipt: { sessionId: base, eventSeq: 0, fileIndex: 0 }, publishedAt: 100, name: 'first.pdf', bytes: 5,
  }])
  expect(rest.nextBefore).toBeUndefined()
  expect(await index.resolve(page.items[0]!.receipt, signal)).toEqual({ attachmentId, name: 'child.pdf', bytes: 5 })
  expect(await index.resolve({ sessionId: child, eventSeq: SessionSeq(0), fileIndex: 0 }, signal)).toBeUndefined()
  expect(await index.resolve({ ...page.items[0]!.receipt, fileIndex: 1 }, signal)).toBeUndefined()
  expect(await index.page({ limit: 1 }, signal, id => id === base)).toEqual(rest)
  expect(opens).toHaveBeenCalledTimes(2)
  expect(JSON.stringify({ page, rest })).not.toContain('/private/work/')
  expect(JSON.stringify({ page, rest })).not.toContain(attachmentId)
})

it('filters by filename family and inclusive publication time before paginating', async () => {
  const { index, store } = await fixture()
  await store(sessionId('filtered'), [
    presentation('old.csv', 0, 100),
    presentation('boundary.CSV', 1, 101),
    presentation('memo.pdf', 2, 102),
    presentation('budget.xlsx', 3, 103),
  ])
  const filters = { kind: 'spreadsheet', publishedSince: 101, limit: 1 } as const
  const page = await index.page(filters, signal, allow)
  expect(page.items.map(item => item.name)).toEqual(['budget.xlsx'])
  if (page.nextBefore === undefined) throw new Error('Expected another matching publication.')
  const next = await index.page({ ...filters, before: page.nextBefore }, signal, allow)
  expect(next.items.map(item => item.name)).toEqual(['boundary.CSV'])
  expect(next.nextBefore).toBeUndefined()
  await expect(index.page({ publishedSince: -1 }, signal, allow)).rejects.toMatchObject({ code: 'gateway/bad-request' })
})

it('does not expose an unacknowledged publication and catches up the announced Session', async () => {
  const { ctx, index } = await fixture()
  expect(await index.page({}, signal, allow)).toEqual({ items: [] })
  const live = await createLiveSession(ctx, { id: sessionId('live') })
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  const event = live.append('deliverables/presented', presentation('live.pdf', 0, 100).data)
  const stop = ctx.on('session/flush', () => Promise.reject(new Error('write refused')))
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  expect(open).not.toHaveBeenCalled()
  await stop()
  const page = await index.page({}, signal, allow)
  expect(page.items).toEqual([{
    receipt: { sessionId: live.id, eventSeq: event.seq, fileIndex: 0 },
    publishedAt: event.time, name: 'live.pdf', bytes: 5,
  }])
  expect(await index.page({}, signal, allow)).toEqual(page)
  expect(open).toHaveBeenCalledTimes(1)
})

it('rejects malformed cursors and reports malformed sealed metadata instead of leaking paths', async () => {
  const { index, store } = await fixture()
  await expect(index.page({ limit: 0 }, signal, allow)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  await expect(index.page({ before: {
    sessionId: sessionId('missing'), eventSeq: SessionSeq(0), fileIndex: -1, publishedAt: 12,
  } }, signal, allow)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  await store(sessionId('bad'), [presentation('/private/work/file.pdf', 0, 100)])
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
})

it('admits only an authenticated owner even when called through the Host service', async () => {
  const { ctx, store, root } = await fixture()
  await ctx.plugin(Connection, { trustedHosts: [] })
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(LocalAttachmentStore, { dshHome: root })
  await ctx.plugin(Artifacts)
  const data = new Uint8Array([12, 34, 56])
  const snapshot = await ctx.attachments.saveFile({ name: 'owned.pdf', data })
  const event = presentation('owned.pdf', 0, 100)
  await store(sessionId('a'), [{ ...event, data: { ...event.data, snapshots: [snapshot] } }])
  const caller = (principal: Principal) => {
    const peer = ctx.connection.createPeer({ principal })
    const invocation: RemoteInvocation = {
      request: { namespace: 'artifacts', method: 'list', args: {} },
      service: 'artifacts',
      peer,
      signal: peer.signal,
      uplink: async function* () { return },
    }
    return { peer, artifacts: ctx.extend({ invocation }).artifacts }
  }
  const guest = caller({ kind: 'artifacts-test-guest' })
  const owner = caller({ kind: 'owner' })
  const handler = ctx.connection.createSharedFetchHandler('/api')
  const url = `http://localhost${ARTIFACT_DOWNLOAD_PATH}?sessionId=a&eventSeq=0&fileIndex=0`
  const persistence = vi.spyOn(ctx.sessionPersistence, 'list')
  await expect(ctx.artifacts.list({}, signal)).rejects.toMatchObject({ code: 'artifacts/owner-required' })
  await expect(guest.artifacts.list({}, signal)).rejects.toMatchObject({ code: 'artifacts/owner-required' })
  expect((await handler.fetch(new Request(url), guest.peer)).status).toBe(403)
  expect(persistence).not.toHaveBeenCalled()
  expect((await owner.artifacts.list({}, signal)).items.map(item => item.name)).toEqual(['owned.pdf'])
  const response = await handler.fetch(new Request(url), owner.peer)
  expect(response.status).toBe(200)
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(data)
})

it('coalesces a concurrent cold read and indexes a publication once after a caller cancels', async () => {
  const { ctx, index } = await fixture()
  const list = ctx.sessionPersistence.list.bind(ctx.sessionPersistence)
  const entered = Promise.withResolvers<undefined>()
  const proceed = Promise.withResolvers<undefined>()
  vi.spyOn(ctx.sessionPersistence, 'list').mockImplementationOnce(async (options) => {
    entered.resolve(undefined)
    await proceed.promise
    return list(options)
  })
  const cancelled = new AbortController()
  const first = index.page({}, cancelled.signal, allow)
  const cancelledResult = expect(first).rejects.toMatchObject({ name: 'AbortError' })
  try {
    await entered.promise
    const second = index.page({}, signal, allow)
    cancelled.abort()
    await cancelledResult
    const live = await createLiveSession(ctx, { id: sessionId('during-rebuild') })
    live.append('deliverables/presented', presentation('one.pdf', 0, 100).data)
    proceed.resolve(undefined)
    expect((await second).items.map(item => item.name)).toEqual(['one.pdf'])
    expect((await index.page({}, signal, allow)).items).toHaveLength(1)
  } finally {
    proceed.resolve(undefined)
  }
})
