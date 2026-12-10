/** Verify the managed model selection policy through the built Web composition. */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { launchWebScaffold, watchConsole, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot, writeComposerDraft } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./model-only.overlay.yml', import.meta.url))

it.skipIf(webSnapshotMode() === 'record')('recovers a withdrawn model selection and keeps the draft', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, replayProviders: [] })
  onTestFinished(() => scaffold.close())
  const setModels = async (models: { id: string; name: string }[]): Promise<void> => {
    const patch = {
      providers: {
        'managed-gateway': {
          displayName: 'Managed gateway',
          api: 'openai-completions',
          baseURL: 'https://gateway.example.invalid/v1',
          models: models.map(model => ({ ...model, reasoningEfforts: { high: 'high' } })),
        },
      },
    }
    const method = 'settings/update'
    const response = await scaffold.hostFetch(`api/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(scaffold.baseUrl).origin },
      body: JSON.stringify({
        type: 'client-request', rpcId: 'model-only-settings', method,
        payload: { args: { ns: 'llm-pi-ai', patch } },
      }),
    })
    expect(response.ok).toBe(true)
    expect(await response.json()).toMatchObject({ result: { ok: true } })
  }

  const assigned = { id: 'assigned', name: 'Assigned model' }
  await setModels([assigned])

  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-model-only'))
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await connectFreshWorkspace(page, scaffold.workspaceCwd, 'managed-models')

  const fixed = page.getByRole('button', { name: 'Assigned model', exact: true })
  await fixed.waitFor({ timeout: 15_000 })
  expect(await fixed.isDisabled()).toBe(true)
  expect(await fixed.getAttribute('aria-haspopup')).toBeNull()

  await setModels([assigned, { id: 'second', name: 'Second model' }])
  const picker = page.getByRole('button', { name: 'Select model, current Assigned model', exact: true })
  await picker.click()
  const menu = page.getByRole('menu', { name: 'Model', exact: true })
  await menu.waitFor()
  expect(await menu.getByRole('menuitem', { name: /effort/i }).count()).toBe(0)
  await menu.getByRole('menuitem', { name: /^Model/u }).click()
  await page.getByRole('menuitemradio', { name: 'Second model', exact: true }).click()
  await page.getByRole('button', { name: 'Select model, current Second model', exact: true }).waitFor()

  const draft = 'Keep this draft when the model changes.'
  const editor = page.locator('[data-composer-input]')
  await writeComposerDraft(page, editor, draft)
  await setModels([assigned])

  const recover = page.getByRole('button', { name: 'Select model', exact: true })
  await recover.click()
  await menu.waitFor()
  const available = menu.getByRole('menuitemradio', { name: 'Assigned model', exact: true })
  await available.waitFor()
  expect(await menu.getByRole('menuitemradio', { name: 'Second model', exact: true }).count()).toBe(0)
  expect(await editor.innerText()).toBe(draft)
  await available.click()
  await fixed.waitFor()
  expect(await fixed.isDisabled()).toBe(true)
  expect(await editor.innerText()).toBe(draft)
  expect(tripwire.pageErrors).toEqual([])
}, 60_000)
