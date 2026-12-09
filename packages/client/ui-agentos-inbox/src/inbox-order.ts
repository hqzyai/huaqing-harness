/** Ordering of retained notifications within an employee Runtime. */
import type { EmployeeInboxItem } from './types.ts'

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * Compare two notifications in newest-first order, with stable source coordinates breaking ties.
 * @param left - one retained notification.
 * @param right - another retained notification.
 * @returns a signed comparator result for the merged page.
 */
export function compareInboxItems(left: EmployeeInboxItem, right: EmployeeInboxItem): number {
  const time = right.occurredAt - left.occurredAt
  if (time !== 0) return time
  if (left.kind === 'artifact' && right.kind === 'artifact') {
    return compareText(left.id.sessionId, right.id.sessionId)
      || right.id.eventSeq - left.id.eventSeq || left.id.fileIndex - right.id.fileIndex
  }
  if (left.kind === 'schedule' && right.kind === 'schedule') {
    return compareText(left.id.sessionId, right.id.sessionId) || compareText(left.id.messageId, right.id.messageId)
  }
  return left.kind === 'artifact' ? -1 : 1
}
