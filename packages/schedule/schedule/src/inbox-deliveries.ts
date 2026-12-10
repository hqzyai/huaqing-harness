/** Host queries over acknowledged deliveries retained with their Schedule tasks. */
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ScheduleTask } from './storage.ts'
import type { ScheduleDeliveryReceipt, ScheduleId, ScheduleRefusalRecord } from './types.ts'

/** One retained delivery's sort position. */
export interface ScheduleInboxCursor {
  readonly occurredAt: number
  readonly sessionId: SessionId
  readonly messageId: MessageId
}

/** Bounded page in newest-first order. */
export interface ScheduleInboxRequest {
  readonly limit: number
  readonly before?: ScheduleInboxCursor
  /** Inclusive upper time bound when continuing immediately after another source. */
  readonly through?: number
}

/** Metadata shared by all tasks delivered in one Session inbox message. */
export interface ScheduleInboxDelivery extends ScheduleInboxCursor {
  readonly trigger?: ScheduleDeliveryReceipt['trigger']
}

function compare(left: ScheduleInboxCursor, right: ScheduleInboxCursor): number {
  const time = right.occurredAt - left.occurredAt
  if (time !== 0) return time
  if (left.sessionId !== right.sessionId) return left.sessionId < right.sessionId ? -1 : 1
  if (left.messageId !== right.messageId) return left.messageId < right.messageId ? -1 : 1
  return 0
}

/**
 * Keep only the requested window while checking the retained task histories.
 * @param tasks - one current view of durable Schedule tasks.
 * @param request - validated page size and optional exclusive position or upper time bound.
 * @param allows - caller's access to each delivery destination.
 * @returns up to the requested number of distinct delivery messages.
 */
export function listInboxDeliveries(
  tasks: Iterable<readonly [string, ScheduleTask]>, request: ScheduleInboxRequest, allows: (id: SessionId) => boolean,
): readonly ScheduleInboxDelivery[] {
  const { limit, before, through } = request
  const page: ScheduleInboxDelivery[] = []
  for (const [, task] of tasks) {
    for (const receipt of task.deliveryHistory.records) {
      const occurredAt = Date.parse(receipt.deliveredAt)
      if ((through !== undefined && occurredAt > through) || !allows(receipt.targetSessionId)) continue
      const row = {
        occurredAt, sessionId: receipt.targetSessionId, messageId: receipt.messageId,
        ...(receipt.trigger === undefined ? {} : { trigger: receipt.trigger }),
      }
      if (before !== undefined && compare(row, before) <= 0) continue
      const last = page.at(-1)
      if (page.length === limit && last !== undefined && compare(row, last) >= 0) continue
      let low = 0
      let high = page.length
      while (low < high) {
        const middle = (low + high) >>> 1
        const candidate = page[middle]
        if (candidate !== undefined && compare(candidate, row) < 0) low = middle + 1
        else high = middle
      }
      const existing = page[low]
      if (existing !== undefined && compare(existing, row) === 0) continue
      page.splice(low, 0, row)
      if (page.length > limit) page.pop()
    }
  }
  return page
}

/** Retained, confirmed pre-enqueue failure and the task the owner can inspect. */
export interface ScheduleInboxRefusal {
  /** Task whose existing destination Session was missing. */
  readonly taskId: ScheduleId
  /** Current task name for the owner to recognize. */
  readonly title: string
  /** Stored run identity, time, and trigger without the missing Session id. */
  readonly refusal: ScheduleRefusalRecord
}

/**
 * Project each retained refusal from a current snapshot without activating a Session.
 * @param tasks - task values from the same owner Runtime.
 * @returns retained failures with their owning task names.
 */
export function* iterateInboxRefusals(tasks: Iterable<readonly [ScheduleId, ScheduleTask]>): Iterable<ScheduleInboxRefusal> {
  for (const [taskId, task] of tasks) {
    for (const { afterMessageId: _anchor, ...refusal } of task.refusalHistory?.records ?? []) {
      yield { taskId, title: task.record.title, refusal }
    }
  }
}
