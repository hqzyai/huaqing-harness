/** The built employee home and Settings use the same-origin AgentOS Dashboard endpoint. */
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot, startWithSessionPanelHidden, writeComposerDraft } from './support.ts'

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
  await page.getByRole('button', { name: /^Employee menu/u }).click()
  await page.getByRole('menuitem', { name: 'Personal settings', exact: true }).click()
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
  await composer.getByRole('status').filter({ hasText: approaching }).waitFor()
  expect(await composer.locator('[data-composer-input]').isVisible()).toBe(true)
  status = 503
  await openPersonalCenter(page)
  const panel = page.getByRole('region', { name: 'Personal center', exact: true })
  const retry = panel.getByRole('button', { name: 'Retry', exact: true })
  await panel.getByRole('alert').getByText('The personal center is temporarily unavailable.', { exact: true }).waitFor()
  status = 200
  budget = { ...budget, used_budget: 40, remaining_budget: 0, usage_ratio: 1 }
  await retry.click()
  await panel.getByText('Operations team', { exact: true }).waitFor()
  expect(await page.getByText('employee@example.test', { exact: true }).isVisible()).toBe(true)
  const reached = 'You’ve reached your monthly budget limit. Contact your administrator if you need a higher limit.'
  await panel.getByRole('status').filter({ hasText: reached }).waitFor()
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
  expect(await composer.getByRole('button', { name: 'View usage', exact: true }).count()).toBe(0)
  await openPersonalCenter(page)
  await panel.getByRole('alert')
    .getByText('Your workspace session has expired. Reopen the workspace from the AgentOS employee portal.', { exact: true }).waitFor()
  expect(await page.getByText('employee@example.test', { exact: true }).count()).toBe(0)
  expect(requests).toBe(7)
  expect(tripwire.pageErrors).toEqual([])
}, 60_000)

/** Check the horizontal bounds and complete text of one rendered employee control. */
async function fitsEmployeeViewport(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return bounds.width > 0 && bounds.left >= -1 && bounds.right <= document.documentElement.clientWidth + 1
      && element.scrollWidth <= element.clientWidth + 1
  })
}

it.skipIf(webSnapshotMode() === 'record')('opens Personal center from the composer budget notice and restores focus and the draft', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, locale: 'en-US', hasTouch: true, reducedMotion: 'reduce',
  })
  onTestFinished(() => context.close())
  const page = await context.newPage()
  await startWithSessionPanelHidden(page)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'web-e2e-agentos-employee-narrow'))

  const email = 'international.infrastructure.operations@example.test'
  const department = 'Infrastructure, Access Governance and Workplace Operations'
  const approaching = 'You’ve used at least 95% of your monthly budget.'
  const endpoint = new URL('api/agentos/me', scaffold.baseUrl)
  await page.route(endpoint.href, async (route) => {
    await route.fulfill({ json: {
      ...personalCenter,
      user: { ...personalCenter.user, email },
      department: { ...personalCenter.department, name: department },
      budget: { ...personalCenter.budget, used_budget: 38, remaining_budget: 2, usage_ratio: 0.95 },
    } })
  })
  const composer = page.locator('[data-composer-seat]')
  const input = composer.locator('[data-composer-input]')
  const card = composer.locator('[data-composer-card]')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const section = dialog.getByRole('region', { name: 'Personal center', exact: true })
  const selectSection = dialog.getByRole('button', { name: 'Personal center', exact: true })
  const viewUsage = composer.getByRole('button', { name: 'View usage', exact: true })
  const notice = composer.locator('[data-composer-budget]')
  const draft = 'Keep this unsent draft while checking usage.'
  const screenshots = process.env.DSH_EMPLOYEE_UI_SCREENSHOTS
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  const drawer = page.locator('[data-sidebar-drawer]')
  await drawer.waitFor({ state: 'attached' })
  if (await drawer.getAttribute('data-sidebar-collapsed') === null) {
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
  }
  await page.locator('[data-sidebar-drawer][data-sidebar-collapsed]').waitFor({ state: 'attached' })
  await writeComposerDraft(page, input, draft)

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await notice.getByRole('status').filter({ hasText: approaching }).waitFor()
    await viewUsage.waitFor()
    expect(await fitsEmployeeViewport(notice)).toBe(true)
    expect(await fitsEmployeeViewport(viewUsage)).toBe(true)
    expect(await fitsEmployeeViewport(input)).toBe(true)
    const noticeBounds = await notice.boundingBox()
    const cardBounds = await card.boundingBox()
    if (noticeBounds === null || cardBounds === null) throw new Error('The budget notice and composer card must be visible')
    expect(Math.abs(noticeBounds.x - cardBounds.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(noticeBounds.x + noticeBounds.width - cardBounds.x - cardBounds.width)).toBeLessThanOrEqual(1)
    expect(noticeBounds.y + noticeBounds.height).toBeLessThanOrEqual(cardBounds.y)
    if (screenshots !== undefined) await page.screenshot({ path: join(screenshots, `employee-home-${colorScheme}.png`) })

    await viewUsage.press('Enter')
    await dialog.waitFor()
    await expect.poll(() => selectSection.getAttribute('aria-current')).toBe('true')
    expect(await section.getByRole('button', { name: 'View usage', exact: true }).count()).toBe(0)
    expect(await dialog.getByRole('button', { name: 'Models', exact: true }).count()).toBe(0)
    const address = section.getByText(email, { exact: true })
    const group = section.getByText(department, { exact: true })
    await group.waitFor()
    await section.getByRole('heading', { name: 'Monthly budget', exact: true }).waitFor()
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await expect.poll(() => fitsEmployeeViewport(address)).toBe(true)
      expect(await fitsEmployeeViewport(group)).toBe(true)
      expect(await fitsEmployeeViewport(section.locator('[data-reached]'))).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    if (screenshots !== undefined) await page.screenshot({ path: join(screenshots, `employee-settings-${colorScheme}.png`) })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await expect.poll(() => viewUsage.evaluate(button => button === document.activeElement)).toBe(true)
    expect(await input.textContent()).toBe(draft)
  }
  expect(tripwire.pageErrors).toEqual([])
}, 60_000)

it.skipIf(webSnapshotMode() === 'record')('opens the employee account menu and signs out through A', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.route('**/web/api/agentos/me', route => route.fulfill({ json: personalCenter }))
  const logout = new URL('../../../auth/logout', scaffold.baseUrl)
  expect(logout.pathname).toBe('/api/auth/logout')
  let attempts = 0
  await page.route(logout.href, (route) => {
    expect(route.request().method()).toBe('POST')
    return route.fulfill(++attempts === 1 ? { status: 503 } : { json: { status: 'ok' } })
  })
  await page.route('**/app/login', route => route.fulfill({ contentType: 'text/html', body: '<title>Employee login</title>' }))
  await page.goto(scaffold.authenticatedUrl)
  const account = page.getByRole('button', { name: 'Employee menu · Test employee', exact: true })
  const department = account.getByText('Operations team', { exact: true })
  await department.waitFor()
  const refresh = Promise.withResolvers<undefined>()
  const endpoint = new URL('api/agentos/me', scaffold.baseUrl)
  await page.route(endpoint.href, async (route) => {
    await refresh.promise
    await route.fulfill({ json: { ...personalCenter, budget: {
      ...personalCenter.budget, used_budget: 10, remaining_budget: 30, usage_ratio: 0.25,
    } } })
  }, { times: 1 })
  const menu = page.getByRole('menu')
  try {
    await Promise.all([page.waitForRequest(endpoint.href), department.click()])
    await menu.waitFor()
    const screenshots = process.env.DSH_EMPLOYEE_UI_SCREENSHOTS
    if (screenshots !== undefined) await page.screenshot({ path: join(screenshots, 'employee-menu-refresh.png') })
    expect(await department.isVisible()).toBe(true)
    expect(await menu.getByRole('menuitem', { name: /Monthly usage.*7.50.*40.00/u }).isVisible()).toBe(true)
    const expected = fileURLToPath(new URL('./expected/agentos-employee-menu.expected.md', import.meta.url))
    await compareOrRefreshGolden(expected, await menu.ariaSnapshot(), webSnapshotMode())
  } finally {
    refresh.resolve(undefined)
  }
  await menu.getByRole('menuitem', { name: /Monthly usage.*10.00.*40.00/u }).waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await expect.poll(() => account.evaluate(button => button === document.activeElement)).toBe(true)
  await account.press('Enter')
  await menu.waitFor()
  await page.getByText('Hello, Test employee', { exact: true }).click()
  await menu.waitFor({ state: 'hidden' })
  await account.click()
  await menu.getByRole('menuitem', { name: /Keyboard shortcuts/u }).click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await account.click()
  await page.getByRole('menuitem', { name: /Monthly usage/u }).click()
  await page.getByRole('region', { name: 'Personal center' }).waitFor()
  await page.keyboard.press('Escape')
  await account.click()
  await menu.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.getByRole('alert').filter({ hasText: 'Could not sign out' }).waitFor()
  await account.click()
  await menu.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.waitForURL('**/app/login')
  expect(attempts).toBe(2)
}, 90_000)

it.skipIf(webSnapshotMode() === 'record')('reveals the end of a long sidebar department on hover and keyboard focus', async () => {
  const scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY, publicMount: { prefix: MOUNT } })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let name = 'Example organization · Engineering and operations team'
  await page.route('**/web/api/agentos/me', route => route.fulfill({ json: {
    ...personalCenter, department: { ...personalCenter.department, name },
  } }))
  await page.goto(scaffold.authenticatedUrl)
  const account = page.getByRole('button', { name: 'Employee menu · Test employee', exact: true })
  const bounds = () => account.getByText(name, { exact: true }).evaluate((element) => {
    const text = document.createRange()
    text.selectNodeContents(element)
    const { left, right } = text.getBoundingClientRect()
    return { left, right, size: parseFloat(getComputedStyle(element).fontSize) }
  })
  const start = await bounds()
  const end = start.left + 14 * start.size
  const tailOffset = async () => Math.abs((await bounds()).right - end)
  expect(start.right).toBeGreaterThan(end)
  await account.hover()
  await expect.poll(tailOffset).toBeLessThan(1)
  await page.mouse.move(500, 200)
  await expect.poll(async () => (await bounds()).left).toBe(start.left)
  await page.keyboard.press('Tab')
  await account.focus()
  await expect.poll(tailOffset).toBeLessThan(1)
  name = 'Example organization · Product engineering'
  await account.press('Enter')
  await page.getByRole('menu').waitFor()
  await expect.poll(tailOffset).toBeLessThan(1)
}, 60_000)
