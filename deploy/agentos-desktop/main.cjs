/** Desktop host for the AgentOS employee Web entry and first-run connection settings. */
'use strict'

const { app, BrowserWindow, dialog, ipcMain, Menu, session, WebContentsView } = require('electron')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { parseDeployment, allowsNavigation } = require('./policy.cjs')

app.setName('华清工作台')
const setupURL = pathToFileURL(path.join(__dirname, 'setup.html')).href
const localFile = path.join(app.getPath('userData'), 'connection.json')
const managedFile = path.join(process.resourcesPath, 'deployment.json')
const preferences = { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false }
let deployment
let managed = false
let workspace
let settings
const guests = new Set()

function readSettings(file) {
  try {
    return parseDeployment(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

function settingsData(value) {
  if (!value) return { entryUrl: '', trustedOrigins: [] }
  return { entryUrl: value.entryUrl, trustedOrigins: [...value.origins].filter(origin => origin !== new URL(value.entryUrl).origin) }
}

function isSetupSender(event) {
  const frame = event.senderFrame
  return settings && !settings.isDestroyed() && event.sender === settings.webContents
    && frame && frame === settings.webContents.mainFrame && frame.url === setupURL
}

function openSettings() {
  if (managed) return
  if (settings) {
    settings.focus()
    return
  }
  settings = new BrowserWindow({
    title: '连接设置', width: 640, height: 600, minWidth: 400, minHeight: 420,
    webPreferences: { ...preferences, partition: 'agentos-setup', preload: path.join(__dirname, 'setup-preload.cjs') },
  })
  settings.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  settings.webContents.on('will-navigate', event => event.preventDefault())
  settings.on('closed', () => { settings = undefined })
  void settings.loadURL(setupURL).catch(() => dialog.showErrorBox('连接设置无法打开', '请重新安装华清工作台。'))
}

function workspaceWindowOptions(webSession) {
  return {
    title: '华清工作台', width: 1200, height: 800, minWidth: 480, minHeight: 400,
    webPreferences: {
      ...preferences, session: webSession, devTools: !app.isPackaged,
      preload: path.join(__dirname, 'workspace-preload.cjs'),
    },
  }
}

// The HTTP response can finish long before Harness mounts its first visible UI.
function watchFirstPaint(win) {
  const contents = win.webContents
  let timer
  let overlay
  let committed = false

  function resize() {
    const { width, height } = win.getContentBounds()
    overlay.setBounds({ x: 0, y: 0, width, height })
  }

  function dismiss() {
    clearTimeout(timer)
    if (!overlay) return
    win.off('resize', resize)
    if (!win.isDestroyed()) win.contentView.removeChildView(overlay)
    if (!overlay.webContents.isDestroyed()) overlay.webContents.close()
    overlay = undefined
  }

  function show() {
    const view = new WebContentsView({ webPreferences: { ...preferences, partition: 'agentos-loading' } })
    overlay = view
    const local = view.webContents
    const loadingURL = pathToFileURL(path.join(__dirname, 'loading.html')).href
    local.setWindowOpenHandler(() => ({ action: 'deny' }))
    local.on('will-navigate', event => {
      event.preventDefault()
      if (view !== overlay) return
      if (event.url === loadingURL + '?retry') goHome()
      if (event.url === setupURL) openSettings()
    })
    win.contentView.addChildView(view)
    win.on('resize', resize)
    resize()
    void local.loadURL(managed ? loadingURL + '#managed' : loadingURL).catch(error => {
      if (overlay === view) dismiss()
    })
  }

  contents.on('did-start-navigation', event => {
    if (!event.isMainFrame || event.isSameDocument) return
    committed = false
    dismiss()
    timer = setTimeout(show, 500)
  })
  contents.on('did-navigate', () => { committed = true })
  contents.ipc.on('agentos:painted', event => {
    if (committed && event.senderFrame === contents.mainFrame) dismiss()
  })
  contents.on('did-stop-loading', () => {
    if (!committed) dismiss()
  })
  contents.on('did-fail-load', (_event, code, _reason, _url, main) => {
    if (main && code !== -3) dismiss()
  })
  contents.on('render-process-gone', dismiss)
  win.once('closed', dismiss)
}

function guardWindow(win, value) {
  const contents = win.webContents
  let showing = false

  async function showProblem(detail) {
    if (showing || win.isDestroyed() || !guests.has(win)) return
    showing = true
    try {
      const buttons = managed ? ['返回员工入口', '关闭提示'] : ['返回员工入口', '连接设置', '关闭提示']
      const result = await dialog.showMessageBox(win, {
        type: 'warning', title: '华清工作台', message: '无法打开工作台页面', detail,
        buttons, cancelId: buttons.length - 1, defaultId: 0, noLink: true,
      })
      if (!guests.has(win)) return
      if (result.response === 0) setImmediate(goHome)
      else if (!managed && result.response === 1) openSettings()
    } catch (error) {
      if (!win.isDestroyed()) dialog.showErrorBox('工作台连接失败', '请从应用菜单重新打开员工入口。')
    } finally {
      showing = false
    }
  }

  function checkNavigation(event) {
    if (!event.isMainFrame || allowsNavigation(event.url, value)) return
    event.preventDefault()
    const target = URL.parse(event.url)
    const origin = target && ['http:', 'https:'].includes(target.protocol) ? target.origin : ''
    void showProblem('此地址未获准在客户端内打开。请与管理员核对工作台和单点登录服务地址。' + (origin ? '\n' + origin : ''))
  }

  guests.add(win)
  win.on('closed', () => guests.delete(win))
  contents.on('will-frame-navigate', checkNavigation)
  contents.on('will-redirect', checkNavigation)
  contents.on('will-attach-webview', event => event.preventDefault())
  contents.setWindowOpenHandler(({ url }) => {
    if (url !== 'about:blank' && !allowsNavigation(url, value)) return { action: 'deny' }
    return { action: 'allow', overrideBrowserWindowOptions: workspaceWindowOptions(contents.session) }
  })
  contents.on('did-create-window', child => guardWindow(child, value))
  contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) void showProblem('请检查网络和员工入口地址。使用 HTTPS 时，请确认系统信任服务端证书。网络错误码 ' + code)
  })
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') void showProblem('工作台页面意外关闭。可以重新打开员工入口。')
  })
}

function goHome() {
  if (!deployment) {
    openSettings()
    return
  }
  if (!workspace) {
    const key = createHash('sha256').update(new URL(deployment.entryUrl).origin).digest('hex')
    const webSession = session.fromPartition('persist:agentos-' + key)
    // AgentOS forwards User-Agent to the runtime as an ASCII HTTP header. Electron
    // includes the localized product name in its default application token.
    const agent = app.userAgentFallback.split(' ').filter(token => /^[\x21-\x7e]+$/u.test(token)).join(' ')
    webSession.setUserAgent(agent)
    webSession.setPermissionCheckHandler(() => false)
    webSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    workspace = new BrowserWindow(workspaceWindowOptions(webSession))
    guardWindow(workspace, deployment)
    watchFirstPaint(workspace)
    workspace.on('closed', () => { workspace = undefined })
  }
  workspace.focus()
  // did-fail-load reports network and certificate failures. Chromium also rejects
  // the load promise when the employee page replaces itself during startup.
  void workspace.loadURL(deployment.entryUrl).catch(error => {
    // did-fail-load handles display after Chromium has settled the navigation.
  })
}

function installMenu() {
  const items = [
    { label: '打开员工入口', accelerator: 'CmdOrCtrl+Shift+H', click: goHome },
    ...(managed ? [] : [{ label: '连接设置…', accelerator: 'CmdOrCtrl+,', click: openSettings }]),
    { type: 'separator' }, { role: 'quit', label: '退出华清工作台' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '华清工作台', submenu: items }, { role: 'editMenu' }, { role: 'viewMenu', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' },
    ] }, { role: 'windowMenu' },
  ]))
}

function start() {
  try {
    if (app.isPackaged) deployment = readSettings(managedFile)
    managed = Boolean(deployment)
  } catch (error) {
    dialog.showErrorBox('部署配置无效', '请联系管理员检查安装包中的 deployment.json。')
    app.quit()
    return
  }
  if (!managed) {
    try { deployment = readSettings(localFile) } catch (error) {
      dialog.showErrorBox('无法读取连接设置', '请重新填写员工工作台地址。')
    }
  }
  ipcMain.handle('agentos:setup-read', event => {
    if (!isSetupSender(event)) throw new Error('Unexpected settings request')
    return settingsData(deployment)
  })
  ipcMain.handle('agentos:setup-save', (event, input) => {
    if (managed || !isSetupSender(event)) throw new Error('Unexpected settings request')
    let next
    try { next = parseDeployment(input) } catch (error) {
      return { ok: false, message: '请使用 HTTPS 地址或内网 IP、本机回环的 HTTP 地址。入口不能含账号、密码、查询参数或片段。其他来源只填协议、主机和端口。' }
    }
    const temp = localFile + '.' + randomUUID()
    try {
      fs.mkdirSync(path.dirname(localFile), { recursive: true })
      fs.writeFileSync(temp, JSON.stringify(settingsData(next)) + '\n', { flag: 'wx', mode: 0o600, flush: true })
      fs.renameSync(temp, localFile)
    } catch (error) {
      try { fs.rmSync(temp, { force: true }) } catch (cleanupError) {
        // A read-only or unavailable volume can also prevent temporary file cleanup.
      }
      return { ok: false, message: '连接设置保存失败。请检查用户配置目录的写入权限和磁盘空间，然后重试。' }
    }
    deployment = next
    setImmediate(() => {
      for (const win of guests) win.destroy()
      goHome()
      settings?.close()
    })
    return { ok: true }
  })
  installMenu()
  goHome()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) goHome()
  })
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const win = settings ?? workspace
    if (!win) {
      if (app.isReady()) goHome()
      return
    }
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  void app.whenReady().then(start)
} else {
  app.quit()
}
