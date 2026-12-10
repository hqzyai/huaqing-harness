/** Saved delivery retention and identity-based pagination without Session reads. */
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { ScheduleTask } from './storage.ts'
import type {
  DeliveryRetentionBounds, ScheduleDeliveryHistoryRequest, ScheduleDeliveryHistoryResult, ScheduleDeliveryReceipt,
  ScheduleRefusalRecord, ScheduleRunCursor, ScheduleRunHistoryRequest, ScheduleRunHistoryResult,
} from './types.ts'

/** Milliseconds in one day, the unit the retention window is stated in. */
const DAY_MS = 86_400_000

/**
 * Prepare one real inbox acknowledgment for the same task write as its status and target.
 * Prunes to the configured window and record cap here, on the only write path, so a task record does not grow
 * with every acknowledgment.
 * @param task - Task supplying the stored instruction snapshot and retained history.
 * @param receipt - Acknowledgment obtained after successful Session flush.
 * @param bounds - Configured retention window and record cap for the appended history.
 * @returns Receipt and retained history; the caller publishes them only after task persistence.
 */
export function appendDelivery(
  task: ScheduleTask,
  receipt: ScheduleDeliveryReceipt,
  bounds: DeliveryRetentionBounds,
): Required<Pick<ScheduleTask, 'lastDelivery' | 'deliveryHistory'>> & Pick<ScheduleTask, 'refusalHistory'> {
  const history = task.deliveryHistory
  const appended = [...history.records, { ...receipt, prompt: task.record.prompt }]
  const floor = Date.parse(receipt.deliveredAt) - bounds.days * DAY_MS
  const retained = appended
    .filter(record => Date.parse(record.deliveredAt) >= floor)
    .slice(-bounds.records)
  return {
    lastDelivery: receipt,
    deliveryHistory: {
      records: retained,
      earlierRecordsUnavailable: history.earlierRecordsUnavailable || retained.length !== appended.length,
      earlierRecordsPruned: history.earlierRecordsPruned || retained.length !== appended.length,
    },
    ...(task.refusalHistory !== undefined && retained.length !== appended.length
      ? { refusalHistory: retainRefusalOrder(task.refusalHistory, appended, retained) } : {}),
  }
}

function retainRefusalOrder(
  refusals: NonNullable<ScheduleTask['refusalHistory']>,
  appended: ScheduleTask['deliveryHistory']['records'],
  retained: ScheduleTask['deliveryHistory']['records'],
): NonNullable<ScheduleTask['refusalHistory']> {
  const kept = new Set(retained.map(receipt => receipt.messageId))
  const previous = new Map<MessageId, MessageId | undefined>()
  let anchor: MessageId | undefined
  for (const { messageId } of appended) {
    if (kept.has(messageId)) anchor = messageId
    previous.set(messageId, anchor)
  }
  return {
    ...refusals,
    records: refusals.records.map(({ afterMessageId, ...refusal }) => {
      const replacement = afterMessageId === undefined ? undefined : previous.get(afterMessageId)
      return { ...refusal, ...(replacement === undefined ? {} : { afterMessageId: replacement }) }
    }),
  }
}

/**
 * Read one newest-first page in append order, independent of wall-clock ordering.
 * @param task - Task already selected by the caller.
 * @param request - Validated explicit page size and optional exclusive message cursor.
 * @param retention - Current configured limits shared with the delivery writer.
 * @returns Copied delivery records or a cursor-not-found result.
 */
export function deliveryHistoryPage(
  task: ScheduleTask, request: ScheduleDeliveryHistoryRequest, retention: DeliveryRetentionBounds,
): ScheduleDeliveryHistoryResult {
  const history = task.deliveryHistory
  const end = request.before === undefined
    ? history.records.length
    : history.records.findIndex(record => record.messageId === request.before)
  if (end === -1) return { id: request.id, code: 'delivery_cursor_not_found' }
  const start = Math.max(0, end - request.limit)
  const records = history.records.slice(start, end).reverse().map(({ prompt, ...receipt }) => ({
    ...receipt, ...(prompt === undefined ? {} : { prompt }),
  }))
  const oldest = records.at(-1)
  return {
    id: request.id, records, earlierRecordsUnavailable: history.earlierRecordsUnavailable,
    earlierRecordsPruned: history.earlierRecordsPruned, retention: { ...retention },
    ...(oldest !== undefined && start > 0 ? { nextBefore: oldest.messageId } : {}),
  }
}

/**
 * Retain a confirmed rejection independently of the task's successful inbox receipts.
 * @param task - Current task value.
 * @param refusal - Rejection before enqueue.
 * @param bounds - Retention limits for this task.
 * @returns Rejection history and its truncation flag, for the caller's task commit.
 */
export function appendRefusal(
  task: ScheduleTask, refusal: ScheduleRefusalRecord, bounds: DeliveryRetentionBounds,
): NonNullable<ScheduleTask['refusalHistory']> {
  const afterMessageId = task.lastDelivery?.messageId
  const appended = [...(task.refusalHistory?.records ?? []), {
    ...refusal, ...(afterMessageId === undefined ? {} : { afterMessageId }),
  }]
  const floor = Date.parse(refusal.attemptedAt) - bounds.days * DAY_MS
  const records = appended.filter(item => Date.parse(item.attemptedAt) >= floor).slice(-bounds.records)
  return { records, earlierRecordsPruned: task.refusalHistory?.earlierRecordsPruned === true || records.length < appended.length }
}

/**
 * Page saved runs in append order even when timestamps tie or the wall clock moves backward.
 * @param task - Selected task and its retained deliveries and rejections.
 * @param request - Page size and exclusive cursor.
 * @param retention - Limits displayed with the page.
 * @returns A run page or a cursor lookup miss.
 */
export function runHistoryPage(
  task: ScheduleTask, request: ScheduleRunHistoryRequest, retention: DeliveryRetentionBounds,
): ScheduleRunHistoryResult {
  const history = task.deliveryHistory
  const earlier: ScheduleRefusalRecord[] = []
  const after = new Map<MessageId, ScheduleRefusalRecord[]>()
  for (const { afterMessageId, ...refusal } of task.refusalHistory?.records ?? []) {
    if (afterMessageId === undefined) {
      earlier.push(refusal)
      continue
    }
    const group = after.get(afterMessageId) ?? []
    group.push(refusal)
    after.set(afterMessageId, group)
  }
  const runs = [...earlier, ...history.records.flatMap(receipt => [receipt, ...(after.get(receipt.messageId) ?? [])])]
  const cursor = (record: (typeof runs)[number]): ScheduleRunCursor =>
    brandString<ScheduleRunCursor>('kind' in record ? 'refusal:' + record.id : 'delivery:' + record.messageId)
  const end = request.before === undefined ? runs.length : runs.findIndex(record => cursor(record) === request.before)
  if (end === -1) return { id: request.id, code: 'delivery_cursor_not_found' }
  const start = Math.max(0, end - request.limit)
  const oldest = runs[start]
  return {
    id: request.id,
    records: runs.slice(start, end).reverse(),
    earlierRecordsUnavailable: history.earlierRecordsUnavailable,
    earlierRecordsPruned: history.earlierRecordsPruned || task.refusalHistory?.earlierRecordsPruned === true,
    retention: { ...retention },
    ...(oldest !== undefined && start > 0 ? { nextBefore: cursor(oldest) } : {}),
  }
}
