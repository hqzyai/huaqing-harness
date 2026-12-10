/** Browser-safe vocabulary for the employee Runtime's sealed file catalogue. */
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'

/** The owner-only Fetch route serving one sealed artifact. */
export const ARTIFACT_DOWNLOAD_PATH = '/api/artifacts.download'

/** Owner-only conversion of an exact Office publication to preview PDF. */
export const ARTIFACT_OFFICE_PREVIEW_PATH = '/api/artifacts.officePreview'

/** Complete binary preview memory limit shared by the Host and browser. */
export const MAX_ARTIFACT_PDF_PREVIEW_BYTES = 16 * 1024 * 1024

const OFFICE_EXTENSIONS = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'] as const

/**
 * Identify the Office format from its sealed display filename.
 * @param name - sanitized name recorded at publication.
 * @returns the supported Office format, or undefined.
 */
export function artifactOfficeExtension(name: string): typeof OFFICE_EXTENSIONS[number] | undefined {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return
  const suffix = name.slice(dot + 1).toLowerCase()
  return OFFICE_EXTENSIONS.find(extension => extension === suffix)
}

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
  /** Current source Session title when requested and available. */
  readonly sourceTitle?: string
  /** Number of bytes in the published file. */
  readonly bytes: number
  /** Publication time in Unix milliseconds. */
  readonly publishedAt: number
}

/** Filter values for file families inferred from the published filename. */
export const artifactKinds = ['document', 'spreadsheet', 'presentation', 'image', 'other'] as const

/** File family inferred from the published filename. */
export type ArtifactKind = typeof artifactKinds[number]

/** The Host and browser limit a publication search to 128 UTF-16 code units. */
export const MAX_ARTIFACT_SEARCH_LENGTH = 128

/** Filters shared across all pages of a published-file browse. */
export interface ArtifactFilters {
  /** Match files in this filename family. */
  readonly kind?: ArtifactKind
  /** Include publications at or after this Unix millisecond time. */
  readonly publishedSince?: number
  /** Case-insensitive substring of a file name or its source Session title. */
  readonly query?: string
}

/** Request a bounded page of the current Runtime's catalogue. */
export interface ArtifactListRequest extends ArtifactFilters {
  /** Include current titles for authorized Sessions on the returned page. */
  readonly includeSourceTitles?: boolean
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
