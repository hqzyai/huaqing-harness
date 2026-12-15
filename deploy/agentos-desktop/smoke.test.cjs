/** Electron end-to-end smoke with loopback employee, identity-provider and WebSocket fixtures. */
'use strict'

const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs/promises')
const http = require('node:http')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')

const harness = process.env.HARNESS_ROOT || path.resolve(__dirname, '../..')
const fromWeb = createRequire(path.join(harness, 'apps/web/package.json'))
const fromDesktop = createRequire(path.join(harness, 'apps/desktop/package.json'))
const { _electron } = fromWeb('playwright')
const { WebSocketServer } = fromDesktop('ws')
const executablePath = process.env.ELECTRON_EXECUTABLE || fromDesktop('electron')

async function listen(t, handle) {
  const server = http.createServer(handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  return { server, origin: 'http://127.0.0.1:' + server.address().port }
}

function redirect(response, location, headers = {}) {
  response.writeHead(302, { Location: location, ...headers }).end()
}

function html(response, body) {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  response.end('<!doctype html><html lang="en"><meta charset="utf-8"><body>' + body + '</body></html>')
}

test('employee login, workspace, restart and deployment switch through Electron', { timeout: 120_000 }, async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'agentos-desktop-smoke-'))
  let electron
  t.after(async () => {
    if (electron) await electron.close()
    await fs.rm(profile, { recursive: true, force: true })
  })

  async function waitForOverlay(expected) {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const showing = await electron.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(win => win.contentView.children.some(view =>
          view.webContents?.getURL().includes('/loading.html'))))
      if (showing === expected) return
      await delay(50)
    }
    assert.fail('Expected loading overlay visibility: ' + expected)
  }

  const signedIn = request => (request.headers.cookie ?? '').split('; ').includes('fixture_employee=employee')
  const replacement = await listen(t, (request, response) => html(response,
    '<h1>' + (signedIn(request) ? 'Unexpected existing session' : 'Independent workspace') + '</h1>'))
  const identity = await listen(t, (request, response) => {
    if (request.url === '/session' && request.method === 'POST') {
      redirect(response, employee.origin + '/callback')
    } else {
      html(response, '<h1>Fixture employee login</h1><form method="post" action="/session"><button>Sign in</button></form>')
    }
  })
  const employee = await listen(t, (request, response) => {
    switch (request.url) {
      case '/client':
        if (!/^[\x20-\x7e]+$/u.test(request.headers['user-agent'])) {
          response.writeHead(400).end('Invalid HTTP User-Agent')
          return
        }
        redirect(response, signedIn(request) ? '/workspace' : identity.origin + '/login')
        return
      case '/callback':
        redirect(response, '/workspace', { 'Set-Cookie': 'fixture_employee=employee; HttpOnly; SameSite=Lax; Path=/; Max-Age=600' })
        return
      case '/workspace':
        if (!signedIn(request)) { redirect(response, '/client'); return }
        html(response, `
          <h1>Employee workspace</h1>
          <output id="socket"></output>
          <button id="instance">Open instance</button>
          <button id="external">Open second deployment</button>
          <output id="result"></output>
          <script>
            new WebSocket('ws://' + location.host + '/events').onmessage = event => {
              document.querySelector('#socket').textContent = event.data
            }
            document.querySelector('#instance').onclick = () => {
              const child = window.open('about:blank', '_blank')
              if (child) setTimeout(() => { child.location.href = '/instance' }, 0)
            }
            document.querySelector('#external').onclick = () => {
              const popup = window.open('${replacement.origin}/client', '_blank')
              document.querySelector('#result').textContent = popup === null ? 'Blocked' : 'Opened'
            }
          </script>`)
        return
      case '/slow':
        html(response, '<div id="root"></div>')
        return
      case '/instance':
        html(response, '<h1>' + (signedIn(request) ? 'Employee instance' : 'Session missing') + '</h1>')
        return
      default:
        response.writeHead(404).end()
    }
  })
  const sockets = new WebSocketServer({ server: employee.server, path: '/events' })
  sockets.on('connection', (socket, request) => {
    socket.send(signedIn(request) ? 'Connected as employee' : 'Session missing')
    socket.close()
  })
  t.after(() => sockets.close())

  async function launch() {
    electron = await _electron.launch({
      executablePath, chromiumSandbox: true,
      args: ['--user-data-dir=' + profile, path.join(__dirname, 'main.cjs')],
    })
    const userData = await electron.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(await fs.realpath(userData), await fs.realpath(profile))
    return electron.firstWindow()
  }

  async function save(settings, origin, trustedOrigins) {
    await settings.getByLabel('员工工作台地址').fill(origin + '/client')
    if (!await settings.locator('details').evaluate(element => element.open)) {
      await settings.locator('summary').click()
    }
    await settings.getByLabel('登录与网关来源').fill(trustedOrigins.join('\n'))
    const opened = electron.waitForEvent('window')
    // The settings window closes as the workspace opens.
    await settings.getByRole('button', { name: '进入工作台' }).click({ noWaitAfter: true })
    return opened
  }

  const settings = await launch()
  const page = await save(settings, employee.origin, [identity.origin])
  await page.getByRole('heading', { name: 'Fixture employee login' }).waitFor()
  assert.equal(await page.evaluate(() => typeof window.agentosSetup), 'undefined')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('Connected as employee').waitFor()
  const popup = electron.waitForEvent('window')
  await page.getByRole('button', { name: 'Open instance' }).click()
  const instance = await popup
  await instance.getByRole('heading', { name: 'Employee instance' }).waitFor()
  await instance.close()
  await page.getByRole('button', { name: 'Open second deployment' }).click()
  await page.getByText('Blocked', { exact: true }).waitFor()
  await page.goto(employee.origin + '/slow')
  await waitForOverlay(true)
  await page.evaluate(() => { document.getElementById('root').textContent = 'Workspace ready' })
  await waitForOverlay(false)
  await electron.close()
  electron = undefined

  const restored = await launch()
  await restored.getByText('Connected as employee').waitFor()
  const openSettings = electron.waitForEvent('window')
  await electron.evaluate(({ Menu }) => {
    const appMenu = Menu.getApplicationMenu()
    const settingsItem = appMenu.items[0].submenu.items.find(item => item.label === '连接设置…')
    settingsItem.click()
  })
  const edit = await openSettings
  await edit.waitForFunction(() => !document.querySelector('fieldset').disabled)
  assert.equal(await edit.getByLabel('员工工作台地址').inputValue(), employee.origin + '/client')
  assert.equal(await edit.getByLabel('登录与网关来源').inputValue(), identity.origin)
  const switched = await save(edit, replacement.origin, [])
  await switched.getByRole('heading', { name: 'Independent workspace' }).waitFor()
})
