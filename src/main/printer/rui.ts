import { execFile } from 'node:child_process'
import { shell } from 'electron'
import { request } from './http'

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
