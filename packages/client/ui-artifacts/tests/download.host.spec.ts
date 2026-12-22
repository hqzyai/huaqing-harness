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
  expect(response.headers.get('cache-control')).toBe('private, no-store, no-transform')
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

it.each([
  '',
  '?sessionId=&eventSeq=4&fileIndex=0',
  '?sessionId=%20owned&eventSeq=4&fileIndex=0',
  `?sessionId=${'x'.repeat(513)}&eventSeq=4&fileIndex=0`,
  '?sessionId=owned&eventSeq=9007199254740992&fileIndex=0',
  '?sessionId=owned&eventSeq=4&fileIndex=1.2',
])('rejects invalid receipt coordinates before lookup (%s)', async (query) => {
  const resolve = vi.fn()
  const read = vi.fn()
  const download = artifactDownloader(resolve, read, lifetime())
  const response = await download(new Request(origin + query))
  expect(response.status).toBe(400)
  expect(resolve).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
})

it('encodes punctuation in the filename and serves an empty file', async () => {
  const empty = { ...ref, name: "Memo! (owner's copy)*.txt", bytes: 0 }
  const download = artifactDownloader(async () => empty, async function* () { yield new Uint8Array() }, lifetime())
  const response = await download(request())
  expect(response.headers.get('content-length')).toBe('0')
  expect(response.headers.get('content-disposition')).toContain('Memo%21%20%28owner%27s%20copy%29%2A.txt')
  expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0)
})

it.each([data.subarray(0, 1), new Uint8Array(data.length + 1)])('refuses a read whose reported byte count disagrees with the receipt', async (chunk) => {
  const download = artifactDownloader(async () => ref, async function* () { yield chunk }, lifetime())
  const response = await download(request())
  expect(response.status).toBe(503)
  expect(response.headers.get('content-length')).toBeNull()
  expect(await response.text()).toBe('')
})

it.each([Number.NaN, -1])('rejects invalid stored lengths before allocating (%s)', async (bytes) => {
  const read = vi.fn()
  const download = artifactDownloader(async () => ({ ...ref, bytes }), read, lifetime())
  expect((await download(request())).status).toBe(413)
  expect(read).not.toHaveBeenCalled()
})

it('releases an unfinished multi-chunk response when the reader cancels', async () => {
  const bytes = new Uint8Array(128 * 1024)
  bytes[bytes.length - 1] = 12
  const download = artifactDownloader(async () => ({ ...ref, bytes: bytes.length }),
    async function* () { yield bytes }, lifetime())
  const first = await download(request())
  expect((await download(request())).status).toBe(503)
  await first.body?.cancel()
  const retry = await download(request())
  expect(retry.status).toBe(200)
  expect(new Uint8Array(await retry.arrayBuffer())).toEqual(bytes)
})

it('rejects an aborted response body and admits another request', async () => {
  const bytes = new Uint8Array(128 * 1024)
  const cancel = new AbortController()
  const download = artifactDownloader(async () => ({ ...ref, bytes: bytes.length }),
    async function* () { yield bytes }, lifetime())
  const first = await download(new Request(request(), { signal: cancel.signal }))
  cancel.abort()
  await expect(first.arrayBuffer()).rejects.toMatchObject({ name: 'AbortError' })
  const retry = await download(request())
  expect(retry.status).toBe(200)
  await retry.arrayBuffer()
})
