/** The built employee inbox acknowledges a sealed publication through durable Host storage. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import type {} from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'
import { openSyntheticSession } from './synthetic-session.ts'

const OVERLAY = fileURLToPath(new URL('./agentos-inbox.overlay.yml', import.meta.url))
const MOUNT = '/api/agent-instances/employee-instance/web/'
const SESSION_ID = brandString<SessionId>('employee-inbox-web-e2e')
const FILE = 'employee-inbox-report.txt'
const PROMPT = 'Save the employee inbox report.'

/** Commit one file's immutable attachment and its publication event through Host persistence. */
async function seedPublication(scaffold: WebScaffold): Promise<void> {
  const source = join(scaffold.workspaceCwd, FILE)
  const data = new TextEncoder().encode('Employee report\n')
  await writeFile(source, data)
  const attachment = await scaffold.ctx.attachments.saveFile({ name: FILE, data })
  await using fixture = await openSyntheticSession(SESSION_ID)
  const { session } = fixture
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({ content: [{ type: 'text', text: PROMPT }], source: { kind: 'user' } }),
    { surfaceOp: 'append' })
  session.append('deliverables/presented', {
    turn: 1,
    callId: brandString<ToolCallId>('inbox-publish-report'),
    files: [{ path: source }],
    snapshots: [attachment],
  })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  const writer = await scaffold.ctx.sessionPersistence.create({
    version: SESSION_FORMAT_VERSION, id: SESSION_ID, createdAt: Date.now(), cwd: scaffold.workspaceCwd,
    isSeeded: false, delegationDepth: 0,
  })
  try {
    await writer.append(session.snapshotEvents())
  } finally {
    await writer.close()
  }
}

async function openNotification(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'load' })
  const navigation = page.getByRole('navigation', { name: 'Global panels' })
  await navigation.getByRole('button', { name: 'Notifications', exact: true }).click({ timeout: 30_000 })
  const panel = page.getByRole('region', { name: 'Notifications', exact: true })
  const list = panel.getByRole('list', { name: 'Workspace notifications', exact: true })
  const row = list.getByRole('listitem').filter({ has: page.getByRole('heading', { name: FILE, exact: true }) })
  await row.waitFor({ timeout: 15_000 })
  return row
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
  const row = await openNotification(page, scaffold.authenticatedUrl)
  await row.getByText('Unread', { exact: true }).waitFor()
  expect(durableMarks).toEqual([])

  const markRead = row.getByRole('button', { name: 'Mark as read', exact: true })
  await markRead.focus()
  await page.keyboard.press('Enter')
  await row.getByText('Read', { exact: true }).waitFor()
  const openSource = row.getByRole('button', { name: 'Open source conversation', exact: true })
  expect(await openSource.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
  expect(durableMarks).toEqual([{ readAt: expect.any(Number) }])
  expect(tripwire.pageErrors).toEqual([])

  const reopened = await newEnglishPage(browser)
  const reopenedTripwire = watchConsole(reopened)
  onTestFailed(() => saveFailureShot(reopened, 'web-e2e-agentos-inbox-reopened'))
  expect(reopened.context()).not.toBe(page.context())
  const reopenedRow = await openNotification(reopened, scaffold.authenticatedUrl)
  await reopenedRow.getByText('Read', { exact: true }).waitFor()
  expect(await reopenedRow.getByRole('button', { name: 'Mark as read', exact: true }).count()).toBe(0)
  await reopenedRow.getByRole('button', { name: 'Open source conversation', exact: true }).click()
  await reopened.getByText(PROMPT, { exact: true }).waitFor({ timeout: 15_000 })
  expect(durableMarks).toHaveLength(1)
  expect(reopenedTripwire.pageErrors).toEqual([])
}, 120_000)
