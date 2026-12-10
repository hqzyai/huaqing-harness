/** The built employee inbox acknowledges a sealed publication through durable Host storage. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import type {} from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { createAfterScheduleRecord } from '@deepseek-ai/dsh-schedule'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/client'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'
import { openSyntheticSession } from './synthetic-session.ts'

const OVERLAY = fileURLToPath(new URL('./agentos-inbox.overlay.yml', import.meta.url))
const MOUNT = '/api/agent-instances/employee-instance/web/'
const SESSION_ID = brandString<SessionId>('employee-inbox-web-e2e')
const FILE = 'employee-inbox-report.txt'
const PROMPT = 'Save the employee inbox report.'

/** Commit one file's immutable attachment and its publication event through Host persistence. */
async function seedPublication(scaffold: WebScaffold, name = FILE, id = SESSION_ID): Promise<void> {
  const source = join(scaffold.workspaceCwd, name)
  const data = new TextEncoder().encode('Employee report\n')
  await writeFile(source, data)
  const attachment = await scaffold.ctx.attachments.saveFile({ name, data })
  await using fixture = await openSyntheticSession(id)
  const { session } = fixture
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({ content: [{ type: 'text', text: PROMPT }], source: { kind: 'user' } }),
    { surfaceOp: 'append' })
  const event = session.append('deliverables/presented', {
    turn: 1,
    callId: brandString<ToolCallId>('inbox-publish-report'),
    files: [{ path: source }],
    snapshots: [attachment],
  })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  const writer = await scaffold.ctx.sessionPersistence.create({
    version: SESSION_FORMAT_VERSION, id, createdAt: Date.now(), cwd: scaffold.workspaceCwd,
    isSeeded: false, delegationDepth: 0,
  })
  try {
    await writer.append(session.snapshotEvents())
  } finally {
    await writer.close()
  }
  scaffold.ctx.emit('session/event', session, event)
}

function notificationsButton(page: Page) {
  return page.getByRole('navigation', { name: 'Global panels' })
    .getByRole('button', { name: 'Notifications', exact: true })
}

async function openNotification(page: Page, url: string, unreadBefore?: number) {
  await page.goto(url, { waitUntil: 'load' })
  const button = notificationsButton(page)
  if (unreadBefore !== undefined) {
    await button.getByText(`${unreadBefore} unread`, { exact: true }).waitFor({ state: 'attached', timeout: 15_000 })
  }
  await button.click({ timeout: 30_000 })
  const panel = page.getByRole('region', { name: 'Notifications', exact: true })
  const list = panel.getByRole('list', { name: 'Workspace notifications', exact: true })
  const row = (name: string) => list.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
  await row(FILE).waitFor({ timeout: 15_000 })
  return { panel, row }
}

it.skipIf(webSnapshotMode() === 'record')('retains a publication read acknowledgment in a fresh browser context', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  await seedPublication(scaffold)

  const durableMarks: unknown[] = []
  const remove = scaffold.ctx.on('domain/changed', (change) => {
    if (change.domain === 'employee_inbox' && change.table === 'read_marks' && change.operation === 'put') {
      durableMarks.push(change.value)
    }
  })
  onTestFinished(() => { remove() })

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-inbox'))
  const inbox = await openNotification(page, scaffold.authenticatedUrl)
  const row = inbox.row(FILE)
  await row.getByText('Unread', { exact: true }).waitFor()
  expect(durableMarks).toEqual([])

  const markRead = row.getByRole('button', { name: 'Mark as read', exact: true })
  await markRead.focus()
  await page.keyboard.press('Enter')
  await row.getByText('Read', { exact: true }).waitFor()
  const openSource = row.getByRole('button', { name: 'Open source conversation', exact: true })
  expect(await openSource.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
  expect(durableMarks).toHaveLength(1)
  const receipt = durableMarks[0]
  if (typeof receipt !== 'object' || receipt === null || !('readAt' in receipt)) {
    throw new Error('Expected one durable read timestamp')
  }
  expect(Number.isSafeInteger(receipt.readAt)).toBe(true)
  expect(tripwire.pageErrors).toEqual([])

  const reopened = await newEnglishPage(browser)
  const reopenedTripwire = watchConsole(reopened)
  onTestFailed(() => saveFailureShot(reopened, 'web-e2e-agentos-inbox-reopened'))
  expect(reopened.context()).not.toBe(page.context())
  const reopenedInbox = await openNotification(reopened, scaffold.authenticatedUrl)
  const reopenedRow = reopenedInbox.row(FILE)
  await reopenedRow.getByText('Read', { exact: true }).waitFor()
  expect(await reopenedRow.getByRole('button', { name: 'Mark as read', exact: true }).count()).toBe(0)
  await reopenedRow.getByRole('button', { name: 'Open source conversation', exact: true }).click()
  await reopened.getByText(PROMPT, { exact: true }).waitFor({ timeout: 15_000 })
  expect(durableMarks).toHaveLength(1)
  expect(reopenedTripwire.pageErrors).toEqual([])
}, 120_000)

it.skipIf(webSnapshotMode() === 'record')('synchronizes bulk reads across open browser contexts and keeps a later publication unread', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const previous = 'previous-employee-inbox-report.txt'
  const later = 'later-employee-inbox-report.txt'
  await seedPublication(scaffold, previous, brandString<SessionId>('previous-employee-inbox-web-e2e'))
  await seedPublication(scaffold)

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-inbox-mark-all'))
  const { panel, row } = await openNotification(page, scaffold.authenticatedUrl, 2)
  const badge = notificationsButton(page)
  await row(previous).getByText('Unread', { exact: true }).waitFor()
  await row(FILE).getByText('Unread', { exact: true }).waitFor()
  const peer = await newEnglishPage(browser)
  const peerTripwire = watchConsole(peer)
  onTestFailed(() => saveFailureShot(peer, 'web-e2e-agentos-inbox-peer'))
  const peerInbox = await openNotification(peer, scaffold.authenticatedUrl, 2)
  await peerInbox.row(FILE).getByText('Unread', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Mark all as read', exact: true }).click()
  await row(previous).getByText('Read', { exact: true }).waitFor()
  await row(FILE).getByText('Read', { exact: true }).waitFor()
  await badge.getByText('2 unread', { exact: true }).waitFor({ state: 'detached' })
  await peerInbox.row(previous).getByText('Read', { exact: true }).waitFor()
  await peerInbox.row(FILE).getByText('Read', { exact: true }).waitFor()
  const peerBadge = notificationsButton(peer)
  await peerBadge.getByText('2 unread', { exact: true }).waitFor({ state: 'detached' })

  await seedPublication(scaffold, later, brandString<SessionId>('later-employee-inbox-web-e2e'))
  await row(later).getByText('Unread', { exact: true }).waitFor()
  await badge.getByText('1 unread', { exact: true }).waitFor({ state: 'attached' })
  await peerInbox.row(later).getByText('Unread', { exact: true }).waitFor()
  await peerBadge.getByText('1 unread', { exact: true }).waitFor({ state: 'attached' })
  expect(peerTripwire.pageErrors).toEqual([])
  const reopened = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(reopened, 'web-e2e-agentos-inbox-mark-all-reopened'))
  const saved = await openNotification(reopened, scaffold.authenticatedUrl, 1)
  await saved.row(previous).getByText('Read', { exact: true }).waitFor()
  await saved.row(FILE).getByText('Read', { exact: true }).waitFor()
  await saved.row(later).getByText('Unread', { exact: true }).waitFor()
  expect(tripwire.pageErrors).toEqual([])
}, 120_000)

it.skipIf(webSnapshotMode() === 'record')('opens the saved task records from a real Schedule refusal notice', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  await seedPublication(scaffold)
  const id = brandString<ScheduleId>('inbox-missing-target-task')
  const target = brandString<SessionId>('inbox-missing-target-session')
  const title = 'Review the unavailable conversation'
  const now = Date.now()
  const instant = new Date(now).toISOString()
  const schedule = scaffold.ctx.storageDomain.get('schedule')
  if (schedule === undefined) throw new Error('Schedule domain was not opened')
  await schedule.table('tasks').put(id, {
    record: createAfterScheduleRecord(id, 'Check the missing destination', 3600, now, title),
    target: { kind: 'session', sessionId: target }, involvedSessionIds: [target], status: 'active',
    createdAt: instant, updatedAt: instant,
    deliveryHistory: { records: [], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
  })
  await expect(scaffold.ctx.schedule.run({ id })).rejects.toThrow()
  expect(await scaffold.ctx.schedule.view({ id })).toMatchObject({ lastRefusalId: expect.any(String) })

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-inbox-refusal'))
  const inbox = await openNotification(page, scaffold.authenticatedUrl, 2)
  const row = inbox.row(title)
  const reason = row.getByText('Not delivered. The target conversation no longer exists.', { exact: true })
  await reason.waitFor()
  const expected = fileURLToPath(new URL('./expected/agentos-inbox-refusal.expected.md', import.meta.url))
  await compareOrRefreshGolden(expected, await reason.ariaSnapshot(), webSnapshotMode())
  await row.getByRole('button', { name: 'Mark as read', exact: true }).press('Enter')
  await row.getByText('Read', { exact: true }).waitFor()
  const action = row.getByRole('button', { name: 'View run records', exact: true })
  expect(await action.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
  await notificationsButton(page).getByText('1 unread', { exact: true }).waitFor({ state: 'attached' })
  await action.press('Enter')
  const detail = page.getByRole('complementary', { name: 'Task details', exact: true })
  await detail.getByRole('region', { name: 'Not delivered', exact: true }).waitFor()
  expect(await detail.getByRole('tab', { name: 'Records', exact: true }).getAttribute('aria-selected')).toBe('true')
}, 120_000)

it.skipIf(webSnapshotMode() === 'record')('reads the recorded execution outcome from a delivery notification', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  await seedPublication(scaffold)
  const id = brandString<ScheduleId>('inbox-outcome-task')
  const target = brandString<SessionId>('inbox-outcome-session')
  const title = 'Scheduled employee report'
  const privateDetail = 'private provider payload must not render'
  const message = createUserMessage({ content: [{ type: 'text', text: title }], source: { kind: 'schedule' } })
  const now = Date.now()
  const instant = new Date(now).toISOString()
  await using fixture = await openSyntheticSession(target)
  fixture.session.append('turn/start', { turn: 1 })
  fixture.session.append('step/start', { turn: 1, step: 1 })
  fixture.session.append('user/message', message, { surfaceOp: 'append' })
  fixture.session.append('step/end', { turn: 1, step: 1 })
  fixture.session.append('turn/end', { turn: 1, reason: { kind: 'error', error: { code: 'QUOTA', message: privateDetail } } })
  {
    await using writer = await scaffold.ctx.sessionPersistence.create({
      version: SESSION_FORMAT_VERSION, id: target, createdAt: now, cwd: scaffold.workspaceCwd,
      isSeeded: false, delegationDepth: 0,
    })
    await writer.append(fixture.session.snapshotEvents())
    await writer.flush()
  }
  const schedule = scaffold.ctx.storageDomain.get('schedule')
  if (schedule === undefined) throw new Error('Schedule domain was not opened')
  const receipt = { messageId: message.id, targetSessionId: target, scheduledAt: instant, deliveredAt: instant, trigger: 'scheduled' } as const
  await schedule.table('tasks').put(id, {
    record: createAfterScheduleRecord(id, title, 1, now - 1000, title),
    target: { kind: 'session', sessionId: target }, involvedSessionIds: [target], status: 'ended',
    createdAt: instant, updatedAt: instant, lastDelivery: receipt,
    deliveryHistory: { records: [receipt], earlierRecordsUnavailable: false, earlierRecordsPruned: false },
  })

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-inbox-delivery-outcome'))
  const inbox = await openNotification(page, scaffold.authenticatedUrl, 2)
  const row = inbox.row('Task delivery')
  const action = row.getByRole('button', { name: 'Check run outcome', exact: true })
  const status = row.getByRole('status')
  await action.waitFor()
  expect(await status.textContent()).toBe('')
  const collapse = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
  if (await collapse.isVisible()) await collapse.click()
  await page.setViewportSize({ width: 390, height: 844 })
  await action.press('Enter')
  await status.getByText('The conversation turn failed because the model request quota was exhausted.', { exact: true }).waitFor()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect(await row.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(await action.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
  expect(await row.getByText('Unread', { exact: true }).isVisible()).toBe(true)
  expect(await page.getByText(privateDetail, { exact: true }).count()).toBe(0)
  const expected = fileURLToPath(new URL('./expected/agentos-inbox-delivery-outcome.expected.md', import.meta.url))
  await compareOrRefreshGolden(expected, await status.ariaSnapshot(), webSnapshotMode())
}, 120_000)
