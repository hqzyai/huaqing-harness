// @vitest-environment jsdom
/** The employee inbox displays and acknowledges receipts owned by this workspace. */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ScheduleDeliveryOutcome } from '@deepseek-ai/dsh-schedule/client'
import type { EmployeeInboxCursor, EmployeeInboxItem, EmployeeInboxPage } from '@deepseek-ai/dsh-client-ui-agentos-inbox/types'
import { focusSourceAfterRead, InboxPage, type InboxPageProps } from '../src/client/InboxPage.tsx'
import { en } from '../src/client/locales.ts'
import { useInbox, type InboxOperations } from '../src/client/use-inbox.ts'

afterEach(cleanup)

type Artifact = Extract<EmployeeInboxItem, { kind: 'artifact' }>
type Schedule = Extract<EmployeeInboxItem, { kind: 'schedule' }>

const occurredAt = Date.UTC(2026, 11, 9, 9, 0)
const publication: Artifact = {
  kind: 'artifact',
  id: {
    kind: 'artifact',
    sessionId: 'source-session' as Artifact['id']['sessionId'],
    eventSeq: 2 as Artifact['id']['eventSeq'],
    fileIndex: 0,
  },
  occurredAt,
  name: 'report.pdf',
  bytes: 1024,
}
const delivery: Schedule = {
  kind: 'schedule',
  id: { kind: 'schedule', sessionId: publication.id.sessionId, messageId: 'scheduled-message' as Schedule['id']['messageId'] },
  occurredAt: occurredAt - 1000,
  trigger: 'scheduled',
}
const cursor: EmployeeInboxCursor = { id: publication.id, occurredAt: publication.occurredAt }

function untilStopped(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => { resolve() }, { once: true })
  })
}

async function* followOnMount(signal: AbortSignal): AsyncIterable<true> {
  yield true
  await untilStopped(signal)
}

function renderInbox(options: Partial<InboxPageProps> = {}) {
  const messages: Readonly<Record<string, string>> = en
  return render(<InboxPage
    readPage={async () => ({ items: [publication, delivery] })} follow={followOnMount}
    markRead={async () => undefined} markAllRead={async () => undefined}
    readDeliveryOutcome={async () => undefined} openSource={() => {}} useLanguage={select => select('en-US')} t={key => messages[key] ?? key}
    {...options}
  />)
}

it('shows real receipt details and opens the source Session', async () => {
  const openSource = vi.fn<InboxPageProps['openSource']>()
  renderInbox({ openSource })
  const list = await screen.findByRole('list', { name: en.list })
  const rows = within(list).getAllByRole('listitem')
  expect(within(rows[0]!).getByRole('heading', { name: publication.name })).toBeTruthy()
  expect(rows[0]!.textContent).toContain('1,024 bytes')
  expect(rows[0]!.querySelector('time')?.dateTime).toBe(new Date(occurredAt).toISOString())
  expect(within(rows[1]!).getByRole('heading', { name: en.task })).toBeTruthy()
  expect(within(rows[1]!).getByText(en.scheduled)).toBeTruthy()
  fireEvent.click(within(rows[0]!).getByRole('button', { name: en.openSource }))
  fireEvent.click(within(rows[1]!).getByRole('button', { name: en.openSource }))
  expect(openSource.mock.calls).toEqual([[publication.id.sessionId], [delivery.id.sessionId]])
  expect(list.textContent).not.toContain(publication.id.sessionId)
  expect(list.textContent).not.toContain(delivery.id.messageId)
})

it('waits for a stored run outcome and keeps a failed lookup retryable', async () => {
  const outcome = Promise.withResolvers<ScheduleDeliveryOutcome>()
  const readDeliveryOutcome = vi.fn<InboxPageProps['readDeliveryOutcome']>()
    .mockRejectedValueOnce(new Error('Temporary read failure'))
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ kind: 'unknown' })
    .mockReturnValueOnce(outcome.promise)
  renderInbox({ readDeliveryOutcome })
  const lookup = await screen.findByRole('button', { name: en['outcome.lookup'] })
  expect(readDeliveryOutcome).not.toHaveBeenCalled()
  fireEvent.click(lookup)
  await screen.findByText(en['outcome.unavailable'])
  fireEvent.click(lookup)
  await screen.findByText(en['outcome.unavailable'])
  fireEvent.click(lookup)
  await screen.findByText(en['outcome.unknown'])
  lookup.focus()
  fireEvent.click(lookup)
  fireEvent.click(lookup)
  expect(lookup.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(lookup)
  expect(screen.getByText(en['outcome.loading'])).toBeTruthy()
  expect(readDeliveryOutcome).toHaveBeenCalledTimes(4)
  expect(readDeliveryOutcome).toHaveBeenLastCalledWith(delivery.id, expect.any(AbortSignal))
  await act(async () => { outcome.resolve({ kind: 'turn', turn: 1, outcome: 'error', failureReason: 'quota' }) })
  expect(screen.getByRole('status').textContent).toBe(en['outcome.quota'])
  expect(lookup.getAttribute('aria-disabled')).toBeNull()
  readDeliveryOutcome.mockResolvedValueOnce({ kind: 'turn', turn: 1, outcome: 'completed' })
  fireEvent.click(lookup)
  await screen.findByText(en['outcome.completed'])
})

it.each(['resolved', 'rejected'] as const)('aborts the lookup when its row is removed and its read is later %s', async (settled) => {
  const pending = Promise.withResolvers<ScheduleDeliveryOutcome>()
  const readDeliveryOutcome = vi.fn<InboxPageProps['readDeliveryOutcome']>().mockReturnValue(pending.promise)
  const view = renderInbox({ readDeliveryOutcome })
  fireEvent.click(await screen.findByRole('button', { name: en['outcome.lookup'] }))
  const signal = readDeliveryOutcome.mock.calls[0]![1]
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => {
    if (settled === 'resolved') pending.resolve({ kind: 'turn', turn: 1, outcome: 'completed' })
    else pending.reject(new Error('Read settled after unmount'))
  })
})

it.each([true, false])('acknowledges a missing target when records navigation is available: %s', async (canNavigate) => {
  type Refusal = Extract<EmployeeInboxItem, { kind: 'schedule-refusal' }>
  const refusal: Refusal = {
    kind: 'schedule-refusal', title: 'Review the missing conversation', occurredAt, trigger: 'manual',
    id: { kind: 'schedule-refusal', taskId: 'task-refused' as Refusal['id']['taskId'],
      refusalId: 'run-refused' as Refusal['id']['refusalId'] },
  }
  const openSchedule = vi.fn()
  const openSource = vi.fn()
  const markRead = vi.fn<InboxPageProps['markRead']>(async () => occurredAt + 1000)
  renderInbox({
    readPage: async () => ({ items: [refusal] }),
    openSchedule: canNavigate ? openSchedule : undefined, openSource, markRead,
  })
  const row = within(await screen.findByRole('listitem'))
  expect(row.getByRole('heading', { name: refusal.title })).toBeTruthy()
  expect(row.getByText(en.missingTarget)).toBeTruthy()
  const open = row.queryByRole('button', { name: en.openSchedule })
  if (canNavigate) {
    if (open === null) throw new Error('Expected the run records action')
    fireEvent.click(open)
    expect(openSchedule).toHaveBeenCalledWith(refusal.id.taskId)
  } else {
    expect(open).toBeNull()
  }
  expect(openSource).not.toHaveBeenCalled()
  fireEvent.click(row.getByRole('button', { name: en.markRead }))
  await row.findByText(en.read)
  expect(markRead).toHaveBeenCalledWith(refusal.id, expect.any(AbortSignal))
})

it('waits for a durable read acknowledgement and retries a failure', async () => {
  const acknowledgement = Promise.withResolvers<number>()
  const markRead = vi.fn<InboxPageProps['markRead']>()
    .mockResolvedValueOnce(undefined).mockReturnValueOnce(acknowledgement.promise)
  renderInbox({ markRead })
  const list = await screen.findByRole('list', { name: en.list })
  const row = within(within(list).getAllByRole('listitem')[0]!)
  fireEvent.click(row.getByRole('button', { name: en.markRead }))
  expect((await row.findByRole('alert')).textContent).toBe(en.markFailed)
  expect(row.getByText(en.unread)).toBeTruthy()

  const retry = row.getByRole('button', { name: en.markRead })
  retry.focus()
  fireEvent.click(retry)
  expect(retry.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(retry)
  expect(markRead).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(retry)
  expect(row.getByText(en.unread)).toBeTruthy()
  await act(async () => { acknowledgement.resolve(occurredAt + 1000) })
  expect(row.getByText(en.read)).toBeTruthy()
  expect(row.queryByRole('button', { name: en.markRead })).toBeNull()
  expect(document.activeElement).toBe(row.getByRole('button', { name: en.openSource }))
  expect(markRead.mock.calls.map(([id]) => id)).toEqual([publication.id, publication.id])
})

it('refreshes the visible pages on stream changes and keeps the acknowledged read state', async () => {
  const update = Promise.withResolvers<undefined>()
  const firstPage: EmployeeInboxPage = { items: [publication], nextBefore: cursor }
  const secondPage: EmployeeInboxPage = { items: [delivery] }
  const readPage = vi.fn<InboxPageProps['readPage']>()
    .mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage)
    .mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage)
  async function* follow(signal: AbortSignal): AsyncIterable<true> {
    yield true
    await Promise.race([update.promise, untilStopped(signal)])
    if (signal.aborted) return
    yield true
    await untilStopped(signal)
  }
  renderInbox({ readPage, follow, markRead: async () => occurredAt + 1000 })
  const more = await screen.findByRole('button', { name: en.loadMore })
  fireEvent.click(more)
  await screen.findByRole('heading', { name: en.task })
  const row = within(screen.getAllByRole('listitem')[0]!)
  fireEvent.click(row.getByRole('button', { name: en.markRead }))
  await row.findByText(en.read)

  await act(async () => { update.resolve(undefined) })
  await waitFor(() => { expect(readPage).toHaveBeenCalledTimes(4) })
  expect(readPage.mock.calls.map(([request]) => request)).toEqual([
    { limit: 20 }, { limit: 20, before: cursor },
    { limit: 20 }, { limit: 20, before: cursor },
  ])
  expect(screen.getByRole('heading', { name: en.task })).toBeTruthy()
  expect(row.getByText(en.read)).toBeTruthy()
})

it('offers an explicit retry when fetching the list fails', async () => {
  const readPage = vi.fn<InboxPageProps['readPage']>()
    .mockRejectedValueOnce(new Error('disconnected')).mockResolvedValueOnce({ items: [] })
  renderInbox({ readPage })
  expect((await screen.findByRole('alert')).textContent).toBe(en.loadFailed)
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByText(en.empty)).toBeTruthy()
})

it('recovers a failed live stream while still displaying the one-shot list', async () => {
  const readPage = vi.fn<InboxPageProps['readPage']>()
    .mockResolvedValueOnce({ items: [publication] }).mockResolvedValueOnce({ items: [delivery] })
  const follow = vi.fn<InboxPageProps['follow']>()
    .mockImplementationOnce(async function* () { throw new Error('subscription unavailable') })
    .mockImplementation(followOnMount)
  renderInbox({ follow, readPage })
  expect((await screen.findByRole('alert')).textContent).toBe(en.liveFailed)
  await screen.findByRole('heading', { name: publication.name })
  fireEvent.click(screen.getByRole('button', { name: en.retryLive }))
  await screen.findByRole('heading', { name: en.task })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('heading', { name: publication.name })).toBeNull()
})

it('aborts the mounted feed, page load, and pending acknowledgement on unmount', async () => {
  const next = Promise.withResolvers<EmployeeInboxPage>()
  const ack = Promise.withResolvers<number>()
  const readPage = vi.fn<InboxPageProps['readPage']>()
    .mockResolvedValueOnce({ items: [publication], nextBefore: cursor }).mockReturnValueOnce(next.promise)
  const follow = vi.fn<InboxPageProps['follow']>().mockImplementation(followOnMount)
  const markRead = vi.fn<InboxPageProps['markRead']>().mockReturnValue(ack.promise)
  const view = renderInbox({ readPage, follow, markRead })
  fireEvent.click(await screen.findByRole('button', { name: en.markRead }))
  fireEvent.click(screen.getByRole('button', { name: en.loadMore }))
  view.unmount()
  expect(follow.mock.calls[0]?.[0].aborted).toBe(true)
  expect(readPage.mock.calls[1]?.[1].aborted).toBe(true)
  expect(markRead.mock.calls[0]?.[1].aborted).toBe(true)
  await act(async () => {
    next.resolve({ items: [delivery] })
    ack.resolve(occurredAt + 1000)
  })
  expect(screen.queryByRole('list')).toBeNull()
})

it('keeps the loaded page when the next page reply is unavailable and retries the same cursor', async () => {
  const readPage = vi.fn<InboxPageProps['readPage']>()
    .mockResolvedValueOnce({ items: [publication], nextBefore: cursor })
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ items: [delivery] })
  renderInbox({ readPage })
  fireEvent.click(await screen.findByRole('button', { name: en.loadMore }))
  expect((await screen.findByRole('alert')).textContent).toBe(en.loadFailed)
  expect(screen.getByRole('heading', { name: publication.name })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByRole('heading', { name: en.task })).toBeTruthy()
  expect(readPage.mock.calls.map(([request]) => request)).toEqual([
    { limit: 20 }, { limit: 20, before: cursor }, { limit: 20, before: cursor },
  ])
})

it('serializes continuation requests and acknowledges at most one mark before the first page', async () => {
  const page = Promise.withResolvers<EmployeeInboxPage>()
  const saved = Promise.withResolvers<number>()
  const readPage = vi.fn<InboxOperations['readPage']>().mockReturnValue(page.promise)
  const markRead = vi.fn<InboxOperations['markRead']>().mockReturnValue(saved.promise)
  const follow: InboxOperations['follow'] = async function* (signal) { await untilStopped(signal) }
  const { result } = renderHook(() => useInbox({ readPage, markRead, follow, markAllRead: async () => undefined }))
  const actions = result.current
  let fetching = Promise.resolve()
  let marking = Promise.resolve()
  act(() => {
    fetching = actions.load({ kind: 'more', before: cursor })
    marking = actions.acknowledge(delivery.id)
    void actions.load({ kind: 'more', before: cursor })
    void actions.acknowledge(publication.id)
  })
  expect(readPage).toHaveBeenCalledTimes(1)
  expect(markRead).toHaveBeenCalledTimes(1)
  await act(async () => {
    saved.resolve(occurredAt)
    await marking
  })
  expect(result.current.state.page).toBeUndefined()

  const acknowledged = { ...delivery, readAt: occurredAt }
  await act(async () => {
    page.resolve({ items: [acknowledged] })
    await fetching
  })
  expect(result.current.state.page?.items).toEqual([acknowledged])
})

it('discards a rejected page and a late feed value after the inbox has unmounted', async () => {
  const page = Promise.withResolvers<EmployeeInboxPage>()
  const releaseFeed = Promise.withResolvers<undefined>()
  const feedStopped = Promise.withResolvers<undefined>()
  const readPage = vi.fn<InboxOperations['readPage']>().mockReturnValue(page.promise)
  const markRead = vi.fn<InboxOperations['markRead']>()
  async function* follow(): AsyncIterable<true> {
    try {
      await releaseFeed.promise
      yield true
    } finally {
      feedStopped.resolve(undefined)
    }
  }
  const { result, unmount } = renderHook(() => useInbox({ readPage, markRead, follow, markAllRead: async () => undefined }))
  const actions = result.current
  let fetching = Promise.resolve()
  act(() => { fetching = actions.load({ kind: 'refresh' }) })
  unmount()
  await act(async () => {
    page.reject(new Error('page connection closed'))
    releaseFeed.resolve(undefined)
    await Promise.all([fetching, feedStopped.promise])
    await actions.load({ kind: 'refresh' })
    await actions.acknowledge(publication.id)
    await actions.acknowledgeAll()
  })
  expect(readPage).toHaveBeenCalledTimes(1)
  expect(readPage.mock.calls[0]?.[1].aborted).toBe(true)
  expect(markRead).not.toHaveBeenCalled()
})

it('keeps focus on the source control when the read-button ref has no element', () => {
  const source = document.createElement('button')
  document.body.append(source)
  try {
    source.focus()
    expect(focusSourceAfterRead(null, { current: source })).toBeUndefined()
    expect(document.activeElement).toBe(source)
  } finally {
    source.remove()
  }
})

it('refreshes from the acknowledged bulk snapshot while leaving later arrivals and focus intact', async () => {
  const saved = Promise.withResolvers<number>()
  const markAllRead = vi.fn<InboxOperations['markAllRead']>().mockReturnValue(saved.promise)
  const markRead = vi.fn<InboxOperations['markRead']>()
  const unreadLater = { ...publication, id: { ...publication.id, fileIndex: 1 }, name: 'late.txt' }
  const readPage = vi.fn<InboxOperations['readPage']>()
    .mockResolvedValueOnce({ items: [publication] })
    .mockResolvedValueOnce({ items: [{ ...publication, readAt: occurredAt }, unreadLater] })
  renderInbox({ markAllRead, markRead, readPage })
  const bulk = await screen.findByRole('button', { name: en.markAllRead })
  await screen.findByText(en.unread)
  bulk.focus()
  fireEvent.click(bulk)
  fireEvent.click(bulk)
  fireEvent.click(screen.getByRole('button', { name: en.markRead }))
  expect(markAllRead).toHaveBeenCalledOnce()
  expect(markRead).not.toHaveBeenCalled()
  expect(bulk.getAttribute('aria-busy')).toBe('true')
  expect(screen.getByText(en.unread)).toBeTruthy()

  await act(async () => { saved.resolve(occurredAt) })
  const [previous, later] = screen.getAllByRole('listitem')
  if (previous === undefined || later === undefined) throw new Error('Expected captured and late publications')
  expect(within(previous).getByText(en.read)).toBeTruthy()
  expect(within(later).getByText(en.unread)).toBeTruthy()
  expect(document.activeElement).toBe(bulk)
})

it('reports bulk failure and allows a retry with unread notifications behind the current page', async () => {
  const alreadyRead = { ...publication, readAt: occurredAt }
  const readPage = vi.fn<InboxOperations['readPage']>()
    .mockResolvedValueOnce({ items: [alreadyRead], nextBefore: cursor })
    .mockResolvedValueOnce({ items: [alreadyRead] })
  const markAllRead = vi.fn<InboxOperations['markAllRead']>()
    .mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce(occurredAt)
  renderInbox({ markAllRead, readPage })
  await screen.findByText(en.read)
  const bulk = screen.getByRole('button', { name: en.markAllRead })
  expect(bulk.getAttribute('aria-disabled')).toBe('false')
  fireEvent.click(bulk)
  expect((await screen.findByRole('alert')).textContent).toBe(en.markAllFailed)
  fireEvent.click(bulk)
  await waitFor(() => { expect(bulk.getAttribute('aria-disabled')).toBe('true') })
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each(['before confirmation', 'during the refreshed list'] as const)(
  'aborts bulk work when the panel closes %s',
  async (phase) => {
    const saved = Promise.withResolvers<number>()
    const refreshing = Promise.withResolvers<undefined>()
    const page = Promise.withResolvers<EmployeeInboxPage>()
    const markAllRead = vi.fn<InboxOperations['markAllRead']>().mockReturnValue(saved.promise)
    const readPage = vi.fn<InboxOperations['readPage']>().mockResolvedValueOnce({ items: [publication] })
      .mockImplementationOnce(() => {
        refreshing.resolve(undefined)
        return page.promise
      })
    const view = renderInbox({ markAllRead, readPage })
    await screen.findByText(en.unread)
    fireEvent.click(screen.getByRole('button', { name: en.markAllRead }))
    if (phase === 'during the refreshed list') {
      await act(async () => {
        saved.resolve(occurredAt)
        await refreshing.promise
      })
    }
    view.unmount()
    expect(markAllRead.mock.calls[0]?.[0].aborted).toBe(true)
    await act(async () => {
      saved.resolve(occurredAt)
      page.resolve({ items: [{ ...publication, readAt: occurredAt }] })
    })
    if (phase === 'before confirmation') expect(readPage).toHaveBeenCalledOnce()
    else {
      expect(readPage).toHaveBeenCalledTimes(2)
      expect(readPage.mock.calls[1]?.[1].aborted).toBe(true)
    }
  },
)
