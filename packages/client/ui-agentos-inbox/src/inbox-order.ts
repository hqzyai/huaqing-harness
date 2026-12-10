/** Ordering of retained notifications within an employee Runtime. */
import type { EmployeeInboxCursor, EmployeeInboxMessageId } from './types.ts'

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * Return stable identity coordinates for list keys and persisted read marks.
 * @param id - source identity.
 * @returns coordinates including their source discriminator.
 */
export function inboxCoordinate(id: EmployeeInboxMessageId): readonly (string | number)[] {
  if (id.kind === 'artifact') return [id.kind, id.sessionId, id.eventSeq, id.fileIndex]
  if (id.kind === 'schedule') return [id.kind, id.sessionId, id.messageId]
  return [id.kind, id.taskId, id.refusalId]
}

const sourceOrder = { artifact: 0, schedule: 1, 'schedule-refusal': 2 } as const

/**
 * Compare two notifications in newest-first order, with stable source coordinates breaking ties.
 * @param left - one retained notification.
 * @param right - another retained notification.
 * @returns a signed comparator result for the merged page.
 */
export function compareInboxItems(left: EmployeeInboxCursor, right: EmployeeInboxCursor): number {
  const time = right.occurredAt - left.occurredAt
  if (time !== 0) return time
  const a = left.id
  const b = right.id
  if (a.kind === 'artifact' && b.kind === 'artifact') {
    return compareText(a.sessionId, b.sessionId) || b.eventSeq - a.eventSeq || a.fileIndex - b.fileIndex
  }
  if (a.kind === 'schedule' && b.kind === 'schedule') {
    return compareText(a.sessionId, b.sessionId) || compareText(a.messageId, b.messageId)
  }
  if (a.kind === 'schedule-refusal' && b.kind === 'schedule-refusal') {
    return compareText(a.taskId, b.taskId) || compareText(a.refusalId, b.refusalId)
  }
  return sourceOrder[a.kind] - sourceOrder[b.kind]
}
