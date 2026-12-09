// @vitest-environment jsdom
/** The employee inbox displays and acknowledges receipts owned by this workspace. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { EmployeeInboxCursor, EmployeeInboxItem, EmployeeInboxPage } from '@deepseek-ai/dsh-client-ui-agentos-inbox/types'
import { InboxPage, type InboxPageProps } from '../src/client/InboxPage.tsx'
import { en } from '../src/client/locales.ts'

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
    readPage={async () => ({ items: [publication, delivery] })} follow={followOnMount} markRead={async () => undefined}
    openSource={() => {}} useLanguage={select => select('en-US')} t={key => messages[key] ?? key}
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
  await waitFor(() => expect(readPage).toHaveBeenCalledTimes(4))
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
