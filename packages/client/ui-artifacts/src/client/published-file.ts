/** Read the precise file version the Host listed for download or preview. */
import type { ArtifactListItem, ArtifactReceipt } from '@deepseek-ai/dsh-client-ui-artifacts/types'
import { ARTIFACT_DOWNLOAD_PATH } from '../types.ts'

const MAX_TEXT_PREVIEW_BYTES = 1024 * 1024
const TEXT_FORMAT = /\.(?:txt|md|csv|tsv|log|json)$/iu

/**
 * Resolve the receipt relative to the authenticated instance Web mount.
 * @param receipt - the exact publication recorded by the Host.
 * @returns the same-origin download URL with this receipt's coordinates.
 */
export function artifactDownloadUrl(receipt: ArtifactReceipt): URL {
  const url = new URL(ARTIFACT_DOWNLOAD_PATH.slice(1), document.baseURI)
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
export async function readPublishedFile(item: ArtifactListItem, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(artifactDownloadUrl(item.receipt), {
    credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal,
  })
  if (!response.ok || response.headers.get('content-length') !== String(item.bytes)) {
    throw new Error('Published file is unavailable')
  }
  const file = await response.blob()
  if (file.size !== item.bytes) throw new Error('Published file is incomplete')
  return file
}

/**
 * Decide whether the panel can render a bounded plain-text preview.
 * @param item - sealed file metadata from the catalogue.
 * @returns whether the name and size fit the text preview.
 */
export function canPreviewText(item: ArtifactListItem): boolean {
  return item.bytes <= MAX_TEXT_PREVIEW_BYTES && TEXT_FORMAT.test(item.name)
}
