/** Retained automated notifications respect the merged Inbox time cut and resource permissions. */
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { expect, it } from 'vitest'
import { ScheduleId, createAfterScheduleRecord } from '../src/index.ts'
import { listInboxDeliveries } from '../src/inbox-deliveries.ts'
import type { ScheduleDeliveryReceipt } from '../src/types.ts'
import { boundTask } from './harness.ts'

it('omits deliveries after the inclusive cut and from Sessions the caller cannot read', () => {
  const allowed = brandString<SessionId>('allowed-session')
  const denied = brandString<SessionId>('denied-session')
  const cutoff = '2026-11-12T10:00:00.000Z'
  const recent = '2026-11-12T10:00:01.000Z'
  const records: readonly ScheduleDeliveryReceipt[] = [
    { messageId: brandString<MessageId>('cutoff'), targetSessionId: allowed, scheduledAt: cutoff, deliveredAt: cutoff },
    { messageId: brandString<MessageId>('newer'), targetSessionId: allowed, scheduledAt: cutoff, deliveredAt: recent },
    { messageId: brandString<MessageId>('denied'), targetSessionId: denied, scheduledAt: cutoff, deliveredAt: cutoff },
  ]
  const tasks = records.map((receipt) => {
    const id = ScheduleId(receipt.messageId)
    return [id, boundTask(receipt.targetSessionId, createAfterScheduleRecord(id, 'Title', 1, 0, 'Input'), {
      status: 'ended', lastDelivery: receipt,
      deliveryHistory: { records: [receipt], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
    })] as const
  })
  expect(listInboxDeliveries(tasks, { limit: 10, through: Date.parse(cutoff) }, id => id === allowed)).toEqual([
    { occurredAt: Date.parse(cutoff), sessionId: allowed, messageId: 'cutoff' },
  ])
})
