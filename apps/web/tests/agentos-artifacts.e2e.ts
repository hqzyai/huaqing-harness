/** The built employee Web surface reads the exact version published in a persisted Session. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import type {} from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createAssistantMessage, createUserMessage, type ToolCallId } from '@hqzyai/dsh-llm'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-title'
import type {} from '@hqzyai/dsh-tool-present/types'
import { pdfFixture } from '../../../packages/client/ui-sidebar-documentpreview/tests/pdf-fixture.ts'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot, writeComposerDraft } from './support.ts'
import { openSyntheticSession } from './synthetic-session.ts'

const OVERLAY = fileURLToPath(new URL('./agentos-artifacts.overlay.yml', import.meta.url))
const MOUNT = '/api/agent-instances/employee-instance/web/'
const SESSION_ID = brandString<SessionId>('employee-artifact-web-e2e')
const FILE = 'published-report.txt'
const PDF = 'published-pages.pdf'
const OFFICE = 'published-report.docx'
const SOURCE_TITLE = 'Board publication review for the employee workspace project and its related operating reports for the upcoming quarter'
const PNG = 'published-diagram.png'
const PUBLISHED_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64',
)
const OFFICE_FIXTURE = new URL('../../../packages/bundle/web-app/tests/fixtures/document-conversion.docx', import.meta.url)
const PUBLISHED_PDF = pdfFixture()
const PUBLISHED = 'published text:\n' + 'notes from the employee workspace\n'.repeat(100)
const REWRITTEN = 'workspace text:\nwrong\n'

/** Save the publication through the shipped attachment store and close the durable Session. */
async function seedPublication(scaffold: WebScaffold, reply = 'Your files are ready.') {
  const sourcePath = join(scaffold.workspaceCwd, FILE)
  const pdfPath = join(scaffold.workspaceCwd, PDF)
  const officePath = join(scaffold.workspaceCwd, OFFICE)
  const imagePath = join(scaffold.workspaceCwd, PNG)
  await writeFile(sourcePath, PUBLISHED)
  await writeFile(pdfPath, PUBLISHED_PDF)
  await writeFile(officePath, await readFile(OFFICE_FIXTURE))
  await writeFile(imagePath, PUBLISHED_PNG)
  const attachment = await scaffold.ctx.attachments.saveFile({ name: FILE, data: await readFile(sourcePath) })
  const pdf = await scaffold.ctx.attachments.saveFile({ name: PDF, data: await readFile(pdfPath) })
  const office = await scaffold.ctx.attachments.saveFile({ name: OFFICE, data: await readFile(officePath) })
  const image = await scaffold.ctx.attachments.saveFile({ name: PNG, data: await readFile(imagePath) })

  await using fixture = await openSyntheticSession(SESSION_ID)
  const { session } = fixture
  session.append('turn/start', { turn: 1 })
  const user = session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'Publish the report.' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('session/title', { title: SOURCE_TITLE, messageSeqs: [user.seq], source: { kind: 'fallback' } })
  const publication = session.append('deliverables/presented', {
    turn: 1,
    callId: brandString<ToolCallId>('publish-report'),
    files: [{ path: sourcePath }, { path: pdfPath }, { path: officePath }, { path: imagePath }],
    snapshots: [attachment, pdf, office, image],
  })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    turn: 1, step: 1, stream: [],
    message: createAssistantMessage({
      content: [{ type: 'text', text: reply }], source: { provider: 'agentos', model: 'employee' },
    }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  session.append('turn/start', { turn: 2 })
  session.append('deliverables/presented', {
    turn: 2, callId: brandString<ToolCallId>('legacy-report'), files: [{ path: sourcePath }],
  })
  session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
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
  await writeFile(pdfPath, REWRITTEN)
  await writeFile(officePath, REWRITTEN)
  await writeFile(imagePath, REWRITTEN)
  return publication.seq
}

it.skipIf(webSnapshotMode() === 'record')('previews blue employee file links beside chat and opens web links in new browser tabs', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const website = 'https://example.test/reports'
  const documentName = '测试文档.docx'
  const relative = 'toph160-check/report.txt'
  await mkdir(join(scaffold.workspaceCwd, 'toph160-check'))
  await writeFile(join(scaffold.workspaceCwd, relative), 'Existing workspace report')
  await seedPublication(scaffold, [
    `[${documentName}](./${documentName}) · [Read report](./${FILE}#L2) · \`${FILE}\``,
    `See \`${relative}\` or ./${relative}。`,
    '`toph160-check/missing.txt` · `process.env` · `x / y` · `read(toph160-check/report.txt)`',
    '```text\n' + relative + '\n```',
    `[Source](${website}) · \`${website}/code\` · ${website}/plain`,
  ].join('\n\n'))
  await writeFile(join(scaffold.workspaceCwd, documentName), await readFile(OFFICE_FIXTURE))
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'employee-chat-links'))
  const context = page.context()
  await context.route('https://example.test/**', route => route.fulfill({ contentType: 'text/plain', body: 'Report' }))
  await page.goto(scaffold.authenticatedUrl)
  await page.getByRole('button', { name: 'Artifacts', exact: true }).click()
  await page.getByRole('button', { name: `Open ${SOURCE_TITLE}, source conversation for ${FILE}`, exact: true }).click()
  const file = page.getByRole('button', { name: documentName, exact: true })
  const report = page.getByRole('button', { name: 'Read report', exact: true })
  const links = page.locator('a[href^="https://example.test/reports"]')
  await file.waitFor()
  expect(await links.count()).toBe(3)
  const card = page.locator('[data-turn-tail="1"] [data-presented-file]').filter({ hasText: FILE })
  const path = join(scaffold.workspaceCwd, FILE)
  const previewCard = card.getByRole('button', { name: `Preview ${path} in sidebar`, exact: true })
  const mention = page.locator('code').getByRole('button', { name: `Open ${path} in sidebar`, exact: true })
  await mention.waitFor({ timeout: 10_000 })
  await previewCard.waitFor({ timeout: 10_000 })
  const workspace = page.getByRole('button', { name: /Open .*toph160-check\/report\.txt in sidebar/ })
  await expect.poll(() => workspace.count(), { timeout: 5000 }).toBe(2)
  const inline = workspace.filter({ hasText: /^toph160-check\// })
  const prose = workspace.filter({ hasText: './' + relative })
  for (const code of ['toph160-check/missing.txt', 'process.env', 'x / y', 'read(toph160-check/report.txt)']) {
    const token = page.locator('code').filter({ hasText: code })
    expect(await token.count()).toBeGreaterThan(0)
    expect(await token.locator('button, a').count()).toBe(0)
  }
  const input = page.locator('[data-composer-seat] [data-composer-input]')
  const draft = 'Keep this draft while reviewing the report.'
  await writeComposerDraft(page, input, draft)
  const original = page.url()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const blue = colorScheme === 'light' ? 'rgb(37, 99, 235)' : 'rgb(96, 165, 250)'
    for (const label of [file, report, mention, inline, prose, ...await links.all(), card.getByText(FILE, { exact: true })]) {
      await expect.poll(() => label.evaluate(el => getComputedStyle(el).color)).toBe(blue)
    }
    await file.focus()
    await previewCard.hover()
    await card.getByText('Preview in sidebar', { exact: true }).waitFor()
    expect(await file.evaluate(el => getComputedStyle(el).color)).toBe(blue)
    if (process.env.DSH_EMPLOYEE_UI_SCREENSHOTS) {
      await page.screenshot({ path: join(process.env.DSH_EMPLOYEE_UI_SCREENSHOTS, `links-${colorScheme}.png`) })
    }
  }
  for (const link of await links.all()) {
    const [next] = await Promise.all([context.waitForEvent('page'), link.click()])
    expect(next.url()).toBe(await link.getAttribute('href'))
    expect(await next.evaluate(() => window.opener === null)).toBe(true)
    await next.close()
  }
  const pages = context.pages().length
  for (const link of [report, inline, file, prose, mention, file, previewCard]) {
    if (link === report) await link.press('Enter')
    else await link.click()
    const name = link === file ? documentName : link === inline || link === prose ? 'report.txt' : FILE
    const preview = page.locator(`[data-rightbar-col] [data-textpreview-url$="/${encodeURIComponent(name)}"]:visible`)
    await preview.waitFor({ timeout: 15_000 })
    if (link === file) {
      await preview.locator('canvas').first().waitFor({ timeout: 20_000 })
      if (process.env.DSH_EMPLOYEE_UI_SCREENSHOTS) {
        await page.screenshot({ path: join(process.env.DSH_EMPLOYEE_UI_SCREENSHOTS, 'links-preview.png') })
      }
    } else if (link === inline || link === prose) {
      await preview.getByText('Existing workspace report', { exact: true }).waitFor({ timeout: 5000 })
      if (link === inline && process.env.DSH_EMPLOYEE_UI_SCREENSHOTS) {
        await page.screenshot({ path: join(process.env.DSH_EMPLOYEE_UI_SCREENSHOTS, 'relative-preview.png') })
      }
    } else if (link === report) {
      await preview.locator('[data-textpreview-target="2"]').waitFor({ timeout: 10_000 })
    }
    expect(context.pages()).toHaveLength(pages)
    expect(page.url()).toBe(original)
    expect(await input.textContent()).toBe(draft)
    expect(await file.isVisible()).toBe(true)
  }
  expect(tripwire.pageErrors).toEqual([])
}, 90_000)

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
  const previewFile = list.getByRole('button', { name: `Preview ${FILE}`, exact: true })
  const [response] = await Promise.all([
    page.waitForResponse(candidate => new URL(candidate.url()).pathname === endpoint, { timeout: 15_000 }),
    previewFile.press('Enter'),
  ])
  expect(Object.fromEntries(new URL(response.url()).searchParams)).toEqual({
    sessionId: SESSION_ID, eventSeq: String(eventSeq), fileIndex: '0',
  })
  expect(response.status()).toBe(200)
  expect(await response.headerValue('cache-control')).toBe('private, no-store, no-transform')
  expect(await response.headerValue('content-length')).toBe(String(Buffer.byteLength(PUBLISHED)))

  const preview = artifacts.getByRole('region', { name: FILE, exact: true })
  await preview.waitFor({ timeout: 15_000 })
  expect(await preview.locator('pre').textContent()).toBe(PUBLISHED)
  const listBox = await list.boundingBox()
  const previewBox = await preview.boundingBox()
  if (!listBox || !previewBox) throw new Error('Expected a file list beside the preview')
  expect(previewBox.x).toBeGreaterThanOrEqual(listBox.x + listBox.width)
  expect(previewBox.y).toBeLessThanOrEqual(listBox.y)
  const closePreview = preview.getByRole('button', { name: 'Close preview', exact: true })
  const closeBox = await closePreview.boundingBox()
  const text = preview.locator('pre')
  await text.evaluate((element) => { element.scrollIntoView({ block: 'end' }) })
  expect(await text.evaluate(element => element.getBoundingClientRect().top)).toBeLessThan(previewBox.y)
  expect(await list.boundingBox()).toEqual(listBox)
  expect(await closePreview.boundingBox()).toEqual(closeBox)
  await closePreview.press('Enter')
  await expect.poll(() => previewFile.evaluate(button => button === button.ownerDocument.activeElement)).toBe(true)

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    list.getByRole('button', { name: `Download ${FILE}`, exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe(FILE)
  expect(await readFile(await download.path(), 'utf8')).toBe(PUBLISHED)
  expect(await readFile(join(scaffold.workspaceCwd, FILE), 'utf8')).toBe(REWRITTEN)

  const [pdfResponse, worker] = await Promise.all([
    page.waitForResponse(candidate => new URL(candidate.url()).pathname === endpoint, { timeout: 15_000 }),
    page.waitForEvent('worker', { predicate: candidate => candidate.url().startsWith('blob:'), timeout: 15_000 }),
    list.getByRole('button', { name: `Preview ${PDF}`, exact: true }).click(),
  ])
  expect(Object.fromEntries(new URL(pdfResponse.url()).searchParams)).toEqual({
    sessionId: SESSION_ID, eventSeq: String(eventSeq), fileIndex: '1',
  })
  expect(await pdfResponse.body()).toEqual(Buffer.from(PUBLISHED_PDF))
  const pdfPanel = artifacts.getByRole('region', { name: PDF, exact: true })
  const first = pdfPanel.getByRole('img', { name: 'PDF page 1', exact: true })
  await first.waitFor({ timeout: 15_000 })
  const firstPixel = await first.evaluate((canvas: HTMLCanvasElement) =>
    Array.from(canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data))
  expect(firstPixel[0]).toBeGreaterThan(firstPixel[2]!)
  expect(await pdfPanel.getByText('Page 1 of 2', { exact: true }).count()).toBe(1)
  await pdfPanel.getByRole('button', { name: 'Next page', exact: true }).click()
  const second = pdfPanel.getByRole('img', { name: 'PDF page 2', exact: true })
  await second.waitFor({ timeout: 15_000 })
  const secondPixel = await second.evaluate((canvas: HTMLCanvasElement) =>
    Array.from(canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data))
  expect(secondPixel[2]).toBeGreaterThan(secondPixel[0]!)
  expect(await pdfPanel.locator('canvas').count()).toBe(1)
  expect(await pdfPanel.locator('iframe').count()).toBe(0)
  await Promise.all([
    worker.waitForEvent('close', { timeout: 15_000 }),
    pdfPanel.getByRole('button', { name: 'Close preview', exact: true }).click(),
  ])
  expect(await readFile(join(scaffold.workspaceCwd, PDF), 'utf8')).toBe(REWRITTEN)

  const officeEndpoint = `${MOUNT}api/artifacts.officePreview`
  const [officeResponse] = await Promise.all([
    page.waitForResponse(candidate => new URL(candidate.url()).pathname === officeEndpoint, { timeout: 30_000 }),
    list.getByRole('button', { name: `Preview ${OFFICE}`, exact: true }).click(),
  ])
  expect(officeResponse.status()).toBe(200)
  expect(Object.fromEntries(new URL(officeResponse.url()).searchParams)).toEqual({
    sessionId: SESSION_ID, eventSeq: String(eventSeq), fileIndex: '2',
  })
  expect((await officeResponse.body()).subarray(0, 5).toString()).toBe('%PDF-')
  const officePanel = artifacts.getByRole('region', { name: OFFICE, exact: true })
  await officePanel.getByRole('img', { name: 'PDF page 1', exact: true }).waitFor({ timeout: 15_000 })
  expect(await readFile(join(scaffold.workspaceCwd, OFFICE), 'utf8')).toBe(REWRITTEN)
  await type.selectOption('image')
  const [imageResponse] = await Promise.all([
    page.waitForResponse(candidate => new URL(candidate.url()).pathname === endpoint, { timeout: 15_000 }),
    list.getByRole('button', { name: `Preview ${PNG}`, exact: true }).click(),
  ])
  expect(Object.fromEntries(new URL(imageResponse.url()).searchParams)).toEqual({
    sessionId: SESSION_ID, eventSeq: String(eventSeq), fileIndex: '3',
  })
  expect(await imageResponse.body()).toEqual(PUBLISHED_PNG)
  const imagePanel = artifacts.getByRole('region', { name: PNG, exact: true })
  const rendered = imagePanel.getByRole('img', { name: `Preview ${PNG}`, exact: true })
  await officePanel.waitFor({ state: 'detached' })
  await rendered.evaluate(async (image: HTMLImageElement) => { await image.decode() })
  expect(await rendered.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1)
  const imageUrl = await rendered.getAttribute('src')
  if (imageUrl === null || !imageUrl.startsWith('blob:')) throw new Error('Expected an image Blob URL')
  await type.selectOption('spreadsheet')
  await artifacts.getByText('No artifacts match these filters').waitFor()
  await imagePanel.getByRole('button', { name: 'Close preview', exact: true }).press('Enter')
  await rendered.waitFor({ state: 'detached' })
  const title = artifacts.getByRole('heading', { name: 'Artifacts', exact: true })
  await expect.poll(() => title.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
  const connected = await page.evaluate(async (url) => {
    try {
      await fetch(url)
      return true
    } catch {
      return false
    }
  }, imageUrl)
  expect(connected).toBe(false)
  expect(await readFile(join(scaffold.workspaceCwd, PNG), 'utf8')).toBe(REWRITTEN)

  const search = artifacts.getByRole('searchbox', { name: 'Search artifacts' })
  await type.selectOption('')
  await search.fill('PUBLISHED-REPORT.TXT')
  await search.press('Enter')
  await expect.poll(() => list.getByRole('listitem').count()).toBe(1)
  await list.getByText(FILE, { exact: true }).waitFor()
  await search.fill('BOARD PUBLICATION')
  await artifacts.getByRole('button', { name: 'Search', exact: true }).click()
  await expect.poll(() => list.getByRole('listitem').count()).toBe(4)
  await search.fill('not in the title or filename')
  await search.press('Enter')
  await artifacts.getByText('No artifacts match these filters').waitFor()
  await artifacts.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect.poll(() => list.getByRole('listitem').count()).toBe(4)

  const openSource = artifacts.getByRole('button', { name: `Open ${SOURCE_TITLE}, source conversation for ${FILE}`, exact: true })
  await openSource.getByText(`From ${SOURCE_TITLE}`, { exact: true }).waitFor()
  const viewport = page.viewportSize()
  if (viewport === null) throw new Error('Expected a desktop viewport for the publication list')
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await previewFile.click()
  await preview.waitFor()
  await expect.poll(() => list.isVisible()).toBe(false)
  expect(await preview.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await closePreview.click()
  await expect.poll(() => previewFile.evaluate(button => button === button.ownerDocument.activeElement)).toBe(true)
  expect(await openSource.evaluate(element => element.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true)
  const sourceExpected = fileURLToPath(new URL('./expected/agentos-artifact-source.expected.md', import.meta.url))
  await compareOrRefreshGolden(sourceExpected, await openSource.ariaSnapshot(), webSnapshotMode())
  await page.setViewportSize(viewport)
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).click()

  await scaffold.ctx.workspaceRegistry.archiveSession(SESSION_ID)
  await page.getByRole('button', { name: 'View options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'All conversations (show archived)', exact: true }).click()
  const ungrouped = page.locator('[data-row-key="workspace:"]')
  await ungrouped.waitFor()
  if (await ungrouped.getAttribute('aria-expanded') === 'false') await ungrouped.click()
  const archived = page.locator(`[data-row-key="session:${SESSION_ID}"][aria-description^="Archived sessions cannot be opened"]`)
  await archived.waitFor()
  await openSource.click()
  await page.getByRole('alert').filter({ hasText: 'Archived sessions cannot be opened' }).waitFor()
  expect(await artifacts.isVisible()).toBe(true)
  const [archivedDownload] = await Promise.all([
    page.waitForEvent('download'),
    list.getByRole('button', { name: `Download ${FILE}`, exact: true }).click(),
  ])
  expect(await readFile(await archivedDownload.path(), 'utf8')).toBe(PUBLISHED)

  await scaffold.ctx.workspaceRegistry.unarchiveSession(SESSION_ID)
  await archived.waitFor({ state: 'detached' })
  await openSource.click()
  await page.getByText('Publish the report.', { exact: true }).waitFor()
  expect(tripwire.pageErrors).toEqual([])
}, 120_000)

it.skipIf(webSnapshotMode() === 'record')('opens the artifact source after the delayed Session catalog arrives', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  await seedPublication(scaffold)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-artifacts-cold-source'))
  const catalogRequested = Promise.withResolvers<undefined>()
  const releaseCatalog = Promise.withResolvers<undefined>()
  await page.route('**/api/session/list', async (route) => {
    catalogRequested.resolve(undefined)
    await releaseCatalog.promise
    await route.continue()
  })
  try {
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    const navigation = page.getByRole('navigation', { name: 'Global panels' })
    await navigation.getByRole('button', { name: 'Artifacts', exact: true }).click({ timeout: 30_000 })
    const artifacts = page.getByRole('region', { name: 'Artifacts', exact: true })
    await catalogRequested.promise
    await artifacts.getByRole('button', { name: `Open ${SOURCE_TITLE}, source conversation for ${FILE}`, exact: true }).click()
    expect(await artifacts.isVisible()).toBe(true)
  } finally {
    releaseCatalog.resolve(undefined)
  }
  await page.getByText('Your files are ready.', { exact: true }).waitFor({ timeout: 20_000 })
  const turn = page.locator('[data-turn-tail="1"]')
  const saveText = turn.getByRole('button', { name: `Download ${FILE}`, exact: true })
  await saveText.waitFor()
  await page.reload()
  await saveText.waitFor()
  expect(await turn.getByRole('button', { name: /^Download /u }).count()).toBe(4)
  const legacy = page.locator('[data-turn-tail="2"] [data-presented-file]')
  await legacy.waitFor()
  expect(await legacy.getByRole('button', { name: /^Download /u }).count()).toBe(0)
  const expected = fileURLToPath(new URL('./expected/agentos-delivery-download.expected.md', import.meta.url))
  await compareOrRefreshGolden(expected, await saveText.ariaSnapshot(), webSnapshotMode())
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await saveText.locator('svg').isVisible()).toBe(true)
  expect(await saveText.evaluate(element => element.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true)
  await page.route('**/api/artifacts.download?*', route => route.fulfill({ status: 503 }), { times: 1 })
  await saveText.click()
  await saveText.getByRole('alert').waitFor()
  const [saved] = await Promise.all([page.waitForEvent('download'), saveText.press('Enter')])
  expect(saved.suggestedFilename()).toBe(FILE)
  expect(await readFile(await saved.path(), 'utf8')).toBe(PUBLISHED)
  const saveImage = turn.getByRole('button', { name: `Download ${PNG}`, exact: true })
  const [savedImage] = await Promise.all([page.waitForEvent('download'), saveImage.click()])
  expect(savedImage.suggestedFilename()).toBe(PNG)
  expect(await readFile(await savedImage.path())).toEqual(PUBLISHED_PNG)
  expect(tripwire.pageErrors).toEqual([])
}, 90_000)
