// @vitest-environment jsdom
/** Mount the source-generated inbox Remote over the Gateway's test carrier. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { apply as gatewayApply, inject as gatewayInject, RemoteStream } from '@deepseek-ai/dsh-api-gateway/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { createSlotRenderer, StaticRemoteAccess } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/client'
import { SessionSeq, type SessionId } from '@deepseek-ai/dsh-session'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { InboxNavigationCount } from '../src/client/InboxNavigationCount.tsx'
import type { InboxInjected } from '../src/client/InboxPage.tsx'
import { apply, inject } from '../src/client/index.ts'
import { en, zh } from '../src/client/locales.ts'
import type { EmployeeInboxArtifact } from '../src/types.ts'

afterEach(cleanup)

const source = brandString<SessionId>('publication-session')
const notice: EmployeeInboxArtifact = {
  kind: 'artifact',
  id: { kind: 'artifact', sessionId: source, eventSeq: SessionSeq(1), fileIndex: 0 },
  name: 'publish.txt', bytes: 17, occurredAt: Date.UTC(2026, 11, 9),
}

function Root({ renderSlot }: PropsRenderSlots<'main' | 'sidebar.panellist' | 'sidebar.panellist.trailing'>) {
  return <>
    <aside>
      <button type="button" aria-label={en.title} aria-describedby="trailing">
        {renderSlot('sidebar.panellist', { size: 24, active: true })}
        <span id="trailing">{renderSlot('sidebar.panellist.trailing', { wide: true, active: true })}</span>
      </button>
    </aside>
    {renderSlot('main', {}, { entryKey: 'employee-inbox' })}
  </>
}

async function fixture(allowed: boolean, rpc: ConnectionHandle['rpc'], allowCount = true) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(TypertRegistry).await()
  const generation = { id: 1, host: { home: '/home/employee' } }
  ctx.provide('connection', {
    interactions: 'answer', isLoopback: true,
    generation: { getSnapshot: () => generation, subscribe: () => () => {} },
    state: { getSnapshot: () => 'connected', subscribe: () => () => {} },
    start: () => ({ stop: () => {} }), reconnect: () => {}, registerGenerationSource: () => () => {},
    openWebSocket: () => { throw new Error('This fixture uses local Remote channels') },
    rpc,
  } satisfies ConnectionHandle)
  await ctx.plugin({ inject: [...gatewayInject], apply: gatewayApply }).await()
  await ctx.plugin(SlotRegistry).await()
  new StaticRemoteAccess(ctx, action => allowed && (allowCount || action !== 'employeeInbox/unreadCount'))
  const openLinkedSession = vi.fn<(id: SessionId) => void>()
  ctx.provide('uiWorkspace', { openLinkedSession })
  const slots = ctx.get('slots') as SlotRegistry
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  slots.install(createSlotRenderer())
  slots.installLocale(locale)
  const emptyBinding = { key: undefined, hooks: {}, keyedHooks: {}, props: {} }
  const absentSession = {
    getSnapshot: () => emptyBinding,
    subscribe: () => () => {},
  }
  slots.installScope('session', {
    current: absentSession, bindingSource: () => absentSession, renderArea: () => null,
  })
  const disposeRoot = slots.register({
    name: 'root', children: {
      'main': { kind: 'keyed', scope: 'root' },
      'sidebar.panellist': { kind: 'list', scope: 'root' },
      'sidebar.panellist.trailing': { kind: 'list', scope: 'root' },
    },
  }, Root)
  onTestFinished(disposeRoot)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return { ctx, fiber, locale, openLinkedSession, slots }
}

function inboxFace(slots: SlotRegistry): InboxInjected {
  const seat = slots.entries('main')[0]
  if (seat?.inject === undefined) throw new Error('Expected notifications data operations')
  const operations: object = seat.inject()
  return operations as InboxInjected
}

it('registers the real generated namespace, localized navigation, and authorized page operations', async () => {
  const closed = Promise.withResolvers<undefined>()
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
    if (endpoint === 'employeeInbox/list') return { ok: true, value: { items: [notice] } }
    if (endpoint === 'employeeInbox/unreadCount') return { ok: true, value: 153 }
    if (endpoint === 'employeeInbox/deliveryOutcome') return { ok: true, value: { kind: 'unknown' } }
    return { ok: true, value: { readAt: Date.UTC(2026, 11, 10) } }
  })
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>().mockImplementation(async function* (_channel, _endpoint, _args, signal) {
    try {
      yield true
      if (!signal.aborted) {
        await new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve() }, { once: true }) })
      }
    } finally {
      closed.resolve(undefined)
    }
  })
  const { ctx, fiber, locale, openLinkedSession, slots } = await fixture(true, { call, open })
  const openRecords = vi.fn<(id: ScheduleId) => void>()
  ctx.provide('scheduleNavigation', { openRecords })
  const id = brandString<ScheduleId>('retained-schedule')
  inboxFace(slots).openSchedule?.(id)
  expect(openRecords).toHaveBeenCalledWith(id)
  const delivery = { kind: 'schedule', sessionId: source, messageId: brandString<MessageId>('delivery-1') } as const
  await expect(inboxFace(slots).readDeliveryOutcome(delivery, new AbortController().signal))
    .resolves.toEqual({ kind: 'unknown' })
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/deliveryOutcome', { args: { id: delivery } }, expect.any(AbortSignal))
  call.mockResolvedValueOnce({ ok: false, error: { code: 'employee-inbox/not-found', message: 'Receipt unavailable', details: {} } })
  await expect(inboxFace(slots).readDeliveryOutcome(delivery, new AbortController().signal)).resolves.toBeUndefined()
  expect(ctx.get('remote.employeeInbox')).toBeDefined()
  const [nav] = slots.entries('sidebar.panellist')
  if (nav === undefined) throw new Error('Expected notifications navigation')
  const label = nav.options.label
  if (typeof label !== 'function') throw new Error('Expected live notification label')
  expect(label()).toBe(en.title)
  const view = render(<>{slots.renderSlot('root', {})}</>)
  await screen.findByRole('heading', { name: notice.name })
  expect(await screen.findByRole('button', { name: en.title, description: '153 unread' })).toBeTruthy()
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/unreadCount', { args: {} }, expect.any(AbortSignal))
  expect(open).toHaveBeenCalledWith('/api', 'employeeInbox/follow', { args: {} }, expect.any(AbortSignal), expect.anything())
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/list', { args: { request: { limit: 20 } } }, expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: en.openSource }))
  expect(openLinkedSession).toHaveBeenCalledWith(source)
  fireEvent.click(screen.getByRole('button', { name: en.markRead }))
  expect(await screen.findByText(en.read)).toBeTruthy()
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/markRead', { args: { id: notice.id } }, expect.any(AbortSignal))
  await expect(inboxFace(slots).markAllRead(new AbortController().signal)).resolves.toBe(Date.UTC(2026, 11, 10))
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/markAllRead', { args: {} }, expect.any(AbortSignal))
  await act(async () => { locale.setLocale('zh') })
  expect(label()).toBe(zh.title)
  expect(screen.getByRole('heading', { name: zh.title })).toBeTruthy()
  expect(screen.getByRole('button', { name: en.title, description: '153 条未读消息' })).toBeTruthy()
  view.unmount()
  await closed.promise
  await fiber.dispose()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
  expect(slots.entries('sidebar.panellist.trailing')).toEqual([])
  expect(ctx.get('remote.employeeInbox')).toBeUndefined()
})

it('keeps navigation unavailable when the owner guard denies listing', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>()
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>()
  const { ctx, slots } = await fixture(false, { call, open })
  expect(ctx.get('remote.employeeInbox')).toBeDefined()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
  expect(slots.entries('sidebar.panellist.trailing')).toEqual([])
  expect(call).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

it('does not install an unread badge when access to the count is denied', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>()
  const { slots } = await fixture(true, { call }, false)
  expect(slots.entries('sidebar.panellist')).toHaveLength(1)
  expect(slots.entries('sidebar.panellist.trailing')).toEqual([])
  expect(call).not.toHaveBeenCalled()
})

it('offers the exact accessible description in the collapsed rail', async () => {
  const changed = Promise.withResolvers<undefined>()
  let unread = 183
  let releases = 0
  const view = render(<InboxNavigationCount
    wide={false}
    readCount={async () => unread}
    followCount={async function* (signal) {
      const stop = new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve() }, { once: true }) })
      try {
        yield true
        await Promise.race([changed.promise, stop])
        yield true
        await stop
      } finally {
        releases++
      }
    }}
    t={(_key, variables) => `${String(variables?.count)} unread`}
  />)
  expect(await screen.findByText('183 unread')).toBeTruthy()
  expect(screen.getByText('99+').getAttribute('aria-hidden')).toBe('true')
  unread = 7
  await act(async () => { changed.resolve(undefined) })
  expect(await screen.findByText('7 unread')).toBeTruthy()
  expect(screen.getByText('7').getAttribute('aria-hidden')).toBe('true')
  view.unmount()
  await waitFor(() => { expect(releases).toBe(1) })
})

it('never reads a count after a follow frame arrives during unmount', async () => {
  const frame = Promise.withResolvers<IteratorResult<true>>()
  const readCount = vi.fn()
  const dispose = vi.fn(async (): Promise<IteratorResult<true>> => ({ done: true, value: undefined }))
  const view = render(<InboxNavigationCount
    wide={true}
    readCount={readCount}
    followCount={() => ({ [Symbol.asyncIterator]: () => ({ next: () => frame.promise, return: dispose }) })}
    t={() => en.unreadCount}
  />)
  view.unmount()
  await act(async () => { frame.resolve({ value: true }) })
  expect(readCount).not.toHaveBeenCalled()
  expect(dispose).toHaveBeenCalledOnce()
})

it('updates the unread description on change and reconnect, discarding obsolete results', async () => {
  const changed = Promise.withResolvers<undefined>()
  const drop = Promise.withResolvers<undefined>()
  const reopened = Promise.withResolvers<undefined>()
  const updated = Promise.withResolvers<undefined>()
  const pending = Promise.withResolvers<{ ok: true; value: number }>()
  let countReads = 0
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockImplementation(async (_channel, endpoint) => {
    if (endpoint !== 'employeeInbox/unreadCount') return { ok: true, value: { items: [] } }
    countReads++
    if (countReads === 2) return pending.promise
    return { ok: true, value: countReads === 4 ? 0 : countReads === 1 ? 147 : 152 }
  })
  let countStreams = 0
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>().mockImplementation(async function* (_channel, _endpoint, _args, signal) {
    const stopped = new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve() }, { once: true }) })
    const stream = ++countStreams
    if (stream > 2) await Promise.race([reopened.promise, stopped])
    if (signal.aborted) return
    yield true
    const update = stream <= 2 ? changed : updated
    await Promise.race([update.promise, stopped])
    if (signal.aborted) return
    yield true
    await (stream <= 2 ? Promise.race([drop.promise, stopped]) : stopped)
  })
  const { slots } = await fixture(true, { call, open })
  const view = render(<>{slots.renderSlot('root', {})}</>)
  await screen.findByRole('button', { name: en.title, description: '147 unread' })
  await act(async () => { changed.resolve(undefined) })
  await waitFor(() => { expect(countReads).toBe(2) })
  expect(screen.queryByText('147 unread')).toBeNull()
  await act(async () => { drop.resolve(undefined) })
  await waitFor(() => { expect(countStreams).toBe(4) })
  await act(async () => { pending.resolve({ ok: true, value: 999 }) })
  expect(screen.queryByText('999 unread')).toBeNull()
  await act(async () => { reopened.resolve(undefined) })
  await screen.findByRole('button', { name: en.title, description: '152 unread' })
  await act(async () => { updated.resolve(undefined) })
  await waitFor(() => { expect(countReads).toBe(4) })
  expect(screen.queryByText('152 unread')).toBeNull()
  view.unmount()
})

it('maps Remote refusals to unavailable operations and skips an already stopped follow call', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>().mockResolvedValue({
    ok: false, error: { code: 'employee-inbox/unavailable', message: 'The source cannot be read.', details: {} },
  })
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>()
  const { slots } = await fixture(true, { call, open })
  const face = inboxFace(slots)
  const stopped = AbortSignal.abort()
  const pending = new AbortController()
  expect(await face.readPage({ limit: 20 }, pending.signal)).toBeUndefined()
  expect(await face.markRead(notice.id, pending.signal)).toBeUndefined()
  expect(await face.markAllRead(pending.signal)).toBeUndefined()
  expect(await face.follow(stopped)[Symbol.asyncIterator]().next()).toEqual({ value: undefined, done: true })
  expect(open).not.toHaveBeenCalled()
})


it('reopens the generated follow method when a carrier ends normally', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>()
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>()
    .mockImplementation(async function* () { yield true })
  const { slots } = await fixture(true, { call, open })
  const signal = new AbortController()
  const follow = inboxFace(slots).follow(signal.signal)[Symbol.asyncIterator]()
  try {
    await expect(follow.next()).resolves.toEqual({ done: false, value: true })
    await expect(follow.next()).resolves.toEqual({ done: false, value: true })
    expect(open).toHaveBeenCalledTimes(2)
  } finally {
    signal.abort()
    await follow.return?.()
  }
})

it('discards a frame already yielded by the Gateway when the inbox aborts before handling it', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>()
  const released = Promise.withResolvers<undefined>()
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>().mockImplementation(async function* () {
    try {
      yield true
    } finally {
      released.resolve(undefined)
    }
  })
  const { slots } = await fixture(true, { call, open })
  const signal = new AbortController()
  const iterate = RemoteStream.prototype[Symbol.asyncIterator]
  const delivery = vi.spyOn(RemoteStream.prototype, Symbol.asyncIterator).mockImplementationOnce(function (this: RemoteStream<unknown>) {
    const iterator = iterate.call(this)
    return {
      next: async () => {
        const result = await iterator.next()
        // A frame already handed off by the Gateway can arrive with the view's cancellation.
        signal.abort()
        return result
      },
    }
  })
  onTestFinished(() => { delivery.mockRestore() })
  const follow = inboxFace(slots).follow(signal.signal)[Symbol.asyncIterator]()
  try {
    await expect(follow.next()).resolves.toEqual({ done: true, value: undefined })
    expect(open).toHaveBeenCalledOnce()
    await released.promise
  } finally {
    signal.abort()
    await follow.return?.()
  }
})
