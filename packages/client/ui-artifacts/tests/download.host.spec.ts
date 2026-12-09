/** Download responses validate the published receipt and its complete verified bytes. */
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import { expect, it, vi } from 'vitest'
import { artifactDownloader } from '../src/download.ts'

const origin = 'https://agentos.example/api/artifacts.download'
const request = () => new Request(`${origin}?sessionId=owned-session&eventSeq=4&fileIndex=0`)
const data = new Uint8Array([48, 20, 100])
const ref: FileAttachmentRef = {
  attachmentId: 'sha256:example' as FileAttachmentRef['attachmentId'],
  name: '工作表.csv',
  bytes: data.length,
}
const lifetime = () => new AbortController().signal

it('returns the sealed file under an encoded name and exact version coordinates', async () => {
  const resolve = vi.fn().mockResolvedValue(ref)
  const read = vi.fn(async function* () { yield data })
  const download = artifactDownloader(resolve, read, lifetime())
  const response = await download(request())

  expect(resolve).toHaveBeenCalledExactlyOnceWith({ sessionId: 'owned-session', eventSeq: 4, fileIndex: 0 }, expect.any(AbortSignal))
  expect(read).toHaveBeenCalledExactlyOnceWith(ref, expect.any(AbortSignal))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(response.headers.get('content-type')).toBe('application/octet-stream')
  expect(response.headers.get('content-disposition')).toContain(encodeURIComponent(ref.name))
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(data)
})

it('refuses missing coordinates, unknown receipts and oversized files without reading attachments', async () => {
  const resolve = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ...ref, bytes: 64 * 1024 * 1024 + 1 })
  const read = vi.fn(async function* () { yield data })
  const download = artifactDownloader(resolve, read, lifetime())

  expect((await download(new Request(`${origin}?sessionId=owned-session&eventSeq=-1&fileIndex=0`))).status).toBe(400)
  expect((await download(request())).status).toBe(404)
  expect((await download(request())).status).toBe(413)
  expect(read).not.toHaveBeenCalled()
})

it('withholds bytes and disposition when the attachment stream fails verification', async () => {
  const read = async function* () {
    yield data
    throw new Error('digest verification failed')
  }
  const download = artifactDownloader(async () => ref, read, lifetime())
  const response = await download(request())

  expect(response.status).toBe(503)
  expect(response.headers.get('content-disposition')).toBeNull()
  expect(await response.text()).toBe('')
})

it('restricts simultaneous download reads and admits a retry after streaming the response', async () => {
  const waiting = Promise.withResolvers<undefined>()
  const read = async function* () {
    await waiting.promise
    yield data
  }
  const download = artifactDownloader(async () => ref, read, lifetime())
  const first = download(request())
  expect((await download(request())).status).toBe(503)
  waiting.resolve(undefined)
  await (await first).arrayBuffer()
  const retried = await download(request())
  expect(retried.status).toBe(200)
  await retried.arrayBuffer()
})
