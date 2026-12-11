/** Read the precise file version the Host listed for download or preview. */
import type { ArtifactListItem, ArtifactReceipt } from '@deepseek-ai/dsh-client-ui-artifacts/types'
import {
  ARTIFACT_DOWNLOAD_PATH, ARTIFACT_OFFICE_PREVIEW_PATH, MAX_ARTIFACT_PDF_PREVIEW_BYTES, artifactOfficeExtension,
} from '../types.ts'

const MAX_TEXT_PREVIEW_BYTES = 1024 * 1024
const TEXT_FORMAT = /\.(?:txt|md|csv|tsv|log|json)$/iu
const MAX_IMAGE_PREVIEW_BYTES = 16 * 1024 * 1024
const IMAGE_TYPES: Readonly<Record<string, `image/${string}` | undefined>> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
}

/** Browser previews that can display the sealed file or its derived copy. */
export type ArtifactPreviewKind = 'text' | 'pdf' | `image/${string}`

/**
 * Resolve the receipt relative to the authenticated instance Web mount.
 * @param receipt - the exact publication recorded by the Host.
 * @returns the same-origin download URL with this receipt's coordinates.
 */
export function artifactDownloadUrl(receipt: ArtifactReceipt): URL {
  return artifactFileUrl(ARTIFACT_DOWNLOAD_PATH, receipt)
}

function artifactFileUrl(path: string, receipt: ArtifactReceipt): URL {
  const url = new URL(path.slice(1), document.baseURI)
  if (url.origin !== window.location.origin) throw new Error('Published file route must be same-origin')
  url.search = new URLSearchParams({
    sessionId: receipt.sessionId,
    eventSeq: String(receipt.eventSeq),
    fileIndex: String(receipt.fileIndex),
  }).toString()
  return url
}

/**
 * Fetch the verified attachment bytes through the current employee session.
 * @param item - the registered version to read.
 * @param signal - cancels this read when its panel closes.
 * @returns the exact published file as a browser Blob.
 */
export async function readPublishedFile(item: Pick<ArtifactListItem, 'receipt' | 'bytes'>, signal: AbortSignal): Promise<Blob> {
  const response = await fetchArtifact(artifactDownloadUrl(item.receipt), signal)
  if (!response.ok || response.headers.get('content-length') !== String(item.bytes)) {
    throw new Error('Published file is unavailable')
  }
  const file = await response.blob()
  if (file.size !== item.bytes) throw new Error('Published file is incomplete')
  return file
}

function fetchArtifact(url: URL, signal: AbortSignal): Promise<Response> {
  return fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal })
}

/**
 * Load a sealed file's bounded preview, with Office converted to PDF by the Host.
 * @param item - the file version requested by the owner.
 * @param signal - cancels reading and conversion when this preview closes.
 * @returns original bytes, or the server's derived Office PDF.
 */
export async function readArtifactPreview(item: ArtifactListItem, signal: AbortSignal): Promise<Blob> {
  if (artifactOfficeExtension(item.name) === undefined) return readPublishedFile(item, signal)
  const response = await fetchArtifact(artifactFileUrl(ARTIFACT_OFFICE_PREVIEW_PATH, item.receipt), signal)
  const size = Number(response.headers.get('content-length'))
  if (!response.ok || response.headers.get('content-type') !== 'application/pdf'
    || !Number.isSafeInteger(size) || size <= 0 || size > MAX_ARTIFACT_PDF_PREVIEW_BYTES) {
    throw new Error('Published PDF preview is unavailable')
  }
  const file = await response.blob()
  if (file.size !== size) throw new Error('Published PDF preview is incomplete')
  return file
}

/**
 * Select the bounded inline preview supported for a published file.
 * @param item - sealed file metadata from the catalogue.
 * @returns the preview to open, or undefined when the artifact can only be downloaded.
 */
export function artifactPreviewKind(item: ArtifactListItem): ArtifactPreviewKind | undefined {
  if (item.bytes <= MAX_TEXT_PREVIEW_BYTES && TEXT_FORMAT.test(item.name)) return 'text'
  if (item.bytes > 0 && item.bytes <= MAX_ARTIFACT_PDF_PREVIEW_BYTES
    && (/\.pdf$/iu.test(item.name) || artifactOfficeExtension(item.name) !== undefined)) return 'pdf'
  if (item.bytes > 0 && item.bytes <= MAX_IMAGE_PREVIEW_BYTES) {
    return IMAGE_TYPES[item.name.slice(item.name.lastIndexOf('.')).toLowerCase()]
  }
}
