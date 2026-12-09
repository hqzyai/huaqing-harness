/** Employee Runtime Host endpoint for the owner-only published file catalogue. */
import z from '@deepseek-ai/schemastery'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { ArtifactCatalogue } from './catalogue.ts'
import { registerArtifactOfficePreview } from './office-preview.ts'
import { registerArtifactDownload } from './download.ts'
import type { ArtifactListPage, ArtifactListRequest, ArtifactReceipt } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Owner-scoped catalogue of published files. */
    artifacts: Artifacts
  }
}

/** Resolved limits for published file operations. */
export interface Config {
  /** Deadline for an Office preview including provider queue waiting time. */
  readonly officePreviewTimeoutMs: number
}

/** Defaults for the employee Runtime's artifact catalogue. */
const Config: z<Partial<Config>, Config> = z.object({
  officePreviewTimeoutMs: z.natural().min(1).max(2_147_483_647).default(10_000),
})

/** List the published files in one employee's dedicated AgentOS Runtime. */
export class Artifacts extends TypertRemoteService {
  static Config = Config
  static inject = ['remoteAccess', 'sessionPersistence', 'sessions', 'connection', 'attachments']

  private readonly catalogue: ArtifactCatalogue

  /**
   * @param ctx - Host context with the employee Runtime's isolated Session storage.
   * @param config - resolved deadline for the Office preview route.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'artifacts')
    this.catalogue = new ArtifactCatalogue(ctx)
    const resolve = (receipt: ArtifactReceipt, signal: AbortSignal) => this.catalogue.resolve(receipt, signal)
    registerArtifactDownload(ctx, resolve)
    ctx.inject(['officeKit'], (scope) => {
      registerArtifactOfficePreview(scope, resolve, config.officePreviewTimeoutMs)
    })
  }

  /**
   * List publication receipts in the authenticated owner Runtime.
   * @param request - page size and exclusive cursor.
   * @param signal - caller cancellation for the page read.
   * @returns sealed file metadata and the cursor for any remaining results.
   */
  @Remote
  async list(request: ArtifactListRequest, signal: AbortSignal): Promise<ArtifactListPage> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('artifacts/owner-required', 'The owner of this Runtime can list its published files.', {})
    }
    return this.listPublished(request, signal, id => this.ctx.remoteAccess.allows({ kind: 'session', id }))
  }

  /**
   * Read a bounded catalogue page for a Host operation that already authenticated its caller.
   * @param request - page size and optional exclusive cursor.
   * @param signal - caller cancellation for the page read.
   * @param allows - caller's access to the Session behind each publication.
   * @param publishedBefore - exclusive upper time bound when no catalogue cursor is supplied.
   * @returns sealed file metadata with the next catalogue cursor.
   */
  listPublished(
    request: ArtifactListRequest, signal: AbortSignal, allows: (id: SessionId) => boolean, publishedBefore?: number,
  ): Promise<ArtifactListPage> {
    return this.catalogue.page(request, signal, allows, publishedBefore)
  }

  /**
   * Evaluate an aggregate over all retained publications for an authorized Host operation.
   * @param signal - cancellation for the catalogue read.
   * @param allows - caller's access to the publishing Session.
   * @param evaluate - consumes the current receipts synchronously without retaining the iterable.
   * @returns the aggregate for the accessible receipts.
   */
  withPublicationReceipts<T>(
    signal: AbortSignal, allows: (id: SessionId) => boolean, evaluate: (receipts: Iterable<ArtifactReceipt>) => T,
  ): Promise<T> {
    return this.catalogue.withPublicationReceipts(signal, allows, evaluate)
  }

  /**
   * Capture publication sequence positions for an already-authorized Host operation.
   * @param signal - cancellation for the catalogue read.
   * @param allows - caller's access to the publishing Session.
   * @returns the highest retained publication sequence in each accessible Session.
   */
  publicationWatermarks(signal: AbortSignal, allows: (id: SessionId) => boolean): Promise<ReadonlyMap<SessionId, SessionSeq>> {
    return this.catalogue.publicationWatermarks(signal, allows)
  }

  /**
   * Look up an exact sealed file version for an already-authorized Runtime owner.
   * @param receipt - scoped Session event and file index claimed by the caller.
   * @param signal - caller cancellation for the lookup.
   * @returns Host-only file reference, or undefined if no publication matches.
   */
  resolve(receipt: ArtifactReceipt, signal: AbortSignal): Promise<FileAttachmentRef | undefined> {
    return this.catalogue.resolve(receipt, signal)
  }
}

/** Plugin entry. */
export default Artifacts
