/** The Office preview HTTP route bounds source admission and redacts converter failures. */
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import { OfficeKitError, OfficeKitGeneration, OfficeKitKey, type OfficeKit } from '@deepseek-ai/dsh-office-kit'
import { expect, it, vi } from 'vitest'
import { artifactOfficePreview } from '../src/office-preview.ts'
import { MAX_ARTIFACT_PDF_PREVIEW_BYTES } from '../src/types.ts'

const url = 'https://agentos.example/api/artifacts.officePreview?sessionId=owned&eventSeq=4&fileIndex=0'
const original = new Uint8Array([1, 2, 3])
const ref: FileAttachmentRef = {
  attachmentId: 'sha256:sealed' as FileAttachmentRef['attachmentId'],
  name: 'published.docx',
  bytes: original.length,
}
const lifetime = () => new AbortController().signal

it('rejects unsupported or excessive publications before reading or submitting to OfficeKit', async () => {
  const resolve = vi.fn().mockResolvedValueOnce({ ...ref, name: 'document.xlsm' })
    .mockResolvedValueOnce({ ...ref, bytes: MAX_ARTIFACT_PDF_PREVIEW_BYTES + 1 })
  const convert = vi.fn<OfficeKit['convert']>()
  const read = vi.fn(async function* () { yield original })
  const preview = artifactOfficePreview(resolve, read, convert, 60_000, lifetime())

  expect((await preview(new Request(url))).status).toBe(415)
  expect((await preview(new Request(url))).status).toBe(413)
  expect(read).not.toHaveBeenCalled()
  expect(convert).not.toHaveBeenCalled()
})

it('leaves the source unread until admission and enforces the capacity reserved by OfficeKit', async () => {
  const read = vi.fn(async function* () { yield original })
  const convert = vi.fn<OfficeKit['convert']>().mockImplementation(async ({ source }, signal) => {
    expect(read).not.toHaveBeenCalled()
    expect(source.bytes).toBe(ref.bytes)
    expect(source.version).toBe(ref.attachmentId)
    await source.read(signal!, ref.bytes - 1)
    throw new Error('Unexpected read')
  })
  const preview = artifactOfficePreview(async () => ref, read, convert, 60_000, lifetime())

  const response = await preview(new Request(url))
  expect(response.status).toBe(413)
  expect(await response.text()).toBe('')
  expect(read).not.toHaveBeenCalled()
})

it('cancels admission under the route deadline and responds without private diagnostics', async () => {
  const read = vi.fn(async function* () { yield original })
  const convert = vi.fn<OfficeKit['convert']>().mockImplementationOnce((_request, signal) =>
    new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => { reject(new Error('Private timeout details')) }, { once: true })
    }),
  ).mockRejectedValueOnce(new OfficeKitError('invalid-document', 'Private engine diagnostic'))
  const preview = artifactOfficePreview(async () => ref, read, convert, 20, lifetime())

  const timeout = await preview(new Request(url))
  expect(timeout.status).toBe(504)
  expect(await timeout.text()).toBe('')
  const rejected = await preview(new Request(url))
  expect(rejected.status).toBe(422)
  expect(await rejected.text()).toBe('')
})

it.each([
  [new OfficeKitError('output-too-large', 'Private output diagnostic'), 413],
  [new OfficeKitError('unsupported-format', 'Private format diagnostic'), 422],
  [new OfficeKitError('timeout', 'Private timeout diagnostic'), 504],
  [new OfficeKitError('unavailable', 'Private engine diagnostic'), 503],
  [new Error('Private storage diagnostic'), 503],
] as const)('returns a sanitized status for a conversion failure (%s)', async (failure, status) => {
  const convert = vi.fn<OfficeKit['convert']>().mockRejectedValue(failure)
  const preview = artifactOfficePreview(async () => ref, vi.fn(), convert, 60_000, lifetime())
  const response = await preview(new Request(url))
  expect(response.status).toBe(status)
  expect(await response.text()).toBe('')
})

it('refuses an oversized finished PDF before starting the response body', async () => {
  const pdf = new Uint8Array(MAX_ARTIFACT_PDF_PREVIEW_BYTES + 1)
  const convert = vi.fn<OfficeKit['convert']>().mockResolvedValue({
    pdf, missingFonts: [], cacheKey: OfficeKitKey('test'), generation: OfficeKitGeneration('test'),
  })
  const preview = artifactOfficePreview(async () => ref, vi.fn(), convert, 60_000, lifetime())
  const response = await preview(new Request(url))
  expect(response.status).toBe(413)
  expect(response.headers.get('content-length')).toBeNull()
  expect(await response.text()).toBe('')
})
