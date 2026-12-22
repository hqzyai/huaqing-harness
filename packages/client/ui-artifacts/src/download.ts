/** Download a verified publication through the owner-only Connection API. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { AttachmentStore, FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { ARTIFACT_DOWNLOAD_PATH, type ArtifactReceipt } from './types.ts'

const MAX_BYTES = 64 * 1024 * 1024
const CHUNK_BYTES = 64 * 1024
// Compression would remove the Content-Length checked by the preview and download clients.
const NO_STORE = { 'cache-control': 'private, no-store, no-transform', 'x-content-type-options': 'nosniff' }

/** Resolve a saved file in the authenticated Runtime's catalogue. */
export type FindPublished = (receipt: ArtifactReceipt, signal: AbortSignal) => Promise<FileAttachmentRef | undefined>

function coordinate(value: string | null): number | undefined {
  if (value === null || !/^\d{1,16}$/.test(value)) return
  const candidate = Number(value)
  if (Number.isSafeInteger(candidate)) return candidate
}

function receiptFrom(url: string): ArtifactReceipt | undefined {
  const query = new URL(url).searchParams
  const sessionId = query.get('sessionId')
  const eventSeq = coordinate(query.get('eventSeq'))
  const fileIndex = coordinate(query.get('fileIndex'))
  if (sessionId === null || sessionId.length === 0 || sessionId.length > 512 || sessionId.trim() !== sessionId
    || eventSeq === undefined || fileIndex === undefined) return
  return { sessionId: sessionId as SessionId, eventSeq: eventSeq as SessionSeq, fileIndex }
}

/** The encoded display name is an HTTP header value, never a path. */
function disposition(name: string): string {
  const encoded = encodeURIComponent(name.toWellFormed()).replace(/[!'()*]/g, character =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="artifact"; filename*=UTF-8''${encoded}`
}

/**
 * Refuse a file request without returning storage or converter details.
 * @param status - HTTP status visible to the client.
 * @returns a private empty response.
 */
export function refused(status: number): Response {
  return new Response(null, { status, headers: NO_STORE })
}

/**
 * Verify the complete sealed file before returning it to a caller.
 * @param read - attachment stream including digest verification.
 * @param ref - authorized file reference whose size the caller already bounded.
 * @param signal - read lifetime.
 * @returns the verified original bytes.
 */
export async function verifiedFile(
  read: AttachmentStore['readFileStream'], ref: FileAttachmentRef, signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(ref.bytes)
  let offset = 0
  for await (const chunk of read(ref, signal)) {
    if (offset + chunk.length > bytes.length) throw new Error('Published file has excess bytes')
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  if (offset !== bytes.length) throw new Error('Published file is incomplete')
  return bytes
}

function downloadBody(bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal, release: () => void): ReadableStream<Uint8Array<ArrayBuffer>> {
  let offset = 0
  return new ReadableStream({
    pull(controller) {
      if (signal.aborted) {
        controller.error(signal.reason)
        release()
        return
      }
      const end = Math.min(offset + CHUNK_BYTES, bytes.length)
      if (end > offset) controller.enqueue(bytes.slice(offset, end))
      offset = end
      if (offset === bytes.length) {
        controller.close()
        release()
      }
    },
    cancel() { release() },
  })
}

/** A bounded binary response whose bytes are complete before the browser sees headers. */
export interface PreparedArtifact {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly contentType: string
  readonly name: string
}

/** Prepare one authorized response, or return a sanitized refusal. */
export type PrepareArtifact = (
  ref: FileAttachmentRef, receipt: ArtifactReceipt, signal: AbortSignal,
) => Promise<PreparedArtifact | Response>

/**
 * Serve one response at a time until its body drains or is canceled. Connection admits the Runtime owner.
 * @param resolve - finds a durable publication by its exact receipt coordinates.
 * @param prepare - reads or converts the sealed publication under its own byte limits.
 * @param lifetime - cancellation of the hosting route when it unloads.
 * @returns the handler for the owner's exact Fetch route.
 */
export function artifactResponse(
  resolve: FindPublished, prepare: PrepareArtifact, lifetime: AbortSignal,
): (request: Request) => Promise<Response> {
  let active = false
  return async (request) => {
    const receipt = receiptFrom(request.url)
    if (receipt === undefined) return refused(400)
    if (active) return new Response(null, { status: 503, headers: { ...NO_STORE, 'retry-after': '1' } })
    const signal = AbortSignal.any([request.signal, lifetime])
    signal.throwIfAborted()
    active = true
    let handedOff = false
    let released = false
    const release = (): void => {
      if (released) return
      released = true
      signal.removeEventListener('abort', release)
      active = false
    }
    try {
      const ref = await resolve(receipt, signal)
      if (ref === undefined) return refused(404)
      const file = await prepare(ref, receipt, signal)
      if (file instanceof Response) return file
      signal.throwIfAborted()
      signal.addEventListener('abort', release, { once: true })
      const body = downloadBody(file.bytes, signal, release)
      const response = new Response(body, {
        headers: {
          ...NO_STORE,
          'content-type': file.contentType,
          'content-length': String(file.bytes.length),
          'content-disposition': disposition(file.name),
        },
      })
      handedOff = true
      return response
    } catch (_error: unknown) {
      signal.throwIfAborted()
      return refused(503)
    } finally {
      if (!handedOff) release()
    }
  }
}

/**
 * Create the bounded verbatim download handler.
 * @param resolve - finds a durable publication by its exact receipt coordinates.
 * @param read - reads and verifies that sealed file.
 * @param lifetime - cancellation of the hosting route when it unloads.
 * @returns the handler for the download route.
 */
export function artifactDownloader(
  resolve: FindPublished, read: AttachmentStore['readFileStream'], lifetime: AbortSignal,
): (request: Request) => Promise<Response> {
  return artifactResponse(resolve, async (ref, _receipt, signal) => {
    if (!Number.isSafeInteger(ref.bytes) || ref.bytes < 0 || ref.bytes > MAX_BYTES) return refused(413)
    const bytes = await verifiedFile(read, ref, signal)
    return { bytes, contentType: 'application/octet-stream', name: ref.name }
  }, lifetime)
}

/**
 * Register the attachment download below the existing authenticated Runtime mount.
 * @param ctx - Host scope owning attachments and Connection.
 * @param resolve - resolves the exact publication in this Runtime's catalogue.
 */
export function registerArtifactDownload(ctx: Context, resolve: FindPublished): void {
  registerArtifactRoute(ctx, ARTIFACT_DOWNLOAD_PATH,
    lifetime => artifactDownloader(resolve, (ref, signal) => ctx.attachments.readFileStream(ref, signal), lifetime))
}

/**
 * Register an owner-only binary route scoped to the supplying Host fiber.
 * @param ctx - Host scope with the authenticated Connection.
 * @param path - an exact artifact endpoint.
 * @param create - create a handler bound to the route lifetime.
 */
export function registerArtifactRoute(
  ctx: Context, path: string, create: (lifetime: AbortSignal) => (request: Request) => Promise<Response>,
): void {
  ctx.effect(() => {
    const lifetime = new AbortController()
    const dispose = ctx.connection.fetch.register({
      path, methods: ['GET'], requestBody: 'buffered', fetch: create(lifetime.signal),
    })
    return async () => {
      lifetime.abort()
      await dispose()
    }
  })
}
