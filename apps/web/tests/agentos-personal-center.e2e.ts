/** The built employee home and Settings use the same-origin AgentOS Dashboard endpoint. */
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { launchWebScaffold, watchConsole, webSnapshotMode } from './scaffold.ts'
import { newEnglishPage, openSettings, saveFailureShot } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./agentos-personal-center.overlay.yml', import.meta.url))
const MOUNT = '/api/agent-instances/employee-instance/web/'

const personalCenter = {
  contract_version: 1,
  user: { id: 'employee-a', display_name: 'Test employee', email: 'employee@example.test' },
  organization: { id: 'org-a', name: 'Example organization' },
  department: { id: 'team-a', name: 'Operations team', path: '/Operations team' },
  role: 'member',
  budget: {
    currency: 'CNY',
    period: '2026-12',
    monthly_budget: 40,
    used_budget: 7.5,
    remaining_budget: 32.5,
    usage_ratio: 0.1875,
    reset_at: '2026-12-31T16:00:00+00:00',
  },
}

/** Open the contributed section through the real Settings navigation. */
async function openPersonalCenter(page: Page): Promise<void> {
  await openSettings(page, 'en')
  await page.getByRole('button', { name: 'Personal center', exact: true }).click()
}

it.skipIf(webSnapshotMode() === 'record')('greets the employee, reports monthly budget limits, and handles unavailable profile data', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-personal-center'))

  const endpoint = new URL('api/agentos/me', scaffold.baseUrl)
  expect(endpoint.pathname).toBe(`${MOUNT}api/agentos/me`)
  let requests = 0
  let status = 200
  let budget = { ...personalCenter.budget, used_budget: 38, remaining_budget: 2, usage_ratio: 0.95 }
  await page.context().addCookies([{
    name: 'agentos_dashboard_session',
    value: 'dashboard-fixture',
    domain: endpoint.hostname,
    path: MOUNT,
    httpOnly: true,
  }])
  await page.route(endpoint.href, async (route) => {
    requests++
    const headers = await route.request().allHeaders()
    expect(headers.authorization).toBeUndefined()
    expect(headers.cookie).toContain('agentos_dashboard_session=dashboard-fixture')
    await route.fulfill({ status, json: status === 200 ? { ...personalCenter, budget } : {}, headers: { 'cache-control': 'no-store' } })
  })

  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  const composer = page.locator('[data-composer-seat]')
  await composer.getByText('Hello, Test employee', { exact: true }).waitFor()
  const approaching = 'You’ve used at least 95% of your monthly budget.'
  await composer.getByRole('status').getByText(approaching).waitFor()
  expect(await composer.locator('[data-composer-input]').isVisible()).toBe(true)
  status = 503
  await openPersonalCenter(page)
  const panel = page.getByRole('region', { name: 'Personal center', exact: true })
  const retry = panel.getByRole('button', { name: 'Retry', exact: true })
  await panel.getByRole('alert').getByText('The personal center is temporarily unavailable.', { exact: true }).waitFor()
  status = 200
  budget = { ...budget, used_budget: 40, remaining_budget: 0, usage_ratio: 1 }
  await retry.click()
  await page.getByText('Operations team', { exact: true }).waitFor()
  expect(await page.getByText('employee@example.test', { exact: true }).isVisible()).toBe(true)
  const reached = 'You’ve reached your monthly budget limit. Contact your administrator if you need a higher limit.'
  await panel.getByRole('status').getByText(reached).waitFor()
  expect(await panel.getByText(/40[.,]00/u).count()).toBeGreaterThan(0)

  status = 401
  const [expiredGreeting] = await Promise.all([
    page.waitForResponse(response => response.url() === endpoint.href),
    page.reload({ waitUntil: 'load' }),
  ])
  expect(expiredGreeting.status()).toBe(401)
  await composer.getByText('Huaqing Harness', { exact: true }).waitFor()
  expect(await composer.getByText('Hello, Test employee', { exact: true }).count()).toBe(0)
  expect(await composer.getByText(approaching).count()).toBe(0)
  await openPersonalCenter(page)
  await panel.getByRole('alert')
    .getByText('Your workspace session has expired. Reopen the workspace from the AgentOS employee portal.', { exact: true }).waitFor()
  expect(await page.getByText('employee@example.test', { exact: true }).count()).toBe(0)
  expect(requests).toBe(5)
  expect(tripwire.pageErrors).toEqual([])
}, 60_000)
