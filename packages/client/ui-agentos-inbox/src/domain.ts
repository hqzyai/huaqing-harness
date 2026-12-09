/** Durable read flags keyed by the authoritative publication or delivery identity. */
import { createHash } from 'node:crypto'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod/v4'
import type { EmployeeInboxMessageId } from './types.ts'

const readTime = z.number().int().min(0)
const key = z.string().regex(/^[0-9a-f]{64}$/u)
const range = z.object({ through: z.number().int().min(0), readAt: readTime }).strict()
const bulk = z.object({
  publications: z.record(key, z.array(range)),
  deliveries: z.record(key, readTime),
}).strict()

/** Read coverage last committed for the owner's captured source positions. */
export type InboxBulkRead = z.infer<typeof bulk>

const initialBulk: InboxBulkRead = { publications: {}, deliveries: {} }

/** The one owner's read flags for this employee Runtime. */
export const employeeInboxDomain = defineDomain({
  name: 'employee_inbox',
  version: 1,
  layout: 'per-record',
  tables: {
    read_marks: { valueSchema: z.object({ readAt: readTime }).strict() },
  },
  global: { schema: bulk, initial: initialBulk },
})

function hash(coordinate: readonly (string | number)[]): string {
  return createHash('sha256').update(JSON.stringify(coordinate)).digest('hex')
}

/**
 * Encode a publication or delivery identity without mixing the two sources.
 * @param id - validated message identity in this Runtime.
 * @returns key for the owner's read mark.
 */
export function inboxReadKey(id: EmployeeInboxMessageId): string {
  return id.kind === 'artifact'
    ? hash([id.kind, id.sessionId, id.eventSeq, id.fileIndex])
    : hash([id.kind, id.sessionId, id.messageId])
}

/**
 * Read the first bulk acknowledgment covering a message.
 * @param saved - previously committed read coverage.
 * @param id - the retained publication or delivery identity.
 * @returns its read time if a committed capture covered it.
 */
export function bulkReadTime(saved: InboxBulkRead, id: EmployeeInboxMessageId): number | undefined {
  if (id.kind === 'schedule') return saved.deliveries[inboxReadKey(id)]
  return saved.publications[hash(['artifact-session', id.sessionId])]
    ?.find(({ through }) => id.eventSeq <= through)?.readAt
}

/**
 * Extend read coverage to the positions captured by one mark-all action.
 * @param previous - last committed coverage.
 * @param publicationCut - highest retained publication sequence per accessible Session.
 * @param deliveryCut - retained Schedule message identities.
 * @param readAt - acknowledgment time assigned to new positions.
 * @returns a single value to commit atomically with both sources.
 */
export function extendBulkRead(
  previous: InboxBulkRead,
  publicationCut: ReadonlyMap<SessionId, SessionSeq>,
  deliveryCut: readonly { readonly sessionId: SessionId; readonly messageId: MessageId }[],
  readAt: number,
): InboxBulkRead {
  const publications = { ...previous.publications }
  for (const [id, through] of publicationCut) {
    const session = hash(['artifact-session', id])
    const ranges = publications[session] ?? []
    const last = ranges.at(-1)
    if (last === undefined || through > last.through) publications[session] = [...ranges, { through, readAt }]
  }
  const deliveries: Record<string, number> = {}
  for (const { sessionId, messageId } of deliveryCut) {
    const id = inboxReadKey({ kind: 'schedule', sessionId, messageId })
    deliveries[id] = previous.deliveries[id] ?? readAt
  }
  return { publications, deliveries }
}
