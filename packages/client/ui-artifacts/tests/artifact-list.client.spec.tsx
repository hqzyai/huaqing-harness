// @vitest-environment jsdom
/** Authorized artifact pages render receipts without displaying their internal identity. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ArtifactListCursor, ArtifactListItem, ArtifactListPage } from '@hqzyai/dsh-client-ui-artifacts/types'
import { ArtifactPanel, type ArtifactPanelProps } from '../src/client/ArtifactListPage.tsx'
import { DeliveryDownload } from '../src/client/DeliveryDownload.tsx'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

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
const t: ArtifactPanelProps['t'] = (key, args) => {
  return (messages[key] ?? key).replace(/\{(name|title)\}/gu, (_match, slot: string) => {
    const value = args?.[slot]
    return typeof value === 'string' ? value : ''
  })
}

it('keeps the file card clear on hover and focus, including after a failed download', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const { name, bytes, receipt: { sessionId, eventSeq, fileIndex } } = workbook
  const download = vi.fn<ArtifactPanelProps['download']>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined)
  render(<DeliveryDownload sessionId={sessionId} publication={{ name, bytes, eventSeq, fileIndex }} download={download} t={t} />)
  const label = `Download ${name}`
  const button = screen.getByRole('button', { name: label })
  fireEvent.pointerOver(button, { pointerType: 'mouse' })
  fireEvent.focus(button)
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(button.title).toBe(label)
  fireEvent.click(button)
  expect((await screen.findByRole('alert')).textContent).toBe(en.retry)
  expect(button.title).toBe(en.downloadFailed)
  expect(screen.queryByRole('tooltip')).toBeNull()
  await act(async () => { fireEvent.click(button) })
  expect(download).toHaveBeenCalledTimes(2)
  expect(download).toHaveBeenLastCalledWith({ name, bytes, receipt: workbook.receipt }, expect.any(AbortSignal))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button.title).toBe(label)
})

function panel(
  readPage: ArtifactPanelProps['readPage'],
  openSource = vi.fn<ArtifactPanelProps['openSource']>(),
  overrides: Partial<Pick<ArtifactPanelProps, 'download' | 'readFile' | 'renderFactorySlot'>> = {},
) {
  return <ArtifactPanel readPage={readPage} openSource={openSource}
    download={vi.fn()} readFile={vi.fn()} renderFactorySlot={vi.fn()}
    useLanguage={select => select('en-US')} t={t} {...overrides} />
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

it('labels the link with the current source title and opens the exact source Session', async () => {
  const sourceTitle = 'Quarterly board publication review'
  const openSource = vi.fn<ArtifactPanelProps['openSource']>()
  render(panel(async () => ({ items: [{ ...report, sourceTitle }] }), openSource))
  const action = await screen.findByRole('button', { name: `Open ${sourceTitle}, source conversation for ${report.name}` })
  expect(action.textContent).toBe(`From ${sourceTitle}`)
  fireEvent.click(action)
  expect(openSource).toHaveBeenCalledExactlyOnceWith(report.receipt.sessionId)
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

it('offers preview for sealed Office families without treating unsupported extensions as Office', async () => {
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

it('updates the published-time window and refreshes against the current clock', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(publishedAt)
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report] })
  render(panel(readPage))
  await screen.findByText(report.name)
  const filter = screen.getByRole('combobox', { name: en.filterByDate })
  const day = 86_400_000
  fireEvent.change(filter, { target: { value: '7' } })
  await screen.findByText(report.name)
  expect(readPage.mock.calls.at(-1)?.[0]).toEqual({ limit: 20, publishedSince: publishedAt - 7 * day })
  fireEvent.change(filter, { target: { value: '30' } })
  await screen.findByText(report.name)
  expect(readPage.mock.calls.at(-1)?.[0]).toEqual({ limit: 20, publishedSince: publishedAt - 30 * day })
  now.mockReturnValue(publishedAt + day)
  fireEvent.click(screen.getByRole('button', { name: en.refresh }))
  await screen.findByText(report.name)
  expect(readPage.mock.calls.at(-1)?.[0]).toEqual({ limit: 20, publishedSince: publishedAt - 29 * day })
  fireEvent.change(filter, { target: { value: '' } })
  await screen.findByText(report.name)
  expect(readPage.mock.calls.at(-1)?.[0]).toEqual({ limit: 20 })
})

it('opens an escaped text preview, focuses its heading, and closes it', async () => {
  const text = { ...report, name: 'notes.txt' }
  const read = vi.fn<ArtifactPanelProps['readFile']>().mockResolvedValue(await new Response('<b>sealed</b>').blob())
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [text] })
  render(panel(readPage, undefined, { readFile: read }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview notes.txt' }))
  const preview = await screen.findByRole('region', { name: 'notes.txt' })
  const trigger = screen.getByRole('button', { name: 'Preview notes.txt' })
  expect(preview.parentElement).toBe(screen.getByRole('region', { name: en.title }))
  expect(preview.previousElementSibling?.contains(trigger)).toBe(true)
  expect(trigger.closest('li')?.hasAttribute('data-previewed')).toBe(true)
  expect(preview.querySelector('pre')?.textContent).toBe('<b>sealed</b>')
  expect(preview.querySelector('b')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'notes.txt' }))
  fireEvent.click(screen.getByRole('button', { name: en.closePreview }))
  expect(screen.queryByRole('region', { name: 'notes.txt' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(trigger.closest('li')?.hasAttribute('data-previewed')).toBe(false)
})

it('returns focus to the catalogue heading when the previewed row has been filtered out', async () => {
  const file = { ...report, name: 'notes.txt', sourceTitle: 'Board publication' }
  const read = vi.fn<ArtifactPanelProps['readFile']>().mockResolvedValue(await new Response('sealed text').blob())
  render(panel(async request => ({ items: request.query === undefined ? [file] : [] }), undefined, { readFile: read }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview notes.txt' }))
  await screen.findByRole('region', { name: 'notes.txt' })
  fireEvent.change(screen.getByRole('searchbox', { name: en.searchLabel }), { target: { value: 'unmatched' } })
  fireEvent.submit(screen.getByRole('search'))
  await screen.findByText(en.noMatches)
  fireEvent.click(screen.getByRole('button', { name: en.closePreview }))
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: en.title }))
})

it('passes exact PDF bytes to the preview factory and displays its fallback if unavailable', async () => {
  const read = vi.fn<ArtifactPanelProps['readFile']>().mockResolvedValue(await new Response('%PDF').blob())
  const factory = vi.fn<ArtifactPanelProps['renderFactorySlot']>((_name, _props, options) => options?.fallback)
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report] })
  render(panel(readPage, undefined, { readFile: read, renderFactorySlot: factory }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview report.pdf' }))
  expect((await screen.findByRole('alert')).textContent).toBe(en.previewFailed)
  expect(factory.mock.calls[0]?.[0]).toBe('document.pdf.inline')
  const input = factory.mock.calls[0]?.[1]
  if (input === undefined || !('data' in input) || !ArrayBuffer.isView(input.data)) throw new Error('Expected PDF bytes.')
  const bytes = new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength)
  expect(Array.from(bytes)).toEqual([37, 80, 68, 70])
})

it.each([
  { action: 'Download', error: en.downloadFailed },
  { action: 'Preview', error: en.previewFailed },
])('keeps the published row available when $action fails', async ({ action, error }) => {
  const download = vi.fn<ArtifactPanelProps['download']>().mockRejectedValue(new Error('private diagnostic'))
  const readFile = vi.fn<ArtifactPanelProps['readFile']>().mockRejectedValue(new Error('private diagnostic'))
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report] })
  render(panel(readPage, undefined, { download, readFile }))
  fireEvent.click(await screen.findByRole('button', { name: action + ' report.pdf' }))
  expect((await screen.findByRole('alert')).textContent).toBe(error)
  expect(screen.getByText(report.name)).toBeTruthy()
  expect(screen.queryByText('private diagnostic')).toBeNull()
})

it('allows one active publication read and cancels it when the panel closes', async () => {
  const result = Promise.withResolvers<Blob>()
  const readFile = vi.fn<ArtifactPanelProps['readFile']>().mockReturnValue(result.promise)
  const download = vi.fn<ArtifactPanelProps['download']>()
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [report] })
  const view = render(panel(readPage, undefined, { readFile, download }))
  const preview = await screen.findByRole('button', { name: 'Preview report.pdf' })
  const downloadButton = screen.getByRole('button', { name: 'Download report.pdf' })
  act(() => { preview.click(); downloadButton.click() })
  expect(readFile).toHaveBeenCalledTimes(1)
  expect(download).not.toHaveBeenCalled()
  expect(screen.getByRole('status', { name: en.readingFile })).toBeTruthy()
  view.unmount()
  expect(readFile.mock.calls[0]?.[1].aborted).toBe(true)
  await act(async () => { result.resolve(await new Response('%PDF').blob()) })
})

it('renders a sealed raster through a typed Blob URL, reports a failed decode, and revokes the URL on close', async () => {
  const image = { ...report, name: 'sealed.png' }
  const objectUrl = 'blob:https://employee.test/verified-image'
  const createObjectURL = vi.fn<(file: Blob) => string>().mockReturnValue(objectUrl)
  const revokeObjectURL = vi.fn<(url: string) => void>()
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL = createObjectURL
    static override revokeObjectURL = revokeObjectURL
  })
  const readFile = vi.fn<ArtifactPanelProps['readFile']>().mockResolvedValue(await new Response('image bytes').blob())
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [image] })
  render(panel(readPage, undefined, { readFile }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview sealed.png' }))
  const rendered = await screen.findByRole('img', { name: 'Preview sealed.png' })
  expect(rendered.getAttribute('src')).toBe(objectUrl)
  expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png', size: 11 }))
  expect(readFile).toHaveBeenCalledExactlyOnceWith(image, expect.any(AbortSignal))
  fireEvent.error(rendered)
  expect(screen.getByRole('alert').textContent).toBe(en.previewFailed)
  fireEvent.click(screen.getByRole('button', { name: en.closePreview }))
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(objectUrl)
})

it('applies an accessible search, cancels a superseded page and retains the query on pagination', async () => {
  const initial = Promise.withResolvers<ArtifactListPage>()
  const cursor: ArtifactListCursor = { ...report.receipt, publishedAt: report.publishedAt }
  const readPage = vi.fn<ArtifactPanelProps['readPage']>()
    .mockReturnValueOnce(initial.promise)
    .mockResolvedValueOnce({ items: [report], nextBefore: cursor })
    .mockResolvedValueOnce({ items: [workbook] })
  render(panel(readPage))
  const search = screen.getByRole('searchbox', { name: en.searchLabel })
  expect(search.getAttribute('maxlength')).toBe('128')
  fireEvent.change(search, { target: { value: '  Budget  ' } })
  expect(readPage).toHaveBeenCalledTimes(1)
  fireEvent.submit(screen.getByRole('search'))
  expect(readPage.mock.calls[0]?.[1].aborted).toBe(true)
  expect(readPage).toHaveBeenLastCalledWith({ limit: 20, query: 'Budget' }, expect.any(AbortSignal))
  await screen.findByText(report.name)
  await act(async () => { initial.resolve({ items: [{ ...report, name: 'stale.pdf' }] }) })
  expect(screen.queryByText('stale.pdf')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.loadMore }))
  expect(await screen.findByText(workbook.name)).toBeTruthy()
  expect(readPage).toHaveBeenLastCalledWith({ limit: 20, query: 'Budget', before: cursor }, expect.any(AbortSignal))
})

it('shows unmatched search feedback, then resets to the first unfiltered page and focuses search', async () => {
  const readPage = vi.fn<ArtifactPanelProps['readPage']>().mockResolvedValue({ items: [] })
  render(panel(readPage))
  await screen.findByText(en.empty)
  const search = screen.getByRole('searchbox', { name: en.searchLabel })
  fireEvent.change(search, { target: { value: '   ' } })
  fireEvent.submit(screen.getByRole('search'))
  expect(readPage).toHaveBeenCalledTimes(1)
  fireEvent.change(search, { target: { value: 'anything' } })
  fireEvent.submit(screen.getByRole('search'))
  await screen.findByText(en.noMatches)
  // Browser search fields can clear a draft before a new query is submitted.
  fireEvent.change(search, { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: en.clearSearch }))
  await screen.findByText(en.empty)
  expect(document.activeElement).toBe(search)
  expect(readPage).toHaveBeenLastCalledWith({ limit: 20 }, expect.any(AbortSignal))
  expect(screen.queryByRole('button', { name: en.clearSearch })).toBeNull()
})
