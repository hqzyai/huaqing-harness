// @vitest-environment jsdom
/** Browser reads are restricted to exact publication receipts and bounded response sizes. */
import type { ArtifactListItem } from '@deepseek-ai/dsh-client-ui-artifacts/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { afterEach, expect, it, vi } from 'vitest'
import { artifactDownloadUrl, artifactPreviewKind, readArtifactPreview, readPublishedFile } from '../src/client/published-file.ts'
import { MAX_ARTIFACT_PDF_PREVIEW_BYTES } from '../src/types.ts'

const mount = '/api/agent-instances/employee/web/'
const item: ArtifactListItem = {
  name: 'report.txt',
  bytes: 3,
  publishedAt: 0,
  receipt: {
    sessionId: brandString<ArtifactListItem['receipt']['sessionId']>('session/id'),
    eventSeq: 3 as ArtifactListItem['receipt']['eventSeq'],
    fileIndex: 0,
  },
}
const office = { ...item, name: 'report.docx' }
const signal = new AbortController().signal

function useBase(href: string): void {
  const base = document.createElement('base')
  base.href = href
  document.head.append(base)
}

function respond(body: string, status = 200, size = String(body.length), type = 'application/octet-stream'): Response {
  return new Response(body, { status, headers: { 'content-type': type, 'content-length': size } })
}

function intercept(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  document.querySelector('base')?.remove()
  vi.unstubAllGlobals()
})

it('reads the original bytes at the active same-origin instance mount', async () => {
  useBase(mount)
  const fetch = intercept(respond('abc'))
  const url = artifactDownloadUrl(item.receipt)
  expect(url.pathname).toBe(mount + 'api/artifacts.download')
  expect(Object.fromEntries(url.searchParams)).toEqual({ sessionId: 'session/id', eventSeq: '3', fileIndex: '0' })
  const blob = await readArtifactPreview(item, signal)
  expect(await blob.text()).toBe('abc')
  expect(fetch).toHaveBeenCalledExactlyOnceWith(url, {
    credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal,
  })
})

it('rejects an outside-origin base before making a request', async () => {
  useBase('https://another.test/agent-instances/employee/web/')
  const fetch = intercept(respond('abc'))
  await expect(readPublishedFile(item, signal)).rejects.toThrow('same-origin')
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  [respond('abc', 404), 'unavailable'],
  [respond('abc', 200, '4'), 'unavailable'],
  [respond('ab', 200, '3'), 'incomplete'],
])('rejects failed, mismatched, or incomplete original responses', async (response, message) => {
  intercept(response)
  await expect(readPublishedFile(item, signal)).rejects.toThrow(message)
})

it('requests Office conversion without changing the original-download URL', async () => {
  useBase(mount)
  const fetch = intercept(respond('%PDF', 200, '4', 'application/pdf'))
  expect(await (await readArtifactPreview(office, signal)).text()).toBe('%PDF')
  const request = fetch.mock.calls[0]?.[0]
  if (!(request instanceof URL)) throw new Error('Expected an instance-relative URL')
  expect(request.href).toContain(mount + 'api/artifacts.officePreview')
  expect(artifactDownloadUrl(office.receipt).pathname).toBe(mount + 'api/artifacts.download')
})

it.each([
  [respond('%PDF', 503, '4', 'application/pdf'), 'unavailable'],
  [respond('%PDF', 200, '4', 'text/html'), 'unavailable'],
  [respond('%PDF', 200, '2.3', 'application/pdf'), 'unavailable'],
  [respond('%PDF', 200, '0', 'application/pdf'), 'unavailable'],
  [respond('%PDF', 200, String(MAX_ARTIFACT_PDF_PREVIEW_BYTES + 1), 'application/pdf'), 'unavailable'],
  [respond('%PDF', 200, '5', 'application/pdf'), 'incomplete'],
])('rejects invalid converted PDF responses', async (response, message) => {
  intercept(response)
  await expect(readArtifactPreview(office, signal)).rejects.toThrow(message)
})

it('limits previews by filename and bytes, including empty or oversized PDF', () => {
  expect(artifactPreviewKind(item)).toBe('text')
  expect(artifactPreviewKind({ ...item, bytes: 1024 * 1024 + 1 })).toBeUndefined()
  expect(artifactPreviewKind({ ...item, name: 'file.PDF', bytes: 0 })).toBeUndefined()
  expect(artifactPreviewKind({ ...item, name: 'file.PDF', bytes: MAX_ARTIFACT_PDF_PREVIEW_BYTES })).toBe('pdf')
  expect(artifactPreviewKind(office)).toBe('pdf')
  expect(artifactPreviewKind({ ...office, bytes: MAX_ARTIFACT_PDF_PREVIEW_BYTES + 1 })).toBeUndefined()
  expect(artifactPreviewKind({ ...item, name: 'file.zip' })).toBeUndefined()
})

it('selects raster preview under the image limit and leaves SVG for download', () => {
  expect(artifactPreviewKind({ ...item, name: 'diagram.PNG' })).toBe('image/png')
  expect(artifactPreviewKind({ ...item, name: 'diagram.jpeg' })).toBe('image/jpeg')
  expect(artifactPreviewKind({ ...item, name: 'diagram.gif' })).toBe('image/gif')
  expect(artifactPreviewKind({ ...item, name: 'diagram.webp' })).toBe('image/webp')
  expect(artifactPreviewKind({ ...item, name: 'diagram.png', bytes: 16 * 1024 * 1024 + 1 })).toBeUndefined()
  expect(artifactPreviewKind({ ...item, name: 'diagram.png', bytes: 0 })).toBeUndefined()
  expect(artifactPreviewKind({ ...item, name: 'diagram.svg' })).toBeUndefined()
})
