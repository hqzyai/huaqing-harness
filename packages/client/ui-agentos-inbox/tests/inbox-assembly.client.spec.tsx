// @vitest-environment jsdom
/** Mount the source-generated inbox Remote over the Gateway's test carrier. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { apply as gatewayApply, inject as gatewayInject, RemoteStream } from '@deepseek-ai/dsh-api-gateway/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { createSlotRenderer, StaticRemoteAccess } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SessionSeq, type SessionId } from '@deepseek-ai/dsh-session'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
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

function Root({ renderSlot }: PropsRenderSlots<'main' | 'sidebar.panellist'>) {
  return <>
    <aside>{renderSlot('sidebar.panellist', { size: 24, active: true })}</aside>
    {renderSlot('main', {}, { entryKey: 'employee-inbox' })}
  </>
}

async function fixture(allowed: boolean, rpc: ConnectionHandle['rpc']) {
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
  new StaticRemoteAccess(ctx, () => allowed)
  const openSession = vi.fn<(id: SessionId) => void>()
  ctx.provide('uiWorkspace', { openSession })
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
    },
  }, Root)
  onTestFinished(disposeRoot)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return { ctx, fiber, locale, openSession, slots }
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
  const { ctx, fiber, locale, openSession, slots } = await fixture(true, { call, open })
  expect(ctx.get('remote.employeeInbox')).toBeDefined()
  const [nav] = slots.entries('sidebar.panellist')
  if (nav === undefined) throw new Error('Expected notifications navigation')
  const label = nav.options.label
  if (typeof label !== 'function') throw new Error('Expected live notification label')
  expect(label()).toBe(en.title)
  const view = render(<>{slots.renderSlot('root', {})}</>)
  await screen.findByRole('heading', { name: notice.name })
  expect(open).toHaveBeenCalledWith('/api', 'employeeInbox/follow', { args: {} }, expect.any(AbortSignal), expect.anything())
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/list', { args: { request: { limit: 20 } } }, expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: en.openSource }))
  expect(openSession).toHaveBeenCalledWith(source)
  fireEvent.click(screen.getByRole('button', { name: en.markRead }))
  expect(await screen.findByText(en.read)).toBeTruthy()
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/markRead', { args: { id: notice.id } }, expect.any(AbortSignal))
  await expect(inboxFace(slots).markAllRead(new AbortController().signal)).resolves.toBe(Date.UTC(2026, 11, 10))
  expect(call).toHaveBeenCalledWith('/api', 'employeeInbox/markAllRead', { args: {} }, expect.any(AbortSignal))
  await act(async () => { locale.setLocale('zh') })
  expect(label()).toBe(zh.title)
  expect(screen.getByRole('heading', { name: zh.title })).toBeTruthy()
  view.unmount()
  await closed.promise
  await fiber.dispose()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
  expect(ctx.get('remote.employeeInbox')).toBeUndefined()
})

it('keeps navigation unavailable when the owner guard denies listing', async () => {
  const call = vi.fn<ConnectionHandle['rpc']['call']>()
  const open = vi.fn<NonNullable<ConnectionHandle['rpc']['open']>>()
  const { ctx, slots } = await fixture(false, { call, open })
  expect(ctx.get('remote.employeeInbox')).toBeDefined()
  expect(slots.entries('main')).toEqual([])
  expect(slots.entries('sidebar.panellist')).toEqual([])
  expect(call).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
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
