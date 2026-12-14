import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ChunkStore } from '../src/chunk-store.ts'
import { sendChunkedFile } from '../src/client/chunk-upload.ts'
import { CHUNK_BYTES } from '../src/protocol.ts'

it('resumes a 25 MiB + 1 byte file after an interrupted request and a Host restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-chunks-test-'))
  const config = { directory: dir, maxFileBytes: 64 * 1024 ** 2, quotaBytes: 128 * 1024 ** 2, ttlMs: 60_000 }
  let store = new ChunkStore(config)
  const accepted: number[] = []
  const sizes: number[] = []
  const received = createHash('sha256')
  const input = new Uint8Array(25 * 1024 ** 2 + 1)
  for (let at = 0; at < input.length; at += 65537) input[at] = (at % 251) + 1
  const expected = createHash('sha256').update(input).digest('hex')
  let cut = true
  let loseReceipt = true
  let commits = 0
  const pending = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => pending.get(key) ?? null,
    setItem: (key: string, value: string) => pending.set(key, value),
    removeItem: (key: string) => pending.delete(key),
  })
  let file = new Blob([input])
  const send = () => sendChunkedFile('s1', file, '标书.pdf', async (path, body, signal) => {
    const request = new Request(new URL(path, 'http://host/prefix/'), {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body, ...(signal ? { signal } : {}),
    })
    const query = new URL(request.url).searchParams
    sizes.push(body.size)
    if (body.size > 25 * 1024 ** 2) return { status: 413, body: '' }
    if (cut && query.get('part') === '2') throw new Error('link down')
    const response = await store.handle(request, async (data) => {
      commits++
      for await (const chunk of data) received.update(chunk)
      return { receiptId: 'r1', file: { attachmentId: 'file', name: '标书.pdf', bytes: input.length } }
    })
    if (query.has('part') && response.ok) accepted.push(Number(query.get('part')))
    if (!cut && loseReceipt && query.get('op') === 'complete' && response.ok) {
      loseReceipt = false
      throw new Error('lost receipt')
    }
    return { status: response.status, body: await response.text() }
  }, new AbortController().signal)
  try {
    await expect(send()).rejects.toThrow('link down')
    expect(accepted).toContain(0)
    store.close()
    store = new ChunkStore(config)
    file = new Blob([input])
    cut = false
    await expect(send()).rejects.toThrow('lost receipt')
    expect(JSON.parse(await send())).toMatchObject({ ok: true, value: { receiptId: 'r1' } })
    expect(accepted.sort()).toEqual([0, 1, 2, 3])
    expect(Math.max(...sizes)).toBe(CHUNK_BYTES)
    expect(pending.size).toBe(0)
    expect(commits).toBe(1)
    expect(received.digest('hex')).toBe(expected)
  } finally {
    store.close()
    vi.unstubAllGlobals()
    await rm(dir, { recursive: true, force: true })
  }
})

it('enforces size and staging quotas, session isolation, checksums and expiry', async () => {
  const size = CHUNK_BYTES + 1
  const dir = await mkdtemp(join(tmpdir(), 'dsh-chunks-limits-'))
  const store = new ChunkStore({ directory: dir, ttlMs: 60000, maxFileBytes: size, quotaBytes: size })
  const upload = '00000000-0000-4000-a000-000000000001'
  const sha256 = '0'.repeat(64)
  const block = new Uint8Array(CHUNK_BYTES)
  const checksum = createHash('sha256').update(block).digest('hex')
  let receipts = 0
  const send = (op: string, override: Record<string, string> = {}, body = new Uint8Array()) => {
    const query = new URLSearchParams({ sessionId: 'one', size: String(size), upload, sha256, op, ...override })
    return store.handle(new Request('http://host/?' + query.toString(), {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Blob([body]),
    }), async (data) => {
      for await (const _chunk of data) { /* The receiver consumes all bytes before issuing a receipt. */ }
      receipts++
      return { receiptId: 'r', file: { attachmentId: 'f', name: 'file', bytes: size } }
    })
  }
  try {
    expect((await send('limits', { size: String(size + 1) })).status).toBe(413)
    expect(await (await send('status')).json()).toEqual({ parts: [] })
    expect((await send('status', { sessionId: 'two' })).status).toBe(507)
    expect((await send('complete', { sessionId: 'two' })).status).toBe(404)
    expect((await send('complete')).status).toBe(409)
    expect((await send('part', { part: '0', checksum }, new Uint8Array(3))).status).toBe(422)
    expect((await send('part', { part: '1', checksum }, block)).status).toBe(422)
    expect((await send('part', { part: '0', checksum: sha256 }, block)).status).toBe(422)
    expect((await send('part', { part: '0', checksum }, block)).status).toBe(200)
    expect((await send('part', { part: '0', checksum }, block)).status).toBe(200)
    expect(await (await send('status')).json()).toEqual({ parts: [0] })
    const tail = block.slice(0, 1)
    expect((await send('part', { part: '1', checksum: createHash('sha256').update(tail).digest('hex') }, tail)).status).toBe(200)
    expect((await send('complete')).status).toBe(422)
    expect(receipts).toBe(0)
    expect(await (await send('status')).json()).toEqual({ parts: [] })
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001)
    expect((await send('complete')).status).toBe(404)
    expect((await send('status', { sessionId: 'two' })).status).toBe(200)
  } finally {
    vi.restoreAllMocks()
    store.close()
    await rm(dir, { recursive: true, force: true })
  }
})
