// @vitest-environment jsdom
/** Authorized artifact pages render receipts without displaying their internal identity. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ArtifactListCursor, ArtifactListItem, ArtifactListPage } from '@deepseek-ai/dsh-client-ui-artifacts/types'
import { ArtifactPanel, type ArtifactPanelProps } from '../src/client/ArtifactListPage.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const publishedAt = Date.UTC(2026, 11, 9, 9, 0)
const report: ArtifactListItem = {
  receipt: {
    sessionId: 'private-session-1' as ArtifactListItem['receipt']['sessionId'],
    eventSeq: 2 as ArtifactListItem['receipt']['eventSeq'],
    fileIndex: 0,
  },
  name: 'report.pdf',
  bytes: 1024,
  publishedAt,
}
const workbook: ArtifactListItem = {
  receipt: { ...report.receipt, fileIndex: 1 },
  name: 'workbook.xlsx',
  bytes: 2048,
  publishedAt,
}
const messages: Readonly<Record<string, string>> = en
const t: ArtifactPanelProps['t'] = (key, args) => (messages[key] ?? key).replace('{name}', String(args?.['name'] ?? ''))

function panel(readPage: ArtifactPanelProps['readPage'], openSource = vi.fn<ArtifactPanelProps['openSource']>()) {
  return <ArtifactPanel readPage={readPage} openSource={openSource}
    download={vi.fn()} readFile={vi.fn()} renderFactorySlot={vi.fn()}
    useLanguage={select => select('en-US')} t={t} />
}

it('shows the published name, size and time and opens the source Session', async () => {
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report] })
  const openSource = vi.fn<ArtifactPanelProps['openSource']>()
  render(panel(readPage, openSource))

  const list = await screen.findByRole('list', { name: en.list })
  expect(list.textContent).toContain(report.name)
  expect(list.textContent).toContain('1,024 bytes')
  expect(list.querySelector('time')?.dateTime).toBe(new Date(publishedAt).toISOString())
  expect(list.textContent).not.toContain(report.receipt.sessionId)
  fireEvent.click(screen.getByRole('button', { name: 'Open source conversation for report.pdf' }))
  expect(openSource).toHaveBeenCalledExactlyOnceWith(report.receipt.sessionId)
  expect(readPage).toHaveBeenCalledExactlyOnceWith({ limit: 20 }, expect.any(AbortSignal))
})

it('shows a successful empty state after loading', async () => {
  const response = Promise.withResolvers<ArtifactListPage>()
  render(panel(vi.fn<ArtifactPanelProps['readPage']>().mockReturnValue(response.promise)))
  expect(screen.getByRole('status', { name: en.loading })).toBeTruthy()
  await act(async () => { response.resolve({ items: [] }) })
  expect(await screen.findByText(en.empty)).toBeTruthy()
  expect(screen.queryByRole('button', { name: en.loadMore })).toBeNull()
})

it('retries an interrupted initial read without displaying its transport message', async () => {
  const readPage = vi.fn<ArtifactPanelProps['readPage']>()
    .mockRejectedValueOnce(new Error('Private transport context'))
    .mockResolvedValueOnce({ items: [report] })
  render(panel(readPage))

  expect((await screen.findByRole('alert')).textContent).toBe(en.unavailable)
  expect(screen.queryByText('Private transport context')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByText(report.name)).toBeTruthy()
  expect(readPage).toHaveBeenCalledTimes(2)
})

it('keeps the first page visible and retries the same cursor after a later page fails', async () => {
  const cursor: ArtifactListCursor = { ...report.receipt, publishedAt: report.publishedAt }
  const readPage = vi.fn<ArtifactPanelProps['readPage']>()
    .mockResolvedValueOnce({ items: [report], nextBefore: cursor })
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ items: [report, workbook] })
  render(panel(readPage))

  fireEvent.click(await screen.findByRole('button', { name: en.loadMore }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText(report.name)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByText(workbook.name)).toBeTruthy()
  expect(screen.getAllByText(report.name)).toHaveLength(1)
  expect(readPage).toHaveBeenNthCalledWith(2, { limit: 20, before: cursor }, expect.any(AbortSignal))
  expect(readPage).toHaveBeenNthCalledWith(3, { limit: 20, before: cursor }, expect.any(AbortSignal))
  expect(screen.queryByRole('button', { name: en.loadMore })).toBeNull()
})

it('aborts a superseded read and ignores its late response', async () => {
  const response = Promise.withResolvers<ArtifactListPage>()
  const oldRead = vi.fn<ArtifactPanelProps['readPage']>().mockReturnValue(response.promise)
  const view = render(panel(oldRead))
  const currentRead = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [workbook] })
  view.rerender(panel(currentRead))
  expect(oldRead.mock.calls[0]?.[1].aborted).toBe(true)
  expect(await screen.findByText(workbook.name)).toBeTruthy()
  await act(async () => { response.resolve({ items: [report] }) })
  expect(screen.queryByText(report.name)).toBeNull()
})

it('aborts the pending read when the catalog unmounts', () => {
  const response = Promise.withResolvers<ArtifactListPage>()
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockReturnValue(response.promise)
  const view = render(panel(readPage))
  view.unmount()
  expect(readPage.mock.calls[0]?.[1].aborted).toBe(true)
})

it('clears the preceding cursor on filter changes and refreshes the matching list', async () => {
  const cursor: ArtifactListCursor = { ...report.receipt, publishedAt: report.publishedAt }
  const readPage = vi.fn<ArtifactPanelProps['readPage']>()
    .mockResolvedValueOnce({ items: [report], nextBefore: cursor })
    .mockResolvedValueOnce({ items: [] })
    .mockResolvedValueOnce({ items: [workbook] })
  render(panel(readPage))
  await screen.findByText(report.name)

  fireEvent.change(screen.getByRole('combobox', { name: en.filterByType }), { target: { value: 'spreadsheet' } })
  await screen.findByText(en.noMatches)
  expect(screen.queryByText(report.name)).toBeNull()
  expect(screen.queryByRole('button', { name: en.loadMore })).toBeNull()
  expect(readPage).toHaveBeenNthCalledWith(2, { limit: 20, kind: 'spreadsheet' }, expect.any(AbortSignal))

  fireEvent.click(screen.getByRole('button', { name: en.refresh }))
  await screen.findByText(workbook.name)
  expect(readPage).toHaveBeenNthCalledWith(3, { limit: 20, kind: 'spreadsheet' }, expect.any(AbortSignal))
})

it('offers preview for a bounded PDF and retains download for a larger one', async () => {
  const oversized = { ...report, name: 'oversized.pdf', bytes: 16 * 1024 * 1024 + 1, receipt: { ...report.receipt, fileIndex: 2 } }
  render(panel(vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report, oversized] })))
  expect(await screen.findByRole('button', { name: 'Preview report.pdf' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Preview oversized.pdf' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Download oversized.pdf' })).toBeTruthy()
})

it('offers inline preview for sealed Office families without treating unsupported extensions as Office', async () => {
  const extensions = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'xlsm']
  const items = extensions.map((extension, index) => ({
    ...report, receipt: { ...report.receipt, fileIndex: index }, name: `published.${extension}`,
  }))
  render(panel(vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items })))
  await screen.findByRole('button', { name: 'Preview published.docx' })
  for (const extension of extensions.slice(0, -1)) {
    expect(screen.getByRole('button', { name: `Preview published.${extension}` })).toBeTruthy()
  }
  expect(screen.queryByRole('button', { name: 'Preview published.xlsm' })).toBeNull()
})
