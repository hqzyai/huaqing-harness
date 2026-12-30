/** A replayed expert turn shows only the authored text in the user's bubble. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import {
  assertFixtureInventory, compareOrRefreshGolden, launchWebScaffold, seedSession, webSnapshotMode,
} from './scaffold.ts'
import { newEnglishPage } from './support.ts'

const directory = fileURLToPath(new URL('../../../snapshots/web/expert-user-message', import.meta.url))

it('keeps required skill identifiers and instructions out of the visible transcript', async ({ onTestFinished }) => {
  const scaffold = await launchWebScaffold({})
  onTestFinished(() => scaffold.close())
  await seedSession(scaffold, await readFile(join(directory, 'session.v4.jsonl'), 'utf8'), 'expert-user-message')
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await page.locator('[role="treeitem"]').first().click()
  await page.locator('[role="treeitem"]').nth(1).click()
  await page.getByText('Li will inspect the equipment on Friday.', { exact: true }).waitFor()
  const prompt = page.getByText('Who will inspect the equipment?', { exact: true })
  const transcript = await page.locator('body').innerText()
  expect(transcript).not.toContain('meeting-notes')
  expect(transcript).not.toContain('Record the owners of actions.')
  await compareOrRefreshGolden(join(directory, 'prompt.expected.md'), await prompt.ariaSnapshot(), webSnapshotMode())
  await assertFixtureInventory(directory, ['session.v4.jsonl', 'prompt.expected.md'])
}, 120_000)
