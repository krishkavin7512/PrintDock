import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell, type IpcMainInvokeEvent } from 'electron'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { AppSettings, PrinterDeviceSettingsPatch, SaveScanRequest } from '@shared/types'
import { PrinterMonitor } from './printer/monitor'
import { cancelJob, getJobs, identify } from './printer/ipp-client'
import { discoverPrinters } from './printer/discovery'
import {
  cancelPrinterJob, closePrinterSession, getDeviceSettings, getWebInfo, openDriverMaintenance, openPrinterWebPage,
  printerLogin, printerLoginState, printerLogout, runPrinterJob, setDeviceSettings
} from './printer/rui'
import { addTiming, clearHistory, currentUser, getHistory, getInkSamples, getSettings, getTimings, recordInk, updateSettings } from './store'
import { clearDraft, loadDraft, putDraftImage, writeDraftManifest, type DraftManifest } from './services/drafts'
import type { TimingSample } from '@shared/estimate'
import { deliver, evaluate, onNotificationClick } from './services/notify'
import { cancelScan, saveScan, startScan, type StartScan } from './services/scan'
import { detectOrientation, recognizeText } from './services/pdf'
import { convertToPdf, OFFICE_EXTENSIONS } from './services/office'
import { abortPrint, appendPrint, beginPrint, finishPrint, type PrintBegin } from './services/print'
import { createTray, trayIconPath, updateTray, type TrayActions } from './tray'
import { initUpdater } from './updater'

// The development build gets its own taskbar identity so Windows never caches Electron's icon for the real app.
app.setAppUserModelId(app.isPackaged ? 'in.kavinkrish.printdock' : 'in.kavinkrish.printdock.dev')
if (!app.requestSingleInstanceLock()) app.quit()

const startHidden = process.argv.includes('--hidden')
let win: BrowserWindow | null = null
let quitting = false
const settings = (): AppSettings => getSettings()
const monitor = new PrinterMonitor(settings().printerHost)

const send = (event: string, payload?: unknown): void => {
  if (win && !win.isDestroyed()) win.webContents.send(`event:${event}`, payload)
}

/* ------------------------------------------------------------------ window */

function overlayColors(): { color: string; symbolColor: string; height: number } {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: dark ? '#14181c' : '#f4f6f6', symbolColor: dark ? '#e6ebee' : '#1a2329', height: 40 }
}

function appIconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(app.getAppPath(), 'build', 'icon.ico')
}

function createWindow(show: boolean): BrowserWindow {
  const w = new BrowserWindow({
    width: 1220, height: 800, minWidth: 940, minHeight: 620,
    show: false,
    title: 'PrintDock',
    // Set explicitly so the taskbar shows PrintDock's icon, not Electron's.
    icon: appIconPath(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14181c' : '#f4f6f6',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayColors(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  w.once('ready-to-show', () => { if (show) w.show() })
  w.on('show', () => monitor.setFast(true))
  w.on('hide', () => monitor.setFast(false))
  w.on('close', (e) => {
    if (!quitting && settings().closeToTray) { e.preventDefault(); w.hide() }
  })
  w.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://localhost') && !url.startsWith('file:')) { e.preventDefault(); void shell.openExternal(url) } })
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void w.loadFile(join(__dirname, '../renderer/index.html'))
  return w
}

function showWindow(page?: string): void {
  if (!win || win.isDestroyed()) win = createWindow(true)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (page) send('navigate', page)
}

nativeTheme.on('updated', () => win?.setTitleBarOverlay(overlayColors()))

/* ------------------------------------------------------------------ monitor */

const trayActions: TrayActions = {
  open: (page) => showWindow(page),
  scan: () => showWindow('scan:start'),
  print: () => void pickAndSendFiles(),
  identify: () => void identifyPrinter(),
  quit: () => { quitting = true; app.quit() }
}

monitor.on('status', (s, prev) => {
  send('status', s)
  updateTray(s, trayActions)
  if (s.reachable) void recordInk(Object.fromEntries(s.markers.map((m) => [m.name, m.level])))
  const alerts = evaluate(prev?.updatedAt && prev.model ? prev : null, s, settings())
  for (const a of alerts) void deliver(settings(), a, s)
})
monitor.on('capabilities', (c) => send('capabilities', c))

async function identifyPrinter(): Promise<void> {
  const actions = monitor.caps?.identifyActions?.length ? monitor.caps.identifyActions : ['flash', 'sound']
  await identify(monitor.host, actions)
}

async function pickAndSendFiles(): Promise<void> {
  showWindow('print')
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: FILE_FILTERS })
  if (!r.canceled && r.filePaths.length) send('open-files', r.filePaths)
}

/* ------------------------------------------------------------------ files */

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']
const FILE_FILTERS = [
  { name: 'Printable files', extensions: ['pdf', ...IMAGE_EXT.map((e) => e.slice(1)), ...OFFICE_EXTENSIONS.map((e) => e.slice(1))] },
  { name: 'All files', extensions: ['*'] }
]

async function openFile(path: string): Promise<{ path: string; name: string; kind: 'pdf' | 'image' | 'office' | 'unsupported'; bytes: Uint8Array | null }> {
  const ext = extname(path).toLowerCase()
  const name = basename(path)
  if (ext === '.pdf') return { path, name, kind: 'pdf', bytes: new Uint8Array(await fs.readFile(path)) }
  if (IMAGE_EXT.includes(ext)) return { path, name, kind: 'image', bytes: new Uint8Array(await fs.readFile(path)) }
  if (OFFICE_EXTENSIONS.includes(ext)) return { path, name, kind: 'office', bytes: null }
  return { path, name, kind: 'unsupported', bytes: null }
}

/* ------------------------------------------------------------------ IPC */

type Handler = (e: IpcMainInvokeEvent, ...args: never[]) => unknown
const handle = (channel: string, fn: Handler): void => { ipcMain.handle(channel, fn as (e: IpcMainInvokeEvent, ...a: unknown[]) => unknown) }

ipcMain.on('app:version', (e) => { e.returnValue = app.getVersion() })
ipcMain.on('app:user', (e) => { e.returnValue = currentUser() })

handle('printer:status', () => monitor.status)
handle('printer:capabilities', () => monitor.caps)
handle('printer:refresh', async () => { await monitor.refresh(); return monitor.status })
handle('printer:web-info', () => getWebInfo(monitor.host).catch(() => null))
handle('printer:jobs', (_e, which: 'completed' | 'not-completed') => getJobs(monitor.host, which, 50))
handle('printer:cancel-job', (_e, id: number) => cancelJob(monitor.host, id, currentUser()))
handle('printer:identify', () => identifyPrinter())
handle('printer:discover', () => discoverPrinters(4000))
handle('printer:open-web', (_e, page?: string) => openPrinterWebPage(monitor.host, page))
handle('printer:open-driver', () => openDriverMaintenance())

// Printer admin pages: login, settings and maintenance. The password arrives once and only its hash is kept.
handle('rui:state', () => printerLoginState(monitor.host))
handle('rui:login', (_e, password: string, remember: boolean) => printerLogin(monitor.host, password, remember))
handle('rui:logout', () => printerLogout(monitor.host))
handle('rui:settings', () => getDeviceSettings(monitor.host))
handle('rui:set', (_e, patch: PrinterDeviceSettingsPatch) => setDeviceSettings(monitor.host, patch))
handle('rui:job', (_e, cgi: string) => runPrinterJob(monitor.host, cgi, (p) => send('printer-job', p)))
handle('rui:cancel', () => cancelPrinterJob(monitor.host))

// Unsaved scans survive quitting and restarts.
handle('draft:put', (_e, id: string, jpeg: Uint8Array) => putDraftImage(id, jpeg))
handle('draft:manifest', (_e, m: DraftManifest) => writeDraftManifest(m))
handle('draft:load', () => loadDraft())
handle('draft:clear', () => clearDraft())

// Real job durations for the time estimates.
handle('timings:list', () => getTimings())
handle('timings:add', (_e, sample: TimingSample) => addTiming(sample))

handle('scan:start', (_e, args: StartScan) =>
  startScan(monitor.host, args, (p) => send('scan-progress', p), (p) => send('scan-page', p)))
handle('scan:cancel', () => cancelScan())
handle('scan:save', async (_e, req: SaveScanRequest) => {
  const files = await saveScan(req, settings().ocrLanguages, (p) => send('scan-progress', p))
  send('history')
  if (req.open && files[0]) void shell.openPath(files[0])
  if (settings().notify.scanDone && !win?.isFocused()) {
    void deliver(settings(), { key: 'scan', title: 'Scan saved', body: basename(files[0] ?? ''), priority: 2, tags: ['page_facing_up'] })
  }
  return files
})
handle('scan:ocr-text', (_e, jpeg: Uint8Array, dpi: number) => recognizeText(jpeg, dpi, settings().ocrLanguages))
handle('scan:orientation', (_e, jpeg: Uint8Array) => detectOrientation(jpeg))

handle('files:pick', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: FILE_FILTERS })
  return r.canceled ? [] : Promise.all(r.filePaths.map(openFile))
})
handle('files:open', (_e, paths: string[]) => Promise.all(paths.map(openFile)))
handle('files:convert-office', async (_e, path: string) => {
  const pdf = await convertToPdf(path)
  const bytes = new Uint8Array(await fs.readFile(pdf))
  void fs.rm(pdf, { force: true })
  return bytes
})
handle('files:pick-folder', async (_e, current?: string) => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: current })
  return r.canceled ? null : r.filePaths[0]
})

handle('print:begin', (_e, args: PrintBegin) => beginPrint(args))
handle('print:chunk', (_e, token: string, chunk: Uint8Array) => appendPrint(token, chunk))
handle('print:abort', (_e, token: string) => abortPrint(token))
handle('print:finish', async (_e, token: string) => {
  const id = await finishPrint(token, monitor.host, (p) => send('print-progress', p), (ok, title) => {
    send('history')
    if (settings().notify.jobDone || !ok) {
      void deliver(settings(), { key: 'job', title: ok ? 'Printed' : 'Print job did not finish', body: title, priority: ok ? 2 : 4, tags: [ok ? 'white_check_mark' : 'warning'], page: 'jobs' })
    }
  })
  send('history')
  return id
})

handle('settings:get', () => settings())
handle('settings:set', async (_e, patch: Partial<AppSettings>) => {
  const s = await updateSettings(patch)
  if (patch.printerHost) monitor.setHost(s.printerHost)
  if (patch.theme) nativeTheme.themeSource = s.theme
  if (patch.startWithWindows !== undefined) applyStartup(s)
  return s
})
handle('history:list', () => getHistory())
handle('history:clear', () => clearHistory())
handle('history:ink', () => getInkSamples())
handle('notify:test', () => deliver({ ...settings(), notify: { ...settings().notify, desktop: true } }, {
  key: 'test', title: 'PrintDock test alert', body: 'Alerts are working. This is what a low-ink warning will look like.', priority: 3, tags: ['bell']
}, monitor.status))

handle('shell:open-path', (_e, p: string) => shell.openPath(p))
handle('shell:show-in-folder', (_e, p: string) => shell.showItemInFolder(p))
handle('shell:open-external', (_e, url: string) => { if (/^https?:\/\//.test(url)) return shell.openExternal(url) })
handle('shell:copy-file', (_e, p: string) => new Promise((resolve) => {
  // Puts the file itself on the clipboard so it can be pasted into WhatsApp, Gmail or Explorer.
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:PD_FILE'],
    { env: { ...process.env, PD_FILE: p }, windowsHide: true, timeout: 10000 }, (err) => resolve(!err))
}))
handle('window:control', (_e, action: string) => {
  if (action === 'minimize') win?.minimize()
  else if (action === 'maximize') { if (win?.isMaximized()) win.unmaximize(); else win?.maximize() }
  else win?.close()
})

/* ------------------------------------------------------------------ startup */

function applyStartup(s: AppSettings): void {
  if (!app.isPackaged) return
  app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ['--hidden'] })
}

const updater = initUpdater((u) => send('update', u))
handle('update:check', () => updater.check())
handle('update:install', () => { quitting = true; updater.install() })

app.on('second-instance', (_e, argv) => {
  const files = argv.slice(1).filter((a) => !a.startsWith('-') && /\.\w{2,5}$/.test(a))
  showWindow(files.length ? 'print' : undefined)
  if (files.length) send('open-files', files)
})

app.on('before-quit', () => { quitting = true; void closePrinterSession() })
app.on('window-all-closed', () => { /* stay in the tray */ })

/** PRINTDOCK_SELFTEST=<file>: checks that OCR and orientation detection load in a packaged build, then quits. */
async function selfTest(out: string): Promise<void> {
  const lines: string[] = []
  try {
    const img = nativeImage.createFromPath(trayIconPath('tray@2x.png')).resize({ width: 400 }).toJPEG(85)
    lines.push(`ocr: ok (${JSON.stringify((await recognizeText(img, 200, 'eng')).trim().slice(0, 20))})`)
    lines.push(`orientation: ok (${JSON.stringify(await detectOrientation(img))})`)
  } catch (e) {
    lines.push(`error: ${(e as Error).stack ?? e}`)
  }
  await fs.writeFile(out, lines.join('\n'))
  app.exit(0)
}

void app.whenReady().then(async () => {
  if (process.env.PRINTDOCK_SELFTEST) { await selfTest(process.env.PRINTDOCK_SELFTEST); return }
  nativeTheme.themeSource = settings().theme
  applyStartup(settings())
  onNotificationClick((page) => showWindow(page))
  createTray(trayActions)
  win = createWindow(!startHidden)
  monitor.start()
  if (settings().autoUpdate) setTimeout(() => void updater.check(), 15000)
  // Developer screenshots for the README: PRINTDOCK_SHOTS=<folder>, then Ctrl+Shift+F12 saves the page.
  const shots = process.env.PRINTDOCK_SHOTS
  if (shots) {
    win.setContentSize(1280, 800)
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12' && input.control && input.shift) {
        void win?.webContents.capturePage().then((img) => fs.writeFile(join(shots, `shot-${Date.now()}.png`), img.toPNG()))
      }
    })
  }
  // "Open with PrintDock" on a file launches us with its path.
  const files = process.argv.slice(1).filter((a) => !a.startsWith('-') && /\.\w{2,5}$/.test(a) && !a.endsWith('.js'))
  if (files.length) win.webContents.once('did-finish-load', () => { showWindow('print'); send('open-files', files) })
})
