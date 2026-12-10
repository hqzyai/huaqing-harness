/** Browser-safe types for the inbox of one employee Runtime. */
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { ScheduleId, ScheduleRefusalId, ScheduleRefusalRecord } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'

/** Position of an explicitly published file in a Session presentation. */
export interface EmployeeInboxArtifactId {
  readonly kind: 'artifact'
  readonly sessionId: SessionId
  readonly eventSeq: SessionSeq
  readonly fileIndex: number
}

/** One acknowledged delivery, including messages shared by multiple scheduled tasks. */
export interface EmployeeInboxScheduleId {
  readonly kind: 'schedule'
  readonly sessionId: SessionId
  readonly messageId: MessageId
}

/** One confirmed missing-target run in the owner Runtime. */
export interface EmployeeInboxRefusalId {
  /** Identifies a run that never entered a Session inbox. */
  readonly kind: 'schedule-refusal'
  /** Task that recorded the refusal. */
  readonly taskId: ScheduleId
  /** Stable identity of the failed attempt within that task. */
  readonly refusalId: ScheduleRefusalId
}

/** Identity of a retained source record in this Runtime. */
export type EmployeeInboxMessageId = EmployeeInboxArtifactId | EmployeeInboxScheduleId | EmployeeInboxRefusalId

interface EmployeeInboxTimedItem {
  /** Time of the persisted publication or delivery, in Unix milliseconds. */
  readonly occurredAt: number
  /** Time the owner marked the message read, in Unix milliseconds. */
  readonly readAt?: number
}

/** Explicit publication of one sealed file version. */
export interface EmployeeInboxArtifact extends EmployeeInboxTimedItem {
  readonly kind: 'artifact'
  readonly id: EmployeeInboxArtifactId
  readonly name: string
  readonly bytes: number
}

/** Acknowledgment of Session inbox delivery, independent of turn outcome. */
export interface EmployeeInboxSchedule extends EmployeeInboxTimedItem {
  readonly kind: 'schedule'
  readonly id: EmployeeInboxScheduleId
  /** Absent on older receipts that do not record their trigger. */
  readonly trigger?: 'scheduled' | 'manual' | 'source'
}

/** A Schedule attempt that the Host confirmed could not reach its target. */
export interface EmployeeInboxRefusal extends EmployeeInboxTimedItem {
  readonly kind: 'schedule-refusal'
  readonly id: EmployeeInboxRefusalId
  /** Task name for the employee inbox row. */
  readonly title: string
  /** Stored trigger for the refused attempt. */
  readonly trigger: ScheduleRefusalRecord['trigger']
}

/** A message projected from a retained publication or Schedule run. */
export type EmployeeInboxItem = EmployeeInboxArtifact | EmployeeInboxSchedule | EmployeeInboxRefusal

/** Exclusive sort position returned with an inbox page. */
export interface EmployeeInboxCursor {
  readonly id: EmployeeInboxMessageId
  readonly occurredAt: number
}

/** A bounded inbox request with an optional cursor from the previous page. */
export interface EmployeeInboxListRequest {
  /** Page size, from 1 to 100. */
  readonly limit: number
  readonly before?: EmployeeInboxCursor
}

/** Messages in newest-first order and the cursor for any older rows. */
export interface EmployeeInboxPage {
  readonly items: readonly EmployeeInboxItem[]
  readonly nextBefore?: EmployeeInboxCursor
}

/** Durable acknowledgment of one message's read status. */
export interface EmployeeInboxReadReceipt {
  readonly readAt: number
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'employee-inbox/owner-required': Record<string, never>
    'employee-inbox/not-found': Record<string, never>
    'employee-inbox/unavailable': Record<string, never>
  }
}
