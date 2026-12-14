/** Authenticated raw-byte route owned by the file-upload service. */
export const FILE_UPLOAD_PATH = '/api/session/uploadFileBinary'

/**
 * Browser-relative form of {@link FILE_UPLOAD_PATH}; see
 * .agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md.
 */
export const FILE_UPLOAD_ROUTE = FILE_UPLOAD_PATH.slice(1)

/** Protocol part size for resumable generic files, in bytes. */
export const CHUNK_BYTES = 8 * 1024 * 1024

/** Owner-authenticated resumable upload route. */
export const CHUNK_UPLOAD_PATH = '/api/session/uploadFileChunks'

/** Document-relative path for instance-prefixed deployments. */
export const CHUNK_UPLOAD_ROUTE = CHUNK_UPLOAD_PATH.slice(1)
