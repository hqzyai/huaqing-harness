/** Resumable generic-file transport for the browser composer. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { Hash, hash } from 'fast-sha256'
import { CHUNK_BYTES, CHUNK_UPLOAD_ROUTE } from '../protocol.ts'

type Post = (path: string, body: Blob, signal?: AbortSignal) => Promise<{ status: number; body: string }>
const identities = new WeakMap<Blob, Map<string, string>>()
const activeIds = new Set<string>()
const digests = new WeakMap<Blob, string>()

function fields(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid upload response')
  return value as Record<string, unknown>
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function digest(file: Blob, signal?: AbortSignal): Promise<string> {
  const known = digests.get(file)
  if (known) return known
  const hasher = new Hash()
  for (let at = 0; at < file.size; at += CHUNK_BYTES) {
    signal?.throwIfAborted()
    hasher.update(new Uint8Array(await file.slice(at, at + CHUNK_BYTES).arrayBuffer()))
  }
  const sha = hex(hasher.digest())
  digests.set(file, sha)
  return sha
}

// Browsers may disable session storage. The draft still resumes in the same page.
function pendingId(file: Blob, key: string): { id: string; done(): void } {
  let ids = identities.get(file)
  if (!ids) {
    ids = new Map()
    identities.set(file, ids)
  }
  let saved: string | null = null
  try {
    saved = globalThis.sessionStorage.getItem(key) ?? null
  } catch (_error) { /* Storage access may be denied by the embedding page. */ }
  const previous = ids.get(key) ?? saved
  const id = previous && !activeIds.has(previous) && /^[a-f0-9-]{36}$/.test(previous) ? previous : randomUUID()
  activeIds.add(id)
  ids.set(key, id)
  try {
    globalThis.sessionStorage.setItem(key, id)
  } catch (_error) { /* This draft retains the id in memory. */ }
  return { id, done() {
    if (ids.get(key) === id) ids.delete(key)
    try {
      if (globalThis.sessionStorage.getItem(key) === id) globalThis.sessionStorage.removeItem(key)
    } catch (_error) { /* The in-memory upload id has already been retired. */ }
  } }
}

/**
 * Send two bounded parts at a time, resuming acknowledged indexes on retry.
 * @param sessionId - receiving ordinary Session.
 * @param file - immutable browser attachment.
 * @param name - optional display name.
 * @param post - authenticated, document-relative request carrier.
 * @param signal - cancellation of hashing and in-flight requests.
 * @param progress - confirmed byte count, including previously accepted parts.
 * @returns the regular staged file receipt envelope or attachment rejection.
 */
export async function sendChunkedFile(
  sessionId: string, file: Blob, name: string | undefined, post: Post, signal?: AbortSignal,
  progress?: (value: { loaded: number; total: number }) => void,
): Promise<string> {
  const query = new URLSearchParams({ sessionId, size: String(file.size) })
  if (name !== undefined) query.set('name', name)
  const empty = new Blob([])
  const call = (op: string, args: Record<string, string> = {}, body = empty, abort = signal) => {
    abort?.throwIfAborted()
    const params = new URLSearchParams(query)
    params.set('op', op)
    for (const [key, value] of Object.entries(args)) params.set(key, value)
    return post(`${CHUNK_UPLOAD_ROUTE}?${params.toString()}`, body, abort)
  }
  const limits = await call('limits')
  if (limits.status === 413) {
    const info = fields(limits.body)
    if (typeof info.maxBytes === 'number' && Number.isSafeInteger(info.maxBytes) && info.maxBytes > 0) {
      return JSON.stringify({ ok: false, error: { code: 'session/attachment-invalid', message: 'File exceeds the upload limit.',
        details: { reason: 'FILE_TOO_LARGE', maxBytes: info.maxBytes } } })
    }
  }
  check(limits)
  const policy = fields(limits.body)
  if (policy.ok === false) return limits.body
  const sha = await digest(file, signal)
  const key = 'dsh.pending-upload.v1:' + JSON.stringify([typeof location === 'undefined' ? '' : location.pathname, sessionId, name, sha])
  const attempt = pendingId(file, key)
  query.set('sha256', sha)
  query.set('upload', attempt.id)
  try {
    const result = await transfer()
    if (fields(result).ok === true) attempt.done()
    return result
  } finally {
    activeIds.delete(attempt.id)
  }

  async function transfer(): Promise<string> {
    const state = await call('status')
    check(state)
    const status = fields(state.body)
    if (status.ok === false) return state.body
    if (status.ok === true) {
      return state.body
    }
    const count = Math.ceil(file.size / CHUNK_BYTES)
    if (!Array.isArray(status.parts) || !status.parts.every((i: unknown) =>
      typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < count)) throw new TypeError('Invalid upload status')
    const accepted = new Set<number>(status.parts)
    let loaded = 0
    const missing: number[] = []
    for (let i = 0; i < count; i++) {
      if (accepted.has(i)) loaded += Math.min(CHUNK_BYTES, file.size - i * CHUNK_BYTES)
      else missing.push(i)
    }
    progress?.({ loaded, total: file.size })
    const group = new AbortController()
    const abort = signal ? AbortSignal.any([group.signal, signal]) : group.signal
    const queue = missing.values()
    const worker = async () => {
      for (const index of queue) {
        abort.throwIfAborted()
        const part = file.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES)
        const checksum = hex(hash(new Uint8Array(await part.arrayBuffer())))
        const result = await call('part', { part: String(index), checksum }, part, abort)
        check(result)
        const ack = fields(result.body)
        if (ack.ok === false) throw new Error('Session refused the upload part')
        loaded += part.size
        progress?.({ loaded, total: file.size })
      }
    }
    const jobs = policy.parallelParts === 1 ? [worker()] : [worker(), worker()]
    try {
      await Promise.all(jobs)
    } catch (error) {
      group.abort()
      await Promise.allSettled(jobs)
      throw error
    }
    const final = await call('complete')
    check(final)
    return final.body
  }
}

function check(response: { status: number }): void {
  if (response.status !== 200) throw new Error(`Chunk upload failed with HTTP ${response.status}`)
}
