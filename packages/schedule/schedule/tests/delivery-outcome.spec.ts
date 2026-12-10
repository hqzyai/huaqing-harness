/** An owner reads only the persisted turn associated with a saved Schedule receipt. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type MessageId } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, SessionSeq, type SessionEvent, type SessionId, type TurnEndReason } from '@deepseek-ai/dsh-session'
import { SessionFormatUnsupportedError, SessionPersistenceCorruptionError, SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import type { PeerId, Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { boundTask, seedTasks } from './harness.ts'
import ScheduleService, { createAfterScheduleRecord } from '../src/index.ts'
import type { ScheduleDeliveryRecord, ScheduleId, ScheduleRunCursor } from '../src/types.ts'

const TARGET = brandString<SessionId>('outcome-target')
const TASK = brandString<ScheduleId>('outcome-task')
const SECOND_TASK = brandString<ScheduleId>('outcome-batched')
const UNKNOWN = { kind: 'unknown' }
const contexts: Context[] = []
const roots: string[] = []

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'schedule-outcome-test-guest': { readonly kind: 'schedule-outcome-test-guest' }
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface TurnEndReasonMap {
    /** A plugin's close reason outside the known execution outcomes. */
    'schedule-test-closed': { readonly kind: 'schedule-test-closed' }
  }
}

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function mount(root: string, receipt?: ScheduleDeliveryRecord) {
  const ctx = new Context()
  contexts.push(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(JsonlSessionPersistence, { root: join(root, 'sessions'), compression: 'none' })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'schedule') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  if (receipt !== undefined) {
    await seedTasks(ctx.storageDomain, [TASK, SECOND_TASK].map(id => boundTask(TARGET,
      createAfterScheduleRecord(id, 'Title', 1, 0, 'Input'), {
        status: 'ended', lastDelivery: receipt,
        deliveryHistory: { records: [receipt], earlierRecordsPruned: false, earlierRecordsUnavailable: false },
      })))
  }
  await ctx.plugin(ScheduleService)
  return ctx
}

function caller(ctx: Context, principal: Principal = { kind: 'owner' }) {
  const signal = new AbortController().signal
  const invocation: RemoteInvocation = {
    request: { namespace: 'schedule', method: 'deliveryOutcome', args: {} },
    service: 'schedule',
    peer: { id: brandString<PeerId>('outcome-peer'), ctx, principal, signal, interactions: 'answer', dispose: async () => {} },
    signal,
    uplink: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true as const, value: undefined }) }) }),
  }
  return ctx.extend({ invocation }).schedule
}

async function fixture(
  reason: TurnEndReason | undefined, enterStep = true, source: 'schedule' | 'user' = 'schedule', priorTurns = 0,
) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-schedule-outcome-'))
  roots.push(root)
  const message = createUserMessage({ source: source === 'schedule' ? { kind: 'schedule' } : { kind: 'user' }, content: [{ type: 'text', text: 'Inspect report' }] })
  const receipt = {
    messageId: message.id, targetSessionId: TARGET,
    scheduledAt: '2026-09-16T00:00:00.000Z', deliveredAt: '2026-09-16T00:00:01.000Z',
  }
  const ctx = await mount(root, receipt)
  await using writer = await ctx.sessionPersistence.create({
    id: TARGET, version: SESSION_FORMAT_VERSION, createdAt: 0, isSeeded: false,
  })
  const events: SessionEvent[] = []
  for (let turn = 1; turn <= priorTurns; turn++) {
    const previous = createUserMessage({ source: { kind: 'schedule' }, content: [{ type: 'text', text: 'Earlier delivery' }] })
    const seq = events.length
    events.push(
      { type: 'turn/start', data: { turn }, seq: SessionSeq(seq), time: 0 },
      { type: 'step/start', data: { turn, step: 1 }, seq: SessionSeq(seq + 1), time: 0 },
      { type: 'user/message', data: previous, surfaceOp: 'append', seq: SessionSeq(seq + 2), time: 0 },
      { type: 'step/end', data: { turn, step: 1 }, seq: SessionSeq(seq + 3), time: 0 },
      { type: 'turn/end', data: { turn, reason: { kind: 'completed' } }, seq: SessionSeq(seq + 4), time: 0 },
    )
  }
  const turn = priorTurns + 1
  events.push({ type: 'turn/start', data: { turn }, seq: SessionSeq(events.length), time: 0 })
  if (enterStep) {
    events.push({ type: 'step/start', data: { turn, step: 1 }, seq: SessionSeq(events.length), time: 0 })
    events.push({ type: 'user/message', data: message, surfaceOp: 'append', seq: SessionSeq(events.length), time: 0 })
    events.push({ type: 'step/end', data: { turn, step: 1 }, seq: SessionSeq(events.length), time: 0 })
  }
  events.push({
    type: 'session/title', data: { title: 'Schedule results', messageSeqs: [], source: { kind: 'user' } },
    seq: SessionSeq(events.length), time: 0,
  })
  if (reason !== undefined) events.push({ type: 'turn/end', data: { turn, reason }, seq: SessionSeq(events.length), time: 0 })
  await writer.append(events)
  await writer.flush()
  return { root, ctx, messageId: message.id, signal: new AbortController().signal }
}

it.each<TurnEndReason>([
  { kind: 'completed' },
  { kind: 'error', error: { code: 'UNKNOWN', message: 'private failure detail' } },
  { kind: 'interrupted' },
  { kind: 'aborted', reason: { kind: 'legacy' } },
  { kind: 'blocked' },
  { kind: 'max-tokens' },
])('returns the persisted $kind outcome for every task sharing that message after restart', async (reason) => {
  const first = await fixture(reason)
  await first.ctx.fiber.dispose()
  const ctx = await mount(first.root)
  const owner = caller(ctx)
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  for (const id of [TASK, SECOND_TASK]) {
    await expect(owner.deliveryOutcome({ id, messageId: first.messageId }, first.signal))
      .resolves.toEqual({ kind: 'turn', turn: 1, outcome: reason.kind })
  }
  expect(open).toHaveBeenCalledTimes(2)
  expect(open).toHaveBeenCalledWith(TARGET, 'read', { signal: first.signal })
  expect(ctx.agents.get(TARGET)).toBeUndefined()
})

it.each([
  ['QUOTA', 'quota'],
  ['ACCOUNT_QUOTA', 'quota'],
  ['RATE_LIMIT', 'rate-limit'],
  ['AUTH', 'credentials'],
  ['ACCOUNT_SIGN_IN_REQUIRED', 'credentials'],
  ['ACCOUNT_TOKEN_INVALID', 'credentials'],
  ['MISSING_CREDENTIAL', 'credentials'],
  ['INVALID_CREDENTIAL', 'credentials'],
  ['UNKNOWN_MODEL', 'model-unavailable'],
  ['MODEL_UNSUPPORTED', 'model-unavailable'],
  ['CONTEXT_WINDOW_EXCEEDED', 'context-window'],
])('reports the safe reason for a saved %s termination without exposing the provider details', async (code, failureReason) => {
  const first = await fixture({ kind: 'error', error: { code, message: 'Private provider response detail' } })
  await first.ctx.fiber.dispose()
  const ctx = await mount(first.root)
  await expect(caller(ctx).deliveryOutcome({ id: TASK, messageId: first.messageId }, first.signal))
    .resolves.toEqual({ kind: 'turn', turn: 1, outcome: 'error', failureReason })
})

it.each([
  { reason: { kind: 'blocked' }, enterStep: false, source: 'schedule' },
  { reason: undefined, enterStep: true, source: 'schedule' },
  { reason: { kind: 'completed' }, enterStep: true, source: 'user' },
  { reason: { kind: 'schedule-test-closed' }, enterStep: true, source: 'schedule' },
] as const)('keeps the outcome unknown when the log cannot establish a recognized outcome', async ({ reason, enterStep, source }) => {
  const { ctx, messageId, signal } = await fixture(reason, enterStep, source)
  await expect(caller(ctx).deliveryOutcome({ id: TASK, messageId }, signal)).resolves.toEqual(UNKNOWN)
})

it('rejects unsigned or guest calls and never reads a Session when the receipt does not belong to the task', async () => {
  const { ctx, messageId, signal } = await fixture({ kind: 'completed' })
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  for (const untrusted of [ctx.schedule, caller(ctx, { kind: 'schedule-outcome-test-guest' })]) {
    await expect(untrusted.deliveryOutcome({ id: TASK, messageId }, signal))
      .rejects.toMatchObject({ code: 'schedule/owner-required' })
  }
  const owner = caller(ctx)
  await expect(owner.deliveryOutcome({ id: brandString<ScheduleId>('foreign-task'), messageId }, signal)).resolves.toEqual(UNKNOWN)
  await expect(owner.deliveryOutcome({ id: TASK, messageId: brandString<MessageId>('foreign-message') }, signal)).resolves.toEqual(UNKNOWN)
  expect(open).not.toHaveBeenCalled()
})

it('matches a scheduled message and its saved turn end across read pages', async () => {
  const { ctx, messageId, signal } = await fixture({ kind: 'completed' }, true, 'schedule', 25)
  await expect(caller(ctx).deliveryOutcome({ id: TASK, messageId }, signal))
    .resolves.toEqual({ kind: 'turn', turn: 26, outcome: 'completed' })
})

it('distinguishes unavailable logs from a corrupt log and honors cancellation before reading', async () => {
  const { ctx, messageId, signal } = await fixture({ kind: 'completed' })
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
    .mockRejectedValueOnce(new SessionPersistenceNotFoundError(TARGET))
    .mockRejectedValueOnce(new SessionFormatUnsupportedError('Unsupported log version'))
    .mockRejectedValueOnce(new SessionPersistenceCorruptionError('Corrupt log', {}))
  const owner = caller(ctx)
  const request = { id: TASK, messageId }
  const cancelled = AbortSignal.abort()
  await expect(owner.deliveryOutcome(request, cancelled)).rejects.toMatchObject({ name: 'AbortError' })
  expect(open).not.toHaveBeenCalled()
  await expect(owner.deliveryOutcome(request, signal)).resolves.toEqual(UNKNOWN)
  await expect(owner.deliveryOutcome(request, signal)).resolves.toEqual(UNKNOWN)
  await expect(owner.deliveryOutcome(request, signal)).rejects.toMatchObject({ code: 'schedule/delivery-outcome-unavailable' })
})

it('admits only the owner and bounds run-history queries to the requested task and cursor', async () => {
  const { ctx, messageId } = await fixture({ kind: 'completed' })
  const request = { id: TASK, limit: 1 }
  const open = vi.spyOn(ctx.sessionPersistence, 'open')
  for (const guest of [ctx.schedule, caller(ctx, { kind: 'schedule-outcome-test-guest' })]) {
    await expect(guest.remoteRunHistory(request)).rejects.toMatchObject({ code: 'schedule/owner-required' })
  }
  const owner = caller(ctx)
  for (const limit of [0, 101, 1.5]) {
    await expect(owner.remoteRunHistory({ id: TASK, limit })).rejects.toMatchObject({ code: 'schedule/input-invalid' })
  }
  const foreign = brandString<ScheduleId>('foreign-task')
  await expect(owner.remoteRunHistory({ id: foreign, limit: 1 }))
    .resolves.toEqual({ id: foreign, code: 'schedule_not_found' })
  await expect(owner.remoteRunHistory({ ...request, before: brandString<ScheduleRunCursor>('delivery:unknown') }))
    .resolves.toEqual({ id: TASK, code: 'delivery_cursor_not_found' })
  await expect(owner.remoteRunHistory(request)).resolves.toMatchObject({ records: [{ messageId }] })
  expect(open).not.toHaveBeenCalled()
})
