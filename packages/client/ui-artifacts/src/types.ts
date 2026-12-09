/** Browser-safe vocabulary for the employee Runtime's sealed file catalogue. */
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'

/** The owner-only Fetch route serving one sealed artifact. */
export const ARTIFACT_DOWNLOAD_PATH = '/api/artifacts.download'

/** Position of one file in a durable presentation event. */
export interface ArtifactReceipt {
  /** Session that published the file. */
  readonly sessionId: SessionId
  /** Sequence of the presentation event in that Session. */
  readonly eventSeq: SessionSeq
  /** Zero-based position in the presentation's file list. */
  readonly fileIndex: number
}

/** Sort position of one completed catalogue row. */
export interface ArtifactListCursor extends ArtifactReceipt {
  /** Publication time in Unix milliseconds. */
  readonly publishedAt: number
}

/** One immutable, explicitly published file visible to the Runtime owner. */
export interface ArtifactListItem {
  /** Versioned event reference used for navigation and file retrieval. */
  readonly receipt: ArtifactReceipt
  /** Sanitized display filename. */
  readonly name: string
  /** Number of bytes in the published file. */
  readonly bytes: number
  /** Publication time in Unix milliseconds. */
  readonly publishedAt: number
}

/** Request a bounded page of the current Runtime's catalogue. */
export interface ArtifactListRequest {
  /** Number of results to return, from 1 to 100. Defaults to 50. */
  readonly limit?: number
  /** Exclusive position of the last row from the preceding page. */
  readonly before?: ArtifactListCursor
}

/** A newest-first page of an employee Runtime's published files. */
export interface ArtifactListPage {
  /** Matching rows, newest first. */
  readonly items: readonly ArtifactListItem[]
  /** Position for the next page, present only when more rows are available. */
  readonly nextBefore?: ArtifactListCursor
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'artifacts/owner-required': Record<string, never>
    'artifacts/unavailable': Record<string, never>
  }
}
