import { app } from 'electron'
import { promises as fs, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { defaultSettings } from '@shared/defaults'
import type { AppSettings, HistoryEntry, InkSample } from '@shared/types'
import type { TimingSample } from '@shared/estimate'

/**
 * Per-Windows-user storage. app.getPath('userData') lives under the signed-in
 * user's %APPDATA%, so every family member automatically gets their own
 * settings, scan folders, presets and history.
 */
const dir = (): string => app.getPath('userData')
const file = (name: string): string => join(dir(), name)

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as T
  } catch {
    return fallback
  }
}

const writeQueue = new Map<string, Promise<void>>()
async function writeJson(name: string, data: unknown): Promise<void> {
  const prev = writeQueue.get(name) ?? Promise.resolve()
  const next = prev.then(async () => {
    const tmp = file(`${name}.tmp`)
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tmp, file(name))
  }).catch(() => undefined)
  writeQueue.set(name, next)
  return next
}

function deepMerge<T>(base: T, over: Partial<T>): T {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return (over ?? base) as T
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(over ?? {})) {
    const b = (base as Record<string, unknown>)[k]
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object' && !Array.isArray(b)
      ? deepMerge(b, v as Partial<typeof b>)
      : v
  }
  return out as T
}

let settings: AppSettings | null = null

export function defaultScanFolder(): string {
  return join(app.getPath('documents'), 'PrintDock Scans')
}

export function getSettings(): AppSettings {
  if (!settings) {
    mkdirSync(dir(), { recursive: true })
    const defaults = defaultSettings(defaultScanFolder())
    settings = deepMerge(defaults, readJson<Partial<AppSettings>>('settings.json', {}))
    if (!settings.notify.ntfyTopic) {
      // Private, unguessable topic: anyone who knows it can read the alerts.
      settings.notify.ntfyTopic = `printdock-${randomBytes(9).toString('base64url').toLowerCase()}`
      void writeJson('settings.json', settings)
    }
  }
  return settings
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  settings = deepMerge(getSettings(), patch)
  // Arrays (profiles, presets) are replaced wholesale, not merged.
  if (patch.profiles) settings.profiles = patch.profiles
  if (patch.presets) settings.presets = patch.presets
  await writeJson('settings.json', settings)
  return settings
}

/* ------------------------------------------------------------ history */

let history: HistoryEntry[] | null = null
const MAX_HISTORY = 5000

export function getHistory(): HistoryEntry[] {
  if (!history) {
    history = readJson<HistoryEntry[]>('history.json', [])
    // A print still "pending" from an earlier run was never followed to the end (PrintDock was
    // closed while it printed); after an hour it has long finished, so count it as printed.
    const stale = Date.now() - 3600_000
    history = history.map((h) => (h.status === 'pending' && h.at < stale ? { ...h, status: 'ok' } : h))
  }
  return history
}

export async function addHistory(entry: Omit<HistoryEntry, 'id' | 'at' | 'user'> & Partial<Pick<HistoryEntry, 'at'>>): Promise<HistoryEntry> {
  const e: HistoryEntry = {
    id: randomBytes(6).toString('hex'),
    at: Date.now(),
    user: currentUser(),
    ...entry
  }
  const h = getHistory()
  h.unshift(e)
  if (h.length > MAX_HISTORY) h.length = MAX_HISTORY
  await writeJson('history.json', h)
  return e
}

export async function patchHistory(id: string, patch: Partial<HistoryEntry>): Promise<void> {
  const e = getHistory().find((x) => x.id === id)
  if (!e) return
  Object.assign(e, patch)
  await writeJson('history.json', getHistory())
}

export async function clearHistory(): Promise<void> {
  history = []
  await writeJson('history.json', history)
}

/* ------------------------------------------------------------ ink samples */

let ink: InkSample[] | null = null

export function getInkSamples(): InkSample[] {
  ink ??= readJson<InkSample[]>('ink.json', [])
  return ink
}

/** Keeps one sample per change, and at most one unchanged sample per day. */
export async function recordInk(levels: Record<string, number>): Promise<void> {
  const samples = getInkSamples()
  const last = samples[samples.length - 1]
  const changed = !last || Object.keys(levels).some((k) => last.levels[k] !== levels[k])
  const stale = !last || Date.now() - last.at > 24 * 3600 * 1000
  if (!changed && !stale) return
  samples.push({ at: Date.now(), levels })
  if (samples.length > 3000) samples.splice(0, samples.length - 3000)
  await writeJson('ink.json', samples)
}

export function currentUser(): string {
  // PRINTDOCK_DISPLAY_USER lets README screenshots show a plain name instead of the Windows account.
  return process.env.PRINTDOCK_DISPLAY_USER || process.env.USERNAME || process.env.USER || 'user'
}

/* ------------------------------------------------------------ printer login */

/**
 * Saved login for the printer's admin pages. `secret` is the password's
 * SHA-256 (what the printer expects), encrypted with Windows DPAPI through
 * Electron's safeStorage, so only this Windows user on this PC can use it.
 * `fingerprint` pins the printer's self-signed HTTPS certificate.
 */
export interface PrinterLogin { host: string; secret: string; fingerprint: string }

export function getPrinterLogin(): PrinterLogin | null {
  const v = readJson<PrinterLogin | null>('printer-login.json', null)
  return v && typeof v.host === 'string' ? v : null
}

export async function setPrinterLogin(v: PrinterLogin | null): Promise<void> {
  if (v) await writeJson('printer-login.json', v)
  else await fs.rm(file('printer-login.json'), { force: true })
}

/* ------------------------------------------------------------ job timings */

let timings: TimingSample[] | null = null
const MAX_TIMINGS = 300

/** Real durations of finished jobs, used to correct the time estimates. */
export function getTimings(): TimingSample[] {
  if (!timings) timings = readJson<TimingSample[]>('timings.json', [])
  return timings
}

export async function addTiming(sample: TimingSample): Promise<void> {
  if (!(sample.seconds > 0) || sample.seconds > 6 * 3600) return
  timings = [...getTimings(), sample].slice(-MAX_TIMINGS)
  await writeJson('timings.json', timings)
}
