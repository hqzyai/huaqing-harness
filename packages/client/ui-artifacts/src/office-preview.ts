/** Convert only authorized sealed Office attachments for a bounded PDF preview. */
import type { Context } from '@deepseek-ai/cordis'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { OfficeKitError, OfficeSourceKey, type OfficeKit } from '@deepseek-ai/dsh-office-kit'
import { artifactResponse, type FindPublished, refused, registerArtifactRoute, verifiedFile } from './download.ts'
import { ARTIFACT_OFFICE_PREVIEW_PATH, MAX_ARTIFACT_PDF_PREVIEW_BYTES, artifactOfficeExtension } from './types.ts'

/**
 * Create the route handler using the Runtime's shared OfficeKit queue and sealed attachment store.
 * @param resolve - finds the exact saved file in the authenticated Runtime.
 * @param read - reads and verifies the saved attachment after OfficeKit admission.
 * @param convert - shared provider operation using its configured archive and conversion limits.
 * @param timeoutMs - deadline including time spent waiting for provider admission.
 * @param lifetime - cancellation of the hosting route.
 * @returns an owner route handler that sends the complete converted PDF.
 */
export function artifactOfficePreview(
  resolve: FindPublished, read: AttachmentStore['readFileStream'], convert: OfficeKit['convert'],
  timeoutMs: number, lifetime: AbortSignal,
): (request: Request) => Promise<Response> {
  return artifactResponse(resolve, async (ref, receipt, signal) => {
    const extension = artifactOfficeExtension(ref.name)
    if (extension === undefined) return refused(415)
    if (!Number.isSafeInteger(ref.bytes) || ref.bytes <= 0 || ref.bytes > MAX_ARTIFACT_PDF_PREVIEW_BYTES) return refused(413)
    const version = ref.attachmentId
    const deadline = AbortSignal.timeout(timeoutMs)
    const conversion = AbortSignal.any([signal, deadline])
    try {
      const { pdf } = await convert({
        extension, priority: 'foreground',
        source: {
          key: OfficeSourceKey(JSON.stringify(['sealed-artifact', receipt.sessionId, receipt.eventSeq, receipt.fileIndex])),
          version, bytes: ref.bytes,
          async read(conversionSignal, maxBytes) {
            if (ref.bytes > maxBytes) throw new OfficeKitError('input-too-large', 'Published Office file exceeds the provider limit.')
            return { bytes: await verifiedFile(read, ref, conversionSignal), version }
          },
        },
      }, conversion)
      conversion.throwIfAborted()
      if (pdf.length > MAX_ARTIFACT_PDF_PREVIEW_BYTES) return refused(413)
      return { bytes: new Uint8Array(pdf), contentType: 'application/pdf', name: 'preview.pdf' }
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (deadline.aborted) return refused(504)
      if (error instanceof OfficeKitError) {
        switch (error.code) {
          case 'input-too-large':
          case 'output-too-large':
            return refused(413)
          case 'invalid-document':
          case 'unsupported-format':
            return refused(422)
          case 'timeout':
            return refused(504)
          default:
            break
        }
      }
      return refused(503)
    }
  }, lifetime)
}

/**
 * Register Office preview while the shared provider service is mounted.
 * @param ctx - fiber with OfficeKit, Connection, and attachments.
 * @param resolve - resolves the exact publication by receipt.
 * @param timeoutMs - maximum queue and conversion time for this route.
 */
export function registerArtifactOfficePreview(ctx: Context, resolve: FindPublished, timeoutMs: number): void {
  registerArtifactRoute(ctx, ARTIFACT_OFFICE_PREVIEW_PATH, lifetime => artifactOfficePreview(
    resolve, (ref, signal) => ctx.attachments.readFileStream(ref, signal),
    (request, signal) => ctx.officeKit.convert(request, signal),
    timeoutMs, lifetime,
  ))
}
