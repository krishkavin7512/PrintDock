import { execFile } from 'node:child_process'
import { safeStorage, shell } from 'electron'
import type {
  PrinterDeviceSettings, PrinterDeviceSettingsPatch, PrinterJobProgress, PrinterJobResult, PrinterLoginState
} from '@shared/types'
import { getPrinterLogin, setPrinterLogin } from '../store'
import { request } from './http'
import { RuiError, RuiSession, passwordHash, resultOf, xmlTag } from './rui-session'

/**
 * The printer's built-in web interface ("Remote UI"). Without logging in it
 * exposes Wi-Fi signal strength, link quality and consumable models; the
 * maintenance and settings screens sit behind the admin password.
 */
export interface WebInfo {
  signal: number | null
  linkQuality: number | null
  maintenanceCartridge: string | null
  passwordSet: boolean
}

let lastInfo: WebInfo | null = null

/** The printer's small web server sometimes answers 404 while busy, so retry and keep the last good answer. */
export async function getWebInfo(host: string): Promise<WebInfo> {
  let js = ''
  for (let attempt = 0; attempt < 3 && !js; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 700))
    const r = await request(`http://${host}/JS_MDL/model.js?ver=pd`, { timeoutMs: 6000 }).catch(() => null)
    if (r?.status === 200) js = r.body.toString('utf8')
  }
  if (!js) {
    if (lastInfo) return lastInfo
    throw new Error('The printer web page did not answer')
  }
  lastInfo = parseModelJs(js)
  return lastInfo
}

function parseModelJs(js: string): WebInfo {
  const str = (name: string): string | null => new RegExp(`var ${name}\\s*=\\s*'([^']*)'`).exec(js)?.[1] ?? null
  const num = (name: string): number | null => {
    const m = new RegExp(`var ${name}\\s*=\\s*'?(\\d+)'?`).exec(js)
    return m ? Number(m[1]) : null
  }
  return {
    signal: num('g_signal_strength'),
    linkQuality: num('g_link_quality'),
    maintenanceCartridge: str('g_cartridge_model'),
    passwordSet: num('g_password_enable') === 1
  }
}

export function openPrinterWebPage(host: string, page = 'PAGE_AAP'): Promise<void> {
  return shell.openExternal(`http://${host}/index.html?page=${page}`)
}

/** Name of the Windows print queue that uses the Canon G4080 driver, if there is one. */
function findCanonQueue(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "(Get-Printer | Where-Object { $_.DriverName -like 'Canon G4080*' } | Select-Object -First 1).Name"],
    { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? null : out.trim() || null))
  })
}

/**
 * Opens Canon's own driver window (Printing Preferences, Maintenance tab is
 * one click away) as a fallback for anything the web interface can't do.
 */
export async function openDriverMaintenance(): Promise<boolean> {
  const queue = await findCanonQueue()
  if (!queue) return false
  execFile('rundll32.exe', ['printui.dll,PrintUIEntry', '/e', '/n', queue], { windowsHide: false })
  return true
}

/* ================================================================== admin pages */

let session: RuiSession | null = null
/** Password hash kept in memory for this run only, when "remember" is off. */
let memLogin: { host: string; hash: string } | null = null
let lastError: string | undefined

const canRemember = (): boolean => safeStorage.isEncryptionAvailable()
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function savedHash(host: string): string | null {
  const l = getPrinterLogin()
  if (!l || l.host !== host || !l.secret || !canRemember()) return null
  try { return safeStorage.decryptString(Buffer.from(l.secret, 'base64')) } catch { return null }
}

function pinnedFor(host: string): string | null {
  const l = getPrinterLogin()
  return l && l.host === host && l.fingerprint ? l.fingerprint : null
}

const hashFor = (host: string): string | null => (memLogin?.host === host ? memLogin.hash : null) ?? savedHash(host)

export function printerLoginState(host: string): PrinterLoginState {
  return { loggedIn: !!hashFor(host), remembered: !!savedHash(host), canRemember: canRemember(), error: lastError }
}

/** Logs in with the password the user typed. Only its SHA-256 is kept, never the password. */
export async function printerLogin(host: string, password: string, remember: boolean): Promise<PrinterLoginState> {
  if (!password) throw new RuiError('Type the printer password.', 'bad-password')
  const hash = passwordHash(password)
  await serial(async () => {
    await session?.logout()
    session = null
    const s = new RuiSession(host, pinnedFor(host))
    const fingerprint = await s.login(hash)
    session = s
    memLogin = { host, hash }
    lastError = undefined
    await setPrinterLogin({ host, fingerprint, secret: remember && canRemember() ? safeStorage.encryptString(hash).toString('base64') : '' })
  })
  return printerLoginState(host)
}

/** Ends the session and forgets the saved login and the pinned certificate. */
export async function printerLogout(host: string): Promise<PrinterLoginState> {
  await serial(async () => {
    await session?.logout()
    session = null
    memLogin = null
    lastError = undefined
    await setPrinterLogin(null)
  })
  return printerLoginState(host)
}

/** Frees the printer's session slot when PrintDock quits. */
export async function closePrinterSession(): Promise<void> {
  await session?.logout()
  session = null
}

async function openSession(host: string): Promise<RuiSession> {
  if (session?.host === host && session.loggedIn) return session
  const hash = hashFor(host)
  if (!hash) throw new RuiError('Log in to the printer first.', 'session')
  const s = new RuiSession(host, pinnedFor(host))
  try {
    await s.login(hash)
  } catch (e) {
    if (e instanceof RuiError && e.code === 'bad-password') {
      // The password was changed on the printer: drop the saved one, keep the pinned certificate.
      memLogin = null
      const l = getPrinterLogin()
      if (l) await setPrinterLogin({ ...l, secret: '' })
      lastError = 'The saved printer password no longer works. Log in again.'
    }
    throw e
  }
  session = s
  return s
}

// The printer's web server is small: one request at a time.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

/** One admin-page call; logs in again once if the printer ended the session. */
function call(host: string, cgi: string, data = ''): Promise<string> {
  return serial(async () => {
    try {
      return await (await openSession(host)).call(cgi, data)
    } catch (e) {
      if (!(e instanceof RuiError) || e.code !== 'session' || !hashFor(host)) throw e
      session = null
      return (await openSession(host)).call(cgi, data)
    }
  })
}

/* ------------------------------------------------------------------ settings */

export const AUTO_POWER_OFF_CHOICES = [0, 15, 30, 60, 120, 240]

export async function getDeviceSettings(host: string): Promise<PrinterDeviceSettings> {
  const xml = await call(host, 'machininfo_data.cgi', 'GETINFO=0')
  if (resultOf(xml) !== 'RD_PAGE_HARD') throw new RuiError("The printer didn't send its settings.", 'refused')
  const t = (k: string): string | null => xmlTag(xml, k)
  return {
    quietMode: t('SILENT_MODE') === 'ON',
    autoPowerOffMin: t('POWER_SAVE_OFF') === 'OFF' ? 0 : Number(t('POWER_SAVE_TIME') ?? 0) || 0,
    autoPowerOn: t('POWER_SAVE_ON') === 'ON'
  }
}

export async function setDeviceSettings(host: string, patch: PrinterDeviceSettingsPatch): Promise<PrinterDeviceSettings> {
  const cur = await getDeviceSettings(host)
  const accepted = (xml: string, ok: string): void => {
    const r = resultOf(xml)
    if (r !== ok && r !== 'RW_OK' && r !== 'RW_POLLING') throw new RuiError(`The printer didn't accept the change (${r || 'no answer'}).`, 'refused')
  }
  if (patch.quietMode !== undefined && patch.quietMode !== cur.quietMode) {
    accepted(await call(host, 'silent_mode.cgi', `SILENT_MODE=${patch.quietMode ? 'ON' : 'OFF'}`), 'RW_OK')
  }
  const min = patch.autoPowerOffMin ?? cur.autoPowerOffMin
  const on = patch.autoPowerOn ?? cur.autoPowerOn
  if (!AUTO_POWER_OFF_CHOICES.includes(min)) throw new RuiError('Auto power off can be Never, 15, 30, 60, 120 or 240 minutes.', 'refused')
  if (min !== cur.autoPowerOffMin || on !== cur.autoPowerOn) {
    accepted(await call(host, 'machininfo_data.cgi',
      `SETINFO=0&POWER_SAVE_OFF=${min ? 'ON' : 'OFF'}&POWER_SAVE_TIME=${min}&POWER_SAVE_ON=${on ? 'ON' : 'OFF'}`), 'RW_PAGE_HARD')
    await sleep(800)
  }
  return getDeviceSettings(host)
}

/* ------------------------------------------------------------------ maintenance */

/** The maintenance jobs this model's web interface offers (and nothing else). */
export const PRINTER_JOBS = [
  'ut_nozzle_check.cgi', 'ut_normal_cln.cgi', 'ut_deep_cln.cgi',
  'ut_frod_print.cgi', 'ut_frod_scan.cgi', 'ut_roller_asf_cln.cgi', 'ut_platen_cln.cgi'
] as const

let jobRunning = false

/**
 * Starts one maintenance job on the printer and follows it to the end, the way
 * the printer's own page does: kick it, then poll get_job_status every 2 seconds.
 */
export async function runPrinterJob(host: string, cgi: string, onProgress: (p: PrinterJobProgress) => void): Promise<PrinterJobResult> {
  if (!(PRINTER_JOBS as readonly string[]).includes(cgi)) throw new Error('Unknown printer task')
  if (jobRunning) throw new Error('Another printer task is still running.')
  jobRunning = true
  try {
    onProgress({ cgi, state: 'starting' })
    const kick = await call(host, cgi)
    const r = resultOf(kick)
    if (r === 'RW_NG') return { outcome: 'error', message: 'The printer is busy or showing an error. Check its screen, then try again.' }
    if (r !== 'RW_OK' && r !== 'RW_POLLING') return { outcome: 'error', message: `The printer refused the task (${r || 'no answer'}).` }
    const jobNum = xmlTag(kick, 'JOB_NUM') ?? '0'
    await sleep(800)
    const deadline = Date.now() + 15 * 60_000
    while (Date.now() < deadline) {
      const x = await call(host, 'get_job_status.cgi', `JOB_NUM=${jobNum}`)
      const state = xmlTag(x, 'getJobState')
      const warning = xmlTag(x, 'WARNING_ID') ?? xmlTag(x, 'SERVICE')
      if (state === '2') return { outcome: 'done' }
      if (state === '4') return { outcome: 'cancelled' }
      if (state === '3') return { outcome: 'error', message: warningText(warning) }
      onProgress(state === '5' ? { cgi, state: 'attention', message: warningText(warning) } : { cgi, state: 'running' })
      await sleep(2000)
    }
    return { outcome: 'error', message: 'The printer took too long. Check its screen.' }
  } finally {
    jobRunning = false
  }
}

function warningText(id: string | null): string {
  if (id === 'WARNING_PAGE_PRINT_READY') return 'The printer is not ready to print. Check its screen.'
  return 'The printer needs attention: check its screen (paper loaded? cover closed?).'
}

export async function cancelPrinterJob(host: string): Promise<void> {
  const r = resultOf(await call(host, 'job_cancel.cgi'))
  if (r !== 'RW_OK') throw new RuiError("The printer couldn't cancel right now.", 'refused')
}
