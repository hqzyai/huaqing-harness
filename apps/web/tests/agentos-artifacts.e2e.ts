/** The built employee Web surface reads the exact version published in a persisted Session. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import type {} from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'
import { openSyntheticSession } from './synthetic-session.ts'

const OVERLAY = fileURLToPath(new URL('./agentos-artifacts.overlay.yml', import.meta.url))
const MOUNT = '/api/agent-instances/employee-instance/web/'
const SESSION_ID = brandString<SessionId>('employee-artifact-web-e2e')
const FILE = 'published-report.txt'
const PUBLISHED = 'published text:\nhello\n'
const REWRITTEN = 'workspace text:\nwrong\n'

/** Save the publication through the shipped attachment store and close the durable Session. */
async function seedPublication(scaffold: WebScaffold) {
  const sourcePath = join(scaffold.workspaceCwd, FILE)
  await writeFile(sourcePath, PUBLISHED)
  const attachment = await scaffold.ctx.attachments.saveFile({ name: FILE, data: await readFile(sourcePath) })

  await using fixture = await openSyntheticSession(SESSION_ID)
  const { session } = fixture
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'Publish the report.' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  const publication = session.append('deliverables/presented', {
    turn: 1,
    callId: brandString<ToolCallId>('publish-report'),
    files: [{ path: sourcePath }],
    snapshots: [attachment],
  })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  const writer = await scaffold.ctx.sessionPersistence.create({
    version: SESSION_FORMAT_VERSION,
    id: SESSION_ID,
    createdAt: Date.now(),
    cwd: scaffold.workspaceCwd,
    isSeeded: false,
    delegationDepth: 0,
  })
  try {
    await writer.append(session.snapshotEvents())
  } finally {
    await writer.close()
  }
  await writeFile(sourcePath, REWRITTEN)
  return publication.seq
}

it.skipIf(webSnapshotMode() === 'record')('previews and downloads the published bytes after the workspace file changes', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const eventSeq = await seedPublication(scaffold)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-artifacts'))

  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  const navigation = page.getByRole('navigation', { name: 'Global panels' })
  await navigation.getByRole('button', { name: 'Artifacts', exact: true }).click({ timeout: 30_000 })
  const artifacts = page.getByRole('region', { name: 'Artifacts', exact: true })
  const list = artifacts.getByRole('list', { name: 'Published artifacts', exact: true })
  await list.getByText(FILE, { exact: true }).waitFor({ timeout: 15_000 })
  const type = artifacts.getByRole('combobox', { name: 'File type' })
  await type.selectOption('spreadsheet')
  await artifacts.getByText('No artifacts match these filters').waitFor()
  await type.selectOption('document')
  await artifacts.getByRole('combobox', { name: 'Published' }).selectOption('7')
  await list.getByText(FILE, { exact: true }).waitFor({ timeout: 15_000 })

  const endpoint = `${MOUNT}api/artifacts.download`
  const [response] = await Promise.all([
    page.waitForResponse(candidate => new URL(candidate.url()).pathname === endpoint, { timeout: 15_000 }),
    list.getByRole('button', { name: `Preview ${FILE}`, exact: true }).click(),
  ])
  expect(Object.fromEntries(new URL(response.url()).searchParams)).toEqual({
    sessionId: SESSION_ID, eventSeq: String(eventSeq), fileIndex: '0',
  })
  expect(response.status()).toBe(200)
  expect(await response.headerValue('cache-control')).toBe('private, no-store')

  const preview = artifacts.getByRole('region', { name: FILE, exact: true })
  await preview.waitFor({ timeout: 15_000 })
  expect(await preview.locator('pre').textContent()).toBe(PUBLISHED)
  await preview.getByRole('button', { name: 'Close preview', exact: true }).click()

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    list.getByRole('button', { name: `Download ${FILE}`, exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe(FILE)
  expect(await readFile(await download.path(), 'utf8')).toBe(PUBLISHED)
  expect(await readFile(join(scaffold.workspaceCwd, FILE), 'utf8')).toBe(REWRITTEN)
  expect(tripwire.pageErrors).toEqual([])
}, 120_000)
