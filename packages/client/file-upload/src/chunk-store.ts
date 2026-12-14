/** Instance-local, resumable file staging. SQLite transactions commit each accepted part. */
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate as yieldToHost } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { CHUNK_BYTES } from './protocol.ts'

interface ChunkConfig {
  directory: string
  maxFileBytes: number
  quotaBytes: number
  ttlMs: number
  onCleanupError?: (error: unknown) => void
  maxBufferedParts?: number
}

interface Receipt {
  receiptId: string
  file: { attachmentId: string; name: string; bytes: number }
}

type Publish = (bytes: AsyncIterable<Uint8Array>) => Promise<Receipt>

function json(data: object, status = 200): Response {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function failure(status: number, reason: string): Response {
  return json({ reason }, status)
}

/** One store per Host. Scope and metadata participate in every database key. */
export class ChunkStore {
  private readonly db: DatabaseSync
  private readonly finishing = new Map<string, Promise<Response>>()
  private readonly completed = new Map<string, { value: Receipt; owner: WeakRef<object>; expires: number }>()
  private buffered = 0
  private readonly sweep: ReturnType<typeof setInterval>

  /** @param config - private staging directory, byte reservations and inactivity lifetime. */
  constructor(private readonly config: ChunkConfig) {
    mkdirSync(config.directory, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(config.directory, 'uploads-v1.sqlite'))
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA auto_vacuum=INCREMENTAL;
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY, size INTEGER NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS parts(
        id TEXT NOT NULL REFERENCES uploads ON DELETE CASCADE,
        idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(id, idx)
      ) WITHOUT ROWID;
    `)
    this.cleanup()
    this.sweep = setInterval(() => {
      try {
        this.cleanup()
      } catch (error) {
        config.onCleanupError?.(error)
      }
    }, Math.min(config.ttlMs, 60_000))
    this.sweep.unref()
  }

  private cleanup(): void {
    const now = Date.now()
    this.db.prepare('DELETE FROM uploads WHERE expires <= ?').run(now)
    this.db.exec('PRAGMA incremental_vacuum(2048)')
    for (const [key, entry] of this.completed) if (entry.expires <= now || !entry.owner.deref()) this.completed.delete(key)
  }

  /** Release database and timer handles. Accepted parts stay available until expiry. */
  close(): void {
    clearInterval(this.sweep)
    this.db.close()
    this.completed.clear()
  }

  /**
   * Handle an owner-authenticated POST after resolving its ordinary Session.
   * @param request - upload metadata and at most one part body.
   * @param publish - stores verified ordered bytes using the regular staged file receipt service.
   * @param owner - exact live Session owning a completed receipt.
   * @returns status, an acknowledgement, or the final receipt envelope.
   */
  async handle(request: Request, publish: Publish, owner: object = this): Promise<Response> {
    if (request.method !== 'POST') return failure(405, 'METHOD')
    if (request.headers.get('content-type') !== 'application/octet-stream') return failure(415, 'MEDIA_TYPE')
    const q = new URL(request.url).searchParams
    const session = q.get('sessionId')
    const op = q.get('op')
    if (op !== 'part' && request.body && !await boundedBody(request, 0)) return failure(400, 'CONTROL_BODY')
    const size = Number(q.get('size'))
    if (!session || !Number.isSafeInteger(size) || size <= CHUNK_BYTES) return failure(400, 'METADATA')
    if (size > this.config.maxFileBytes) return json({ reason: 'FILE_TOO_LARGE', maxBytes: this.config.maxFileBytes }, 413)
    if (op === 'limits') return json({ parallelParts: Math.min(2, this.config.maxBufferedParts ?? 4) })
    const upload = q.get('upload')
    const sha = q.get('sha256')
    const name = q.get('name')
    if (!upload || !/^[0-9a-f-]{36}$/.test(upload) || !sha || !/^[0-9a-f]{64}$/.test(sha)
      || (name !== null && name.length > 1024)) return failure(400, 'METADATA')
    const id = createHash('sha256').update(JSON.stringify([session, upload, sha, size, name])).digest('hex')
    const receipt = this.completed.get(id)
    if (receipt?.owner.deref() === owner && receipt.expires > Date.now() && (op === 'status' || op === 'complete')) {
      return json({ ok: true, value: receipt.value })
    }
    const expires = Date.now() + this.config.ttlMs
    if (op === 'status') {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        this.db.prepare('DELETE FROM uploads WHERE expires <= ?').run(Date.now())
        if (!this.db.prepare('SELECT 1 FROM uploads WHERE id=?').get(id)) {
          const row = this.db.prepare('SELECT COALESCE(SUM(size),0) AS used FROM uploads').get()
          if (Number(row?.used) + size > this.config.quotaBytes) return failure(507, 'STAGING_QUOTA')
          this.db.prepare('INSERT INTO uploads VALUES(?,?,?)').run(id, size, expires)
        } else this.db.prepare('UPDATE uploads SET expires=? WHERE id=?').run(expires, id)
        const parts = this.db.prepare('SELECT idx FROM parts WHERE id=? ORDER BY idx').all(id).map(row => Number(row.idx))
        this.db.exec('COMMIT')
        return json({ parts })
      } finally {
        if (this.db.isTransaction) this.db.exec('ROLLBACK')
      }
    }
    if (!this.db.prepare('UPDATE uploads SET expires=? WHERE id=? AND expires>?').run(expires, id, Date.now()).changes) {
      return failure(404, 'UPLOAD_EXPIRED')
    }
    const count = Math.ceil(size / CHUNK_BYTES)
    if (op === 'part') {
      const raw = q.get('part')
      const part = Number(raw)
      const digest = q.get('checksum')
      if (raw === null || String(part) !== raw || !Number.isInteger(part) || part < 0 || part >= count
        || !digest || !/^[a-f0-9]{64}$/.test(digest)) return failure(400, 'PART_METADATA')
      if (this.buffered >= (this.config.maxBufferedParts ?? 4)) return failure(429, 'STAGING_BUSY')
      this.buffered++
      try {
        const expected = Math.min(CHUNK_BYTES, size - part * CHUNK_BYTES)
        const bytes = await boundedBody(request, expected)
        if (!bytes || createHash('sha256').update(bytes).digest('hex') !== digest) return failure(422, 'PART_INTEGRITY')
        // An expired or completed upload cannot be recreated by a slow request.
        const saved = this.db.prepare('INSERT OR IGNORE INTO parts SELECT id, ?, ? FROM uploads WHERE id=? AND expires>?')
          .run(part, bytes, id, Date.now())
        if (!saved.changes && !this.db.prepare('SELECT 1 FROM parts WHERE id=? AND idx=?').get(id, part)) {
          return failure(404, 'UPLOAD_EXPIRED')
        }
        return json({})
      } finally {
        this.buffered--
      }
    }
    if (op !== 'complete') return failure(400, 'OPERATION')
    const pending = this.finishing.get(id)
    if (pending) return (await pending).clone()
    if (this.finishing.size >= (this.config.maxBufferedParts ?? 4)) return failure(429, 'STAGING_BUSY')
    if (this.db.prepare('SELECT count(*) AS n FROM parts WHERE id=?').get(id)?.n !== count) {
      return failure(409, 'PARTS_MISSING')
    }
    const complete = this.finish(id, size, sha, publish, owner)
    this.finishing.set(id, complete)
    try {
      return (await complete).clone()
    } finally {
      this.finishing.delete(id)
    }
  }

  private async finish(id: string, size: number, sha: string, publish: Publish, owner: object): Promise<Response> {
    const db = this.db
    const integrity = { failed: false }
    async function* orderedBytes(): AsyncGenerator<Uint8Array> {
      const hash = createHash('sha256')
      let total = 0
      const read = db.prepare('SELECT data FROM parts WHERE id=? AND idx=?')
      for (let index = 0; index < Math.ceil(size / CHUNK_BYTES); index++) {
        const data = read.get(id, index)?.data
        if (!(data instanceof Uint8Array)) break
        total += data.byteLength
        hash.update(data)
        yield data
        await yieldToHost()
      }
      if (total !== size || hash.digest('hex') !== sha) {
        integrity.failed = true
        throw new Error('Upload failed whole-file integrity verification')
      }
    }
    try {
      const value = await publish(orderedBytes())
      this.completed.set(id, { value, owner: new WeakRef(owner), expires: Date.now() + this.config.ttlMs })
      this.db.prepare('DELETE FROM uploads WHERE id=?').run(id)
      return json({ ok: true, value })
    } catch (error) {
      if (!integrity.failed) throw error
      this.db.prepare('DELETE FROM uploads WHERE id=?').run(id)
      return failure(422, 'FILE_INTEGRITY')
    }
  }
}

async function boundedBody(request: Request, expected: number): Promise<Uint8Array | undefined> {
  const reader = request.body?.getReader()
  if (!reader) return
  const bytes = new Uint8Array(expected)
  let at = 0
  try {
    for (;;) {
      request.signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) return at === expected ? bytes : undefined
      if (at + value.byteLength > expected) {
        await reader.cancel()
        return
      }
      bytes.set(value, at)
      at += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}
