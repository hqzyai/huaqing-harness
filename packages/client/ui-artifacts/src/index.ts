/** Employee Runtime Host endpoint for the owner-only published file catalogue. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { ArtifactCatalogue } from './catalogue.ts'
import { registerArtifactDownload } from './download.ts'
import type { ArtifactListPage, ArtifactListRequest, ArtifactReceipt } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Owner-scoped catalogue of published files. */
    artifacts: Artifacts
  }
}

/** List the published files in one employee's dedicated AgentOS Runtime. */
export class Artifacts extends TypertRemoteService {
  static inject = ['remoteAccess', 'sessionPersistence', 'sessions', 'connection', 'attachments']

  private readonly catalogue: ArtifactCatalogue

  /** @param ctx - Host context with the employee Runtime's isolated Session storage. */
  constructor(ctx: Context) {
    super(ctx, 'artifacts')
    this.catalogue = new ArtifactCatalogue(ctx)
    registerArtifactDownload(ctx, (receipt, signal) => this.catalogue.resolve(receipt, signal))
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
    return this.catalogue.page(request, signal, id => this.ctx.remoteAccess.allows({ kind: 'session', id }))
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
