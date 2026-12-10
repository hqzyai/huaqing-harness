/** Match a saved delivery to an entered step in the target Session's persisted history. */
import { ACCOUNT_QUOTA_EXCEEDED_CODE, CONTEXT_WINDOW_EXCEEDED_CODE, QUOTA_EXCEEDED_CODE } from '@deepseek-ai/dsh-llm'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionHandle } from '@deepseek-ai/dsh-session-persistence'
import type { ScheduleDeliveryFailureReason, ScheduleDeliveryOutcome } from './types.ts'

const PAGE_SIZE = 128

function deliveryFailureReason(code: string): ScheduleDeliveryFailureReason | undefined {
  switch (code) {
    case QUOTA_EXCEEDED_CODE:
    case ACCOUNT_QUOTA_EXCEEDED_CODE:
      return 'quota'
    case 'RATE_LIMIT':
      return 'rate-limit'
    case 'AUTH':
    case 'ACCOUNT_SIGN_IN_REQUIRED':
    case 'ACCOUNT_TOKEN_INVALID':
    case 'MISSING_CREDENTIAL':
    case 'INVALID_CREDENTIAL':
      return 'credentials'
    case 'UNKNOWN_MODEL':
    case 'MODEL_UNSUPPORTED':
      return 'model-unavailable'
    case CONTEXT_WINDOW_EXCEEDED_CODE:
      return 'context-window'
    default:
      return undefined
  }
}

/**
 * Read one saved delivery's outcome from the Session's owned log, without activating it.
 * A scheduler batch has one message and therefore one observed turn outcome.
 * @param handle - Read handle for the receipt's exact target Session.
 * @param messageId - Identity of the accepted scheduled inbox message.
 * @param signal - Cancels the history read.
 * @returns The matching stored turn's outcome, or unknown until one can be established.
 */
export async function readDeliveryOutcome(
  handle: SessionHandle, messageId: MessageId, signal: AbortSignal,
): Promise<ScheduleDeliveryOutcome> {
  let turn: number | undefined
  let inStep = false
  let entered = false
  for (let offset: number = handle.inheritedEventCount; ; offset += PAGE_SIZE) {
    signal.throwIfAborted()
    const { events } = await handle.read(offset, PAGE_SIZE, { signal })
    for (const event of events) {
      switch (event.type) {
        case 'turn/start':
          turn = event.data.turn
          inStep = false
          entered = false
          break
        case 'step/start':
          inStep = turn === event.data.turn
          break
        case 'step/end':
          inStep = false
          break
        case 'user/message':
          if (inStep && event.data.source.kind === 'schedule' && event.data.id === messageId) entered = true
          break
        case 'turn/end': {
          if (!entered || turn !== event.data.turn) {
            turn = undefined
            inStep = false
            break
          }
          switch (event.data.reason.kind) {
            case 'error': {
              const failureReason = deliveryFailureReason(event.data.reason.error.code)
              return { kind: 'turn', turn, outcome: 'error', ...(failureReason === undefined ? {} : { failureReason }) }
            }
            case 'completed':
            case 'aborted':
            case 'interrupted':
            case 'blocked':
            case 'max-tokens':
              return { kind: 'turn', turn, outcome: event.data.reason.kind }
            default:
              // The ending vocabulary is merge-extensible, and a fork closer cannot establish a run outcome.
              return { kind: 'unknown' }
          }
        }
        default:
          break
      }
    }
    if (events.length < PAGE_SIZE) return { kind: 'unknown' }
  }
}
