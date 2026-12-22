/** The catalogue reads only durable publications and keeps one index across pages. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment/types'
import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import OfficeKit, { Config as OfficeKitConfig } from '@deepseek-ai/dsh-office-kit'
import type { ToolCallId } from '@hqzyai/dsh-llm/types'
import { SESSION_FORMAT_VERSION, SessionLogOffset, SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SessionQueryEngine, { SessionQueryError } from '@deepseek-ai/dsh-session-query'
import SessionStore from '@deepseek-ai/dsh-session-store'
import type { Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ArtifactCatalogue } from '../src/catalogue.ts'
import Artifacts from '../src/index.ts'
import { ARTIFACT_DOWNLOAD_PATH, ARTIFACT_OFFICE_PREVIEW_PATH } from '../src/types.ts'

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
  stop()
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
  await expect(ctx.artifacts.resolve({ sessionId: sessionId('a'), eventSeq: SessionSeq(0), fileIndex: 0 }, signal))
    .resolves.toEqual(snapshot)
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

it('converts the sealed DOCX through the native provider for the owner', async ({ skip }) => {
  const { ctx, store, root } = await fixture()
  await ctx.plugin(Connection, { trustedHosts: [] })
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(LocalAttachmentStore, { dshHome: root })
  await ctx.plugin(OfficeKit, OfficeKitConfig({ outputDirectory: join(root, 'outputs') }))
  const engine = await ctx.officeKit.discoverRuntime()
  if (engine?.backend !== 'native') return skip('Native LibreOffice Kit is not installed on this host')
  // This native startup shares CPU with the rest of the test lane. The deadline has separate tests.
  await ctx.plugin(Artifacts, { officePreviewTimeoutMs: 25_000 })

  const name = 'published.docx'
  const original = await readFile(new URL('../../../bundle/web-app/tests/fixtures/document-conversion.docx', import.meta.url))
  const workspacePath = join(root, name)
  await writeFile(workspacePath, original)
  const snapshot = await ctx.attachments.saveFile({ name, data: await readFile(workspacePath) })
  const event = presentation(name, 0, 100)
  await store(sessionId('office'), [{ ...event, data: { ...event.data, files: [{ path: workspacePath }], snapshots: [snapshot] } }])
  const overwritten = 'This mutable path no longer contains an Office document.'
  await writeFile(workspacePath, overwritten)

  const owner = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  const guest = ctx.connection.createPeer({ principal: { kind: 'artifacts-test-guest' } })
  const handler = ctx.connection.createSharedFetchHandler('/api')
  const url = (path: string) => new Request(`http://localhost${path}?sessionId=office&eventSeq=0&fileIndex=0`)
  const read = vi.spyOn(ctx.attachments, 'readFileStream')
  expect((await handler.fetch(url(ARTIFACT_OFFICE_PREVIEW_PATH), guest)).status).toBe(403)
  expect(read).not.toHaveBeenCalled()

  const response = await handler.fetch(url(ARTIFACT_OFFICE_PREVIEW_PATH), owner)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/pdf')
  expect(response.headers.get('cache-control')).toBe('private, no-store, no-transform')
  const pdf = Buffer.from(await response.arrayBuffer())
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(response.headers.get('content-length')).toBe(String(pdf.length))
  expect(read).toHaveBeenCalledExactlyOnceWith(snapshot, expect.any(AbortSignal))

  const source = await handler.fetch(url(ARTIFACT_DOWNLOAD_PATH), owner)
  expect(Buffer.from(await source.arrayBuffer())).toEqual(original)
  expect(await readFile(workspacePath, 'utf8')).toBe(overwritten)
}, 45_000)

it('orders equal publication times by session, descending event sequence, and file index', async () => {
  const { index, store } = await fixture()
  const same = presentation('one.zip', 1, 100)
  const together: SessionEvent<'deliverables/presented'> = {
    ...same,
    data: {
      ...same.data,
      files: [...same.data.files, { path: '/private/work/two.zip' }],
      snapshots: [...same.data.snapshots!, { attachmentId, name: 'two.zip', bytes: 3 }],
    },
  }
  await store(sessionId('a'), [presentation('zero.zip', 0, 100), together])
  await store(sessionId('z'), [presentation('last.zip', 0, 100), presentation('older.zip', 1, 99)])

  const page = await index.page({ kind: 'other', limit: 2 }, signal, allow)
  expect(page.items.map(item => item.name)).toEqual(['one.zip', 'two.zip'])
  if (page.nextBefore === undefined) throw new Error('Expected another page of tied publications.')
  const next = await index.page({ kind: 'other', before: page.nextBefore }, signal, allow)
  expect(next.items.map(item => item.name)).toEqual(['zero.zip', 'last.zip', 'older.zip'])
  const lastAtSameTime = next.items.find(item => item.name === 'last.zip')
  if (lastAtSameTime === undefined) throw new Error('Expected the last receipt at the shared publication time.')
  const afterLast = await index.page({ before: { ...lastAtSameTime.receipt, publishedAt: lastAtSameTime.publishedAt } }, signal, allow)
  expect(afterLast.items.map(item => item.name)).toEqual(['older.zip'])
  const older = await index.page({}, signal, allow, 100)
  expect(older.items.map(item => item.name)).toEqual(['older.zip'])
})

it.each([
  { limit: 1.2 },
  { limit: 101 },
  { publishedSince: 8_640_000_000_000_001 },
  { publishedSince: Number.NaN },
  { before: { sessionId: sessionId('a'), eventSeq: SessionSeq(0), fileIndex: 0, publishedAt: -1 } },
  { before: { sessionId: sessionId('a'), eventSeq: brandNumber<SessionSeq>(-1), fileIndex: 0, publishedAt: 0 } },
])('rejects ill-formed page requests before reading persistence', async (request) => {
  const { index, ctx } = await fixture()
  const list = vi.spyOn(ctx.sessionPersistence, 'list')
  await expect(index.page(request, signal, allow)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  expect(list).not.toHaveBeenCalled()
})

it.each(['missing entry', 'null entry'])('refuses a malformed snapshot list and retries (%s)', async (damage) => {
  const { index, store, ctx } = await fixture()
  const event = presentation('report.pdf', 0, 100)
  const id = sessionId('damaged')
  await store(id, [event])
  const open = ctx.sessionPersistence.open.bind(ctx.sessionPersistence)
  vi.spyOn(ctx.sessionPersistence, 'open').mockImplementationOnce(async (...args) => {
    const handle = await open(...args)
    const corrupt = { ...event, data: { ...event.data } }
    Object.defineProperty(corrupt.data, 'snapshots', { value: damage === 'null entry' ? [null] : [] })
    vi.spyOn(handle, 'read').mockResolvedValueOnce({ events: [corrupt], eventState: 'detached' })
    return handle
  })
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toEqual(['report.pdf'])
})

it('walks past an exact batch of legacy events before ending a cold scan', async () => {
  const { index, store, ctx } = await fixture()
  const id = sessionId('one-batch')
  await store(id, Array.from({ length: 256 }, (_, seq) => presentation('legacy.pdf', seq, 100, false)))
  const open = ctx.sessionPersistence.open.bind(ctx.sessionPersistence)
  const offsets: number[] = []
  vi.spyOn(ctx.sessionPersistence, 'open').mockImplementationOnce(async (...args) => {
    const handle = await open(...args)
    const read = handle.read.bind(handle)
    vi.spyOn(handle, 'read').mockImplementation((offset = 0, ...rest) => {
      offsets.push(offset)
      return read(offset, ...rest)
    })
    return handle
  })
  await expect(index.page({}, signal, allow)).resolves.toEqual({ items: [] })
  expect(offsets).toEqual([0, 256])
})

it('waits for durable live-log barriers both during rebuild and after an announcement', async () => {
  const { ctx, index } = await fixture()
  const live = await createLiveSession(ctx, { id: sessionId('live-cuts') })
  live.append('turn/start', { turn: 1 })
  live.append('deliverables/presented', presentation('legacy.pdf', 0, 100, false).data)
  live.append('deliverables/presented', presentation('first.pdf', 0, 100).data)
  const flush = vi.spyOn(ctx.sessions, 'flush').mockResolvedValueOnce(false)
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toEqual(['first.pdf'])

  live.append('deliverables/presented', presentation('second.pdf', 0, 101).data)
  flush.mockResolvedValueOnce(false)
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toContain('second.pdf')
})

it('keeps an announcement pending when the durable cut is incomplete', async () => {
  const { ctx, index } = await fixture()
  await expect(index.page({}, signal, allow)).resolves.toEqual({ items: [] })
  const live = await createLiveSession(ctx, { id: sessionId('short-cut') })
  const open = ctx.sessionPersistence.open.bind(ctx.sessionPersistence)
  vi.spyOn(ctx.sessionPersistence, 'open').mockImplementationOnce(async (...args) => {
    const handle = await open(...args)
    vi.spyOn(handle, 'read').mockResolvedValueOnce({ events: [], eventState: 'detached' })
    return handle
  })
  live.append('deliverables/presented', presentation('sealed.pdf', 0, 100).data)
  await expect(index.page({}, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toEqual(['sealed.pdf'])
})

it('reads a pending publication after its live Session has closed', async () => {
  const { ctx, index } = await fixture()
  await expect(index.page({}, signal, allow)).resolves.toEqual({ items: [] })
  const id = sessionId('closed')
  const fiber = ctx.plugin({
    inject: ['sessions', 'sessionData'],
    async apply(scope: Context) {
      const live = await createLiveSession(scope, { id })
      live.append('deliverables/presented', presentation('closed.pdf', 0, 100).data)
      await expect(scope.sessions.flush(live)).resolves.toBe(true)
    },
  })
  await fiber.await()
  await fiber.dispose()
  expect(ctx.sessions.get(id)).toBeUndefined()
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toEqual(['closed.pdf'])
})

it('preserves a new announcement made while an earlier cut is reading', async () => {
  const { ctx, index } = await fixture()
  await expect(index.page({}, signal, allow)).resolves.toEqual({ items: [] })
  const live = await createLiveSession(ctx, { id: sessionId('moving-cut') })
  const entered = Promise.withResolvers<undefined>()
  const proceed = Promise.withResolvers<undefined>()
  const open = ctx.sessionPersistence.open.bind(ctx.sessionPersistence)
  vi.spyOn(ctx.sessionPersistence, 'open').mockImplementationOnce(async (...args) => {
    entered.resolve(undefined)
    await proceed.promise
    return open(...args)
  })
  live.append('deliverables/presented', presentation('first-cut.pdf', 0, 100).data)
  const first = index.page({}, signal, allow)
  try {
    await entered.promise
    live.append('deliverables/presented', presentation('second-cut.pdf', 0, 101).data)
    await expect(ctx.sessions.flush(live)).resolves.toBe(true)
  } finally {
    proceed.resolve(undefined)
  }
  expect((await first).items.map(item => item.name)).toEqual(['first-cut.pdf'])
  expect((await index.page({}, signal, allow)).items.map(item => item.name)).toEqual(['second-cut.pdf', 'first-cut.pdf'])
})

class TitleQueryFixture extends SessionQueryEngine {
  override searchSessions(): Promise<never> {
    return Promise.reject(new Error('Full text search is outside this fixture'))
  }

  override searchEvents(): Promise<never> {
    return Promise.reject(new Error('Full text search is outside this fixture'))
  }
}

function namedSession(title: string, seq: number): SessionEvent<'session/title'> {
  return { type: 'session/title', seq: SessionSeq(seq), time: 0, data: { title, messageSeqs: [], source: { kind: 'user' } } }
}

async function searchFixture() {
  const host = await fixture()
  await host.ctx.plugin(SessionProjection)
  await host.ctx.plugin(TitleQueryFixture)
  return host
}

it('searches matching sealed names without querying Session titles and bounds the input', async () => {
  const { ctx, index, store } = await searchFixture()
  const id = sessionId('file-only')
  await store(id, [presentation('Release.PDF', 0, 100)])
  const titles = vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots')
  expect((await index.page({ query: '  ReLeAsE  ' }, signal, allow)).items.map(item => item.name)).toEqual(['Release.PDF'])
  expect((await index.page({ query: '   ' }, signal, allow)).items.map(item => item.name)).toEqual(['Release.PDF'])
  await expect(index.page({ query: 'x'.repeat(129) }, signal, allow)).rejects.toMatchObject({ code: 'gateway/bad-request' })
  expect(titles).not.toHaveBeenCalled()
})

it('matches the latest durable title in one authorized batch before limiting the page', async () => {
  const { ctx, index, store } = await searchFixture()
  const named = sessionId('named')
  const denied = sessionId('denied')
  const untitled = sessionId('untitled')
  const unrelated = sessionId('unrelated')
  await store(named, [
    namedSession('Old conversation title', 0),
    presentation('First.pdf', 1, 108),
    presentation('Second.txt', 2, 107),
    presentation('Sheet.xlsx', 3, 110),
    namedSession('Café Launch', 4),
  ])
  await store(denied, [namedSession('Café Launch', 0), presentation('Private.pdf', 1, 109)])
  await store(untitled, [presentation('Untitled.pdf', 0, 112)])
  await store(unrelated, [namedSession('Something unrelated', 0), presentation('Unrelated.pdf', 1, 111)])
  const titles = vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots')
  const allows = (id: SessionId) => id !== denied
  const request = { kind: 'document', query: 'CAFÉ', limit: 1 } as const
  const first = await index.page(request, signal, allows)
  expect(first.items.map(item => item.name)).toEqual(['First.pdf'])
  expect(titles).toHaveBeenCalledExactlyOnceWith([untitled, unrelated, named], expect.any(AbortSignal))
  if (first.nextBefore === undefined) throw new Error('Expected another matching publication.')
  const second = await index.page({ ...request, before: first.nextBefore }, signal, allows)
  expect(second.items.map(item => item.name)).toEqual(['Second.txt'])
  expect(titles).toHaveBeenLastCalledWith([named], expect.any(AbortSignal))
  expect((await index.page({ query: 'Old conversation' }, signal, allows)).items).toEqual([])
})

it('reads titles once per authorized Session on the requested publication page', async () => {
  const { ctx, index, store } = await searchFixture()
  const named = sessionId('named-on-page')
  const denied = sessionId('denied-for-title')
  const older = sessionId('older-page')
  await store(named, [namedSession('Quarterly review', 0), presentation('Agenda.pdf', 1, 110), presentation('Minutes.md', 2, 109)])
  await store(denied, [namedSession('Confidential review', 0), presentation('Private.pdf', 1, 112)])
  await store(older, [namedSession('Prior review', 0), presentation('Previous.pdf', 1, 108)])
  const titles = vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots')
  const allows = (id: SessionId) => id !== denied
  const request = { includeSourceTitles: true, limit: 2 }
  const first = await index.page(request, signal, allows)
  expect(first.items.map(({ name, sourceTitle }) => [name, sourceTitle])).toEqual([
    ['Agenda.pdf', 'Quarterly review'], ['Minutes.md', 'Quarterly review'],
  ])
  expect(titles).toHaveBeenCalledExactlyOnceWith([named], expect.any(AbortSignal))
  if (first.nextBefore === undefined) throw new Error('Expected another publication page.')
  const second = await index.page({ ...request, before: first.nextBefore }, signal, allows)
  expect(second.items).toMatchObject([{ name: 'Previous.pdf', sourceTitle: 'Prior review' }])
  expect(titles).toHaveBeenLastCalledWith([older], expect.any(AbortSignal))

  titles.mockClear()
  const matches = await index.page({ includeSourceTitles: true, query: 'review' }, signal, allows)
  expect(matches.items).toHaveLength(3)
  expect(titles).toHaveBeenCalledExactlyOnceWith([named, older], expect.any(AbortSignal))
})

it('keeps a sealed receipt available if its title lookup fails', async () => {
  const { ctx, index, store } = await searchFixture()
  const failed = sessionId('unreadable-title')
  const named = sessionId('available-title')
  await store(failed, [presentation('Newer.pdf', 0, 101)])
  await store(named, [namedSession('Available review', 0), presentation('Older.pdf', 1, 100)])
  const read = ctx.sessionQuery.readTitleSnapshots.bind(ctx.sessionQuery)
  const titles = vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots')
    .mockImplementationOnce(async (...args) => (await read(...args)).map(result => result.sessionId === failed
      ? { status: 'rejected', sessionId: failed, reason: new Error('Private title provider details') } : result))
    .mockRejectedValueOnce(new Error('Title lookup is offline'))
  const partial = await index.page({ includeSourceTitles: true }, signal, allow)
  expect(partial.items[0]).not.toHaveProperty('sourceTitle')
  expect(partial.items[1]).toMatchObject({ name: 'Older.pdf', sourceTitle: 'Available review' })
  const offline = await index.page({ includeSourceTitles: true }, signal, allow)
  expect(offline.items).toHaveLength(2)
  expect(offline.items.every(item => item.sourceTitle === undefined)).toBe(true)
  expect(titles).toHaveBeenCalledTimes(2)
})

it('recomputes the displayed page if Session access is revoked during a title lookup', async () => {
  const { ctx, index, store } = await searchFixture()
  const retired = sessionId('revoked-title')
  const allowed = sessionId('still-visible')
  await store(retired, [namedSession('Hidden title', 0), presentation('Private.pdf', 1, 101)])
  await store(allowed, [namedSession('Visible title', 0), presentation('Public.pdf', 1, 100)])
  const fetching = Promise.withResolvers<undefined>()
  const finish = Promise.withResolvers<undefined>()
  const read = ctx.sessionQuery.readTitleSnapshots.bind(ctx.sessionQuery)
  vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots').mockImplementationOnce(async (...args) => {
    fetching.resolve(undefined)
    await finish.promise
    return read(...args)
  })
  let access = true
  const allows = (id: SessionId) => id !== retired || access
  const page = index.page({ includeSourceTitles: true, limit: 1 }, signal, allows)
  await fetching.promise
  access = false
  finish.resolve(undefined)
  const current = await page
  expect(current.items).toMatchObject([{ name: 'Public.pdf' }])
  expect(current.items[0]).not.toHaveProperty('sourceTitle')
  expect(current.nextBefore).toBeUndefined()
})

it('reflects a later source rename without a new publication or Session lookup per artifact', async () => {
  const { ctx, index } = await searchFixture()
  const live = await createLiveSession(ctx, { id: sessionId('renamed') })
  live.append('session/title', namedSession('Before the meeting', 0).data)
  live.append('deliverables/presented', presentation('Agenda.pdf', 0, 100).data)
  const initial = await index.page({ query: 'before the meeting' }, signal, allow)
  expect(initial.items.map(item => item.name)).toEqual(['Agenda.pdf'])

  live.append('session/title', namedSession('Briefing complete', 0).data)
  await expect(ctx.sessions.flush(live)).resolves.toBe(true)
  expect((await index.page({ query: 'Before the meeting' }, signal, allow)).items).toEqual([])
  expect((await index.page({ query: 'BRIEFING' }, signal, allow)).items).toEqual(initial.items)
  expect((await index.page({ query: 'Agenda.pdf', includeSourceTitles: true }, signal, allow)).items)
    .toMatchObject([{ name: 'Agenda.pdf', sourceTitle: 'Briefing complete' }])
})

it('ignores deleted source titles and reports operational title failures without partial pages', async () => {
  const { ctx, index, store } = await searchFixture()
  const id = sessionId('source')
  await store(id, [presentation('Report.pdf', 0, 100)])
  const titles = vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots')
    .mockResolvedValueOnce([{
      sessionId: id, status: 'rejected',
      reason: new SessionQueryError('Missing source', 'SESSION_QUERY_SESSION_NOT_FOUND'),
    }])
    .mockResolvedValueOnce([{ sessionId: id, status: 'rejected', reason: new Error('Private provider detail') }])
  expect(await index.page({ query: 'title' }, signal, allow)).toEqual({ items: [] })
  await expect(index.page({ query: 'title' }, signal, allow)).rejects.toMatchObject({
    code: 'artifacts/unavailable', message: 'Published files are temporarily unavailable.',
  })
  await expect(index.page({ query: 'title' }, signal, allow)).resolves.toEqual({ items: [] })
  expect(titles).toHaveBeenCalledTimes(3)
})

it('preserves cancellation and refuses a title search without the metadata service', async () => {
  const { ctx, index, store } = await fixture()
  const id = sessionId('needs-title')
  await store(id, [presentation('Report.pdf', 0, 100)])
  await expect(index.page({ query: 'title' }, signal, allow)).rejects.toMatchObject({ code: 'artifacts/unavailable' })
  await ctx.plugin(SessionProjection)
  await ctx.plugin(TitleQueryFixture)
  const cancellation = new AbortController()
  const started = Promise.withResolvers<undefined>()
  vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots').mockImplementationOnce((_ids, lookupSignal) => {
    started.resolve(undefined)
    return new Promise((_resolve, reject) => {
      lookupSignal?.addEventListener('abort', () => { reject(new DOMException('Title lookup cancelled', 'AbortError')) }, { once: true })
    })
  })
  const page = index.page({ query: 'title' }, cancellation.signal, allow)
  const stopped = expect(page).rejects.toMatchObject({ name: 'AbortError' })
  await started.promise
  cancellation.abort()
  await stopped
})

it('checks Session access again after awaiting the title batch', async () => {
  const { ctx, index, store } = await searchFixture()
  const id = sessionId('private-during-search')
  await store(id, [namedSession('Find me', 0), presentation('Report.pdf', 1, 100)])
  const started = Promise.withResolvers<undefined>()
  const resume = Promise.withResolvers<undefined>()
  const read = ctx.sessionQuery.readTitleSnapshots.bind(ctx.sessionQuery)
  vi.spyOn(ctx.sessionQuery, 'readTitleSnapshots').mockImplementationOnce(async (...args) => {
    started.resolve(undefined)
    await resume.promise
    return read(...args)
  })
  let authorized = true
  const page = index.page({ query: 'Find me' }, signal, () => authorized)
  await started.promise
  authorized = false
  resume.resolve(undefined)
  await expect(page).resolves.toEqual({ items: [] })
})
