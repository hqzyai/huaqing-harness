/** Durable read flags keyed by the authoritative publication or delivery identity. */
import { createHash } from 'node:crypto'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod/v4'
import type { EmployeeInboxMessageId } from './types.ts'

/** The one owner's read flags for this employee Runtime. */
export const employeeInboxDomain = defineDomain({
  name: 'employee_inbox',
  version: 1,
  layout: 'per-record',
  tables: {
    read_marks: { valueSchema: z.object({ readAt: z.number().int().min(0) }).strict() },
  },
})

/**
 * Encode a publication or delivery identity without mixing the two sources.
 * @param id - validated message identity in this Runtime.
 * @returns key for the owner's read mark.
 */
export function inboxReadKey(id: EmployeeInboxMessageId): string {
  const coordinate = id.kind === 'artifact'
    ? JSON.stringify([id.kind, id.sessionId, id.eventSeq, id.fileIndex])
    : JSON.stringify([id.kind, id.sessionId, id.messageId])
  return createHash('sha256').update(coordinate).digest('hex')
}
